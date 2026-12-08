# DropVault — Decisions

Each decision: options considered, the choice, and what it costs. Code references are under `apps/backend/src/`.
Order: the brief's seven decisions (1–7), authorization and gifts, the back-office kill switch, the written KPIs (caching is decision 6; then own KPI, latency, scale, security), then the AI workflow. Numbers marked `estimate` are targets or back-of-envelope arithmetic; the rest were measured on a laptop against the compose stack or are constants in the code.

## 1. Inventory model

**Options**
- **Counter per offer** (`offers.available`, decremented with `UPDATE … WHERE available >= $qty`): one hot row, cheapest write. Cannot represent numbered serials; expiry needs a timer or job to give units back, and that timer is hard to drive from a controlled clock.
- **Row per unit** (`units`, one row per sellable unit with `status`, `holder_id`, `reservation_id`, `reserved_until`): more rows (an offer of 5,000 is 5,000 rows), but pooled and numbered offers share one model, a serial is a row with a unique key, and expiry is a predicate.
- **Hybrid** (counter for pooled, rows for numbered): two code paths and two sets of proofs for one invariant.

**Choice: row per unit.** Pooled offers also get internal serials 1..N, never shown to players. `units` is the single source of truth for availability: a unit is available iff `status = 'free'` or `status = 'reserved' AND reserved_until <= $now`. A check constraint (`units_status_consistent`) keeps a unit's columns consistent with its status. Only `inventory/inventory.repository.ts` writes `units`.

**Trade-off:** more rows and a scan of the offer's free units per reserve (indexed by `(offer_id, status)`). At 10k units per drop that is cheap. It is the first thing to revisit for drops of millions of units (see Scale).

## 2. Concurrency

**Options**
- **Read, then write in application code:** races by construction; rejected.
- **`SERIALIZABLE` + retry:** correct, but under a 500-player race most transactions abort with serialization failures, so you get retry storms, tail latency and flaky tests.
- **Row locks in one statement + per-holder advisory lock** (READ COMMITTED).

**Choice: two statements in one READ COMMITTED transaction** (`inventory/reserve.sql.ts`):
1. `pg_advisory_xact_lock(hashtextextended(holder || ':' || offer, 0))` serializes requests of the **same holder for the same offer** (the holder is the gift recipient for gifts).
2. One find-and-reserve `UPDATE units … FROM (SELECT … FOR UPDATE OF u SKIP LOCKED LIMIT $qty)`. Its `WHERE` carries every guard: drop open and not ended at `$now`, not paused, `owned + $qty <= offers.per_player_limit` (read on every request, never a constant), unit available.

**Why the lock is a separate statement:** under READ COMMITTED each statement takes its snapshot when it starts. Inside statement 2, the `owned` count would come from a snapshot older than a competing request of the same player that just committed, and parallel requests could pass the limit. Locking first means statement 2 starts after the competitor commits.

**Why no oversell or double serial:** each unit is one row; `FOR UPDATE … SKIP LOCKED` lets one transaction lock it, and Postgres re-checks the `WHERE` on the newest row version after locking, so a unit a committed competitor took is excluded.

**All-or-nothing:** fewer rows than requested → the transaction rolls back (units and the reservation row). A read-only `diagnose` then picks the error code (`NOT_OPEN`, `ENDED`, `PAUSED`, `LIMIT_REACHED`, `SERIAL_TAKEN`, `SOLD_OUT`, `INSUFFICIENT_STOCK`; `GIFT_NOT_ALLOWED` for gifts). The diagnose decides nothing.

**Gifts do not reveal accounts or purchases:** for a gift, the diagnose checks the drop and stock first and the recipient's limit last, and an unknown email goes through the same diagnose as a known recipient at limit. Both get the drop's answer (`ENDED`, `SOLD_OUT`, …) or the same `GIFT_NOT_ALLOWED` with the same message, so changing `qty` cannot count another player's units. Accepted leftovers: an unknown email skips the reserve transaction, so its refusal is a few milliseconds faster; and a gift that succeeds shows the account exists, at the cost of a real hold on stock. The serial grid (`GET /offers/:id/units`) follows the same rule: a gift hold is `reserved_by_me` for the buyer who made it and pays for it, and `reserved_by_others` for everyone else, the recipient included, so the recipient does not learn of the gift before it is paid.

**Status codes:** state conflicts (`NOT_OPEN`, `ENDED`, `PAUSED`, stock, limit) are 409, because the same request may succeed at another time; only malformed input (serial outside 1..stock, duplicate serials, `qty` 0, serials on a pooled offer, gift to yourself) is 400 `VALIDATION`.

**Trade-off, known false negative:** `SKIP LOCKED` skips a row locked by a transaction that later rolls back (a multi-unit request that came up short). Under contention a request can then get 409 although a unit frees up a moment later. The player retries; it never causes oversell. Single-unit requests never cause it (they never roll back after locking a row), but they can be its victims when a parallel multi-unit request rolls back.

**Per-user in-flight cap:** a request waiting on the advisory lock holds a pool connection (`POOL_MAX` = 30). Without a cap, one player firing 100 parallel reserves would occupy the whole pool and stall every other player. So each user may have at most `RESERVE_MAX_INFLIGHT_PER_USER` = 3 reserve requests in flight. The check runs before any database work, and extra requests get an immediate 429 `TOO_MANY_REQUESTS` without taking a connection. Trade-offs: the counter lives in process memory, so it bounds one backend instance (compose runs one); several instances need a shared counter or a rate limit at the edge (see Scale). Many different buyers gifting one recipient still queue on that recipient's lock; each buyer counts against their own cap only.

**Proof:** `test/integration/reserve-concurrency.test.ts`: 200 players on 50 units → exactly 50 reserved; 30 players on one serial → 1 winner; one player firing 20 requests at limit 2 → exactly 2 units (the invariant is ≤ 2; exactly 2 also catches a limit that refuses too early); a 4th request of one player while 3 wait on its lock → 429; two buyers gifting one recipient at limit 1 → 1 gift. Removing the advisory lock fails the limit and gift tests; removing `FOR UPDATE SKIP LOCKED` fails the stock and serial tests (checked by hand).

## 3. Reservation state and expiry

**Options**
- **Timer or job that frees units at expiry:** correctness would depend on the job running on time; tests would have to wait or fake the scheduler.
- **Expiry as a predicate evaluated in every query** (`reserved_until <= $now` counts as available), with an optional background sweeper for bookkeeping.

**Choice: predicate.** No timer has to fire for units to return: the next reserve after `reserved_until` takes them. `$now` always comes from the injected clock (`clock/clock.ts`), never SQL `now()`, so tests advance a `ControllableClock` and see expiry without real waiting. A background sweeper does the bookkeeping; correctness never depends on it.

- TTL: `offers.reservation_ttl_seconds`, default `RESERVATION_TTL_SECONDS` = 420 (7 minutes) when the drop is created. Holds cannot be extended or renewed; there is no endpoint for it.
- The `reservations` row (`status 'held'`, `expires_at = $now + TTL` computed in SQL from the offer) is inserted **before** the units are updated, in the same transaction, because `units.reservation_id` is an immediate foreign key to it. The units get `reserved_until = expires_at`, so both lapse at the same instant.
- The predicate is written once, `availableUnitPredicate` in `inventory/state.sql.ts`, and used by reserve, its diagnosis, stock counts and the catalog, so no view of stock disagrees with what a reserve would take.
- Drop state is derived the same way (`ended` > `sold_out` > `live` > `upcoming`, never stored): a `sold_out` drop shows `live` again as soon as holds lapse, before any sweeper runs. `paused` is a flag on the state, not a fifth state.
- `GET /reservations/:id` shows `expired` for a `held` row whose `expires_at` has passed, before any sweeper runs. A lapsed hold also stops counting toward the player's limit.
- Numbered reservations store the serials actually reserved in `requested_serials`, so the reservation still shows them after its units went to another player.
- **Sweeper** (`sweeper/sweeper.service.ts`, every `SWEEP_INTERVAL_MS` = 15 s, started from `main.ts`): per batch of up to 1,000, one transaction locks the lapsed `held` reservations with `FOR UPDATE SKIP LOCKED`, marks them `expired` and their `awaiting_payment` orders `expired`, then resets their still-reserved units to `free`; batches repeat until one comes back short, so a big drop is never locked in one transaction; after the last commit it retries `refund_pending` payments (`RefundService.flushPending()`). Sweeps run one at a time in a queue (the timer skips a tick while one runs; `/__test/sweep` waits for a running one), so the counts a test-API sweep returns are what that run did. It takes locks in the order checkout and webhooks do (reservation → order → units), so it never deadlocks with them, and it skips a reservation a confirming webhook holds, so it never frees units that are being sold. A plain `UPDATE units … WHERE reserved_until <= $now` would have been simpler and could free exactly those units. Several instances are safe for the same reason. Sold units and `converted` reservations are never touched; an `expired` order can still be confirmed by a late payment (late payment, 5).
- **TTL boundary.** A webhook that read `$now` a moment before the hold lapsed but sells after the sweeper (or a competing reserve) took the units finds them gone and refunds the payment instead of re-reserving. The window is milliseconds wide, existed before the sweeper (a competing reserve does the same), and still yields exactly one outcome per payment; closing it would mean falling through to the late path when the in-TTL sale comes up short.
- **Test-only API** (`/__test/clock`, `/__test/clock/advance|reset`, `/__test/sweep`, `/__test/sessions`, `/__test/seed`): how the proof tests move time and trigger the sweeper against the running stack. The module is mounted only when `CLOCK_MODE=controllable`, every route needs an admin session, and each answers 404 unless the injected clock really is controllable. It is a dev and review tool: `CLOCK_MODE=system` (the default) has no such routes, and the backend refuses to start with `CLOCK_MODE=controllable` when `NODE_ENV=production` (the image's default; the dev compose stack sets `development`). `POST /__test/seed` reseeds with drop times relative to the controlled clock and wipes users, so callers log in again. Sessions are checked against the same clock and last 12 hours, so advancing it past 12 h logs every session out, the admin's included: log in again (or mint load-player sessions) after a long advance. The background sweeper keeps running in this mode, so a test should assert the resulting state (stock, order status) rather than the counts of its own `/__test/sweep` call when it cannot rule out a tick in between.

**Trade-off:** units sit `reserved` in the table after their hold lapsed until the next reserve or a sweep touches them, so every query has to apply the predicate instead of reading `status`, and stock counts are computed, not stored. A reserve also scans past lapsed rows it then takes. In return no timer, queue or TTL store has to be correct for expiry to be correct, and a test moves time with one call instead of waiting.

## 4. Webhook handling

**Options**
- **Trust the browser redirect** back from the pay page: forgeable and lost when the tab closes; rejected (the brief: only the webhook confirms).
- **Process webhooks with checks in application code** (read the payment, `if` on its status, write): duplicates arriving in parallel both pass the read.
- **Idempotency key + database state machine:** a unique event id absorbs redeliveries, and each payment transition is one conditional `UPDATE … WHERE status = <from>`, so it can happen once whatever the arrival order.

**Choice: idempotency key + state machine** (`payments/webhook.service.ts`, `webhook.repository.ts`), one transaction per webhook:
1. **Signature first.** `X-Signature: t=<unix>,v1=<hex HMAC-SHA256(WEBHOOK_SECRET, t + "." + rawBody)>`, verified over the exact received bytes (`rawBody: true`) with a constant-time compare. Missing or wrong → 401 and a `webhook_events` row with `outcome = 'rejected'`, `signature_valid = false` and `event_id = NULL`: the unverified id is kept only in `payload`, so a forged event cannot pre-claim the id of the real one. A signed body that fails the `WebhookPayload` schema → 400 and the same kind of row (`signature_valid = true`). A body that is not JSON at all, signed or not, is refused 400 by the JSON parser before the handler runs and leaves no row (a known deviation from "invalid signature → 401 + row": garbage never reaches the state machine either way).
2. **Idempotency.** `INSERT … ON CONFLICT (event_id) DO NOTHING`; a conflict means a redelivery → a history row `duplicate` (`event_id` NULL), nothing else changes. Parallel copies of one event queue on the unique index until the first commits.
3. **State machine on `payments`:** `pending → succeeded | failed`, `failed → succeeded` (money moved, so `succeeded` wins whatever the arrival order), `succeeded → refund_pending → refunded`. `succeeded` never goes back to `failed`: a late `failed` updates 0 rows → `ignored_terminal`.
4. **`failed`:** the order stays `awaiting_payment` while the reservation lives (the player may pay again: checkout creates a new payment); it becomes `failed` once the reservation has lapsed.
5. **`succeeded`:** lock the reservation row, then the order row (`FOR UPDATE`; the same order as checkout, so the two never deadlock). Already `confirmed` by another payment of the same order → this payment is refunded (`duplicate_payment_refunded`), no unit moves. Already `refunded` (an earlier late payment of it could not be fulfilled) → the order stays refunded and this payment is refunded too (`late_refunded`): `refunded` is terminal. Otherwise, while the reservation lives, sell its units (`InventoryRepository.sellHeld`) → order `confirmed`, receipt id (128 random bits, base64url), reservation `converted`, and for a gift a `gift_claims` row holding only the SHA-256 of a 256-bit claim token (the link is logged as `GIFT_CLAIM_LINK …`, expiry `GIFT_CLAIM_TTL_HOURS` = 72). Reservation lapsed → late payment (5).
6. A signed event whose `orderId` or `amountCents` disagrees with our payment row, or names an unknown payment, is recorded and ignored (`ignored_terminal`, 200, warning logged).
7. Every processed or ignored event answers 200 so the provider stops retrying.

**Checkout** (`POST /reservations/:id/checkout`, `payments/checkout.service.ts`) runs in one transaction under `SELECT … FOR UPDATE` on the reservation row: buyer only (404 otherwise), lapsed → 409 `RESERVATION_EXPIRED` before any provider call, already paid → 409 `ALREADY_PAID`; the order is created on first call, a `pending` payment is returned again (its `pay_url` is stored), and otherwise the provider is called **inside** the lock and the payment row inserted. Parallel checkouts therefore create one payment. Trade-off: the transaction holds a pool connection for the provider's round trip (a local mock: milliseconds; a real provider would get an idempotency key and a call outside the lock; see Scale). A provider error rolls the order back (500), and a retry starts clean.

**Refunds** are never called inside the webhook transaction: the payment is marked `refund_pending`, and after commit `RefundService.flushPending()` runs in the background (the webhook answers without waiting on the provider; one flush at a time, and shutdown waits for it) and calls the provider (`POST /refunds`, idempotent per payment there) and sets `refunded`. Each payment is locked with `FOR UPDATE SKIP LOCKED` for the length of its call, so two flushes never refund one payment twice. A provider error leaves it `refund_pending`; the next sweeper run calls `flushPending()` again.

**Security trade-off: no signature max-age.** The brief requires late delivery to work, so an old timestamp is not rejected. Replaying a captured webhook is harmless: its event id is already recorded (→ `duplicate`) and the state machine has nowhere to go. The signature, not the network, is the trust boundary (`@Public` route).

**Proof:** `test/integration/webhook.test.ts`: `succeeded` ×3 then `failed` → `applied, duplicate, duplicate, ignored_terminal`, 1 confirmed order, sold = qty, reserved 0; 5 parallel identical deliveries → 1 `applied`; unsigned and tampered → 401 with the real event still applying afterwards; `failed` then `succeeded` → confirmed; second payment of a confirmed order → refunded once. `test/integration/checkout.test.ts`: 10 parallel checkouts → 1 provider payment.

## 5. Late payment

A `succeeded` webhook can arrive after the reservation lapsed (slow provider, delayed retries, a slow payer). By then another player may hold or own the units.

**Options**
- **Refund every late payment:** simple, but punishes a payer whose units nobody took and leaves stock unsold.
- **Honour every late payment** by force: oversells; rejected.
- **Fulfil if possible, otherwise refund**, under the same guards as a reserve.

**Choice: fulfil if possible, otherwise refund**, under exactly the guards of a new reserve, inside a savepoint of the webhook transaction (`fulfil` in `payments/webhook.service.ts`):
- **Hold still live:** nobody can have taken its units, so they are sold as they are → `applied`.
- **Hold lapsed:** the payment competes like a new reserve. Drop ended (`$now >= ends_at`) or paused → refund, even if units are free: the kill switch also stops late sales. Otherwise take the holder advisory lock and run the reserve statement for the order's full `qty`, for the same holder, at `$now`, under a fresh reservation row born `converted`, then sell what it reserved. Pooled takes any available units (its own lapsed units count as available); numbered asks for the same serials and never substitutes: a player who paid for #7 gets #7 or the money back. The per-player limit is checked against everything the player holds or owns now, so a late payment cannot push a player past the limit when a newer hold of theirs already used it (the earlier design sold "units still ours" without this check; the final review caught it, see the regression tests below). Got the same units still tagged with its reservation → `applied`; other units → `late_fulfilled`. After a sweep its units are untagged, so even the same serials come back as `late_fulfilled`. Another player's live hold is never touched.
- **Refund:** roll back the savepoint (no unit changes), order `refunded`, payment `refund_pending` → `late_refunded`; the provider is called after commit (4).

**Trade-off:** a late payer may get different pooled units (invisible to them) or a refund instead of the drop they wanted; the alternative is either oversell or refunding everyone. A late payment competes for stock like a new reserve, so under contention it can be refunded although a unit frees a moment later (the `SKIP LOCKED` false negative of 2).

**Proof:** `test/integration/webhook.test.ts` ("late payment"): units untouched → `applied`; a newer hold of the same player used the limit (pooled and numbered) → `late_refunded`, owned stays at the limit; units untouched but paused or ended → `late_refunded`; a refunded order stays refunded when its other payment succeeds; pooled with stock left → `late_fulfilled`, the rival's units intact; last unit sold elsewhere → `late_refunded`, refunded once, sold count unchanged; numbered serial taken, after `ends_at`, while paused → `late_refunded`; refund provider down → `refund_pending`, a later flush refunds exactly once.

## 6. Caching

**What exists today:** nothing on the API is cached. Every API response is computed from Postgres per request; nginx caches only the static frontend (hashed `/assets/*` for a year, `index.html` `no-cache`, `apps/frontend/nginx.conf`). In the browser, TanStack Query keeps the games list 5 min and the session 1 min (`staleTime`), and polls live data (drop page 5 s, admin stock 2 s). At 10k units and one backend that is enough: the measured catalog p95 is ~10 ms (Latency).

**Options**
- **No cache** (today): always correct, the database carries every read.
- **CDN / edge cache of public, player-independent reads** with a short TTL.
- **Application cache in Redis** of computed stock and limits, invalidated on writes: one more store whose staleness could leak into decisions.

**Choice for production: edge cache for public catalog reads only; never for anything that decides or shows money.**

| What | Where | Key | TTL / invalidation |
|---|---|---|---|
| `GET /games`, offer metadata (title, game, category, price, times) | CDN (CloudFront) | path + normalised query string | 5 min; purge on admin create/edit |
| `GET /offers` list pages (items + total) | CDN | path + normalised query string (filters, page) | 2–5 s, `stale-while-revalidate`; remaining stock and drop state on a list are a hint |
| `GET /offers/:id` for an `upcoming` drop | CDN | path | until `opens_at` (capped at 60 s) |
| Static frontend | CDN | content hash | 1 year (as nginx does today) |

**Never cached, by anyone, while a drop is live:** the availability a reserve decides on (the reserve statement always reads `units` and `offers` in its own snapshot); `paused_at` and the per-player limit (read in the reserve `WHERE` on every request, so the kill switch and a limit edit act on the next request); `GET /offers/:id/units` and `/my-limit` (per viewer: `reserved_by_me`, own remaining limit); reservations; orders, payment status and receipts; gift claims; anything else behind the session cookie. Every call from a logged-in browser carries the `dv_session` cookie (path `/`), the public catalog routes included, so the edge must strip the cookie on `GET /games`, `/offers` and `/offers/:id` (their answers do not depend on the viewer) and cache the anonymous answer; every other route keeps the cookie and bypasses the cache.

**Trade-off:** a cached list can show a drop as live with stock for a few seconds after it sold out or paused. That is only a display: the reserve answers 409 with the real reason, and the drop page then refetches. In return the hottest read at drop opening (the catalog, see Scale) never reaches the database.

## 7. Data stores and the guarantees relied on

**Options**
- **PostgreSQL only.**
- **PostgreSQL + Redis**: reserve in a Lua script on a Redis counter or set, TTL keys for expiry, Postgres for orders. Higher peak throughput; two sources of truth to reconcile (a unit reserved in Redis but the order write failed), expiry tied to Redis key TTLs instead of the injected clock, and proofs that must cover both.

**Choice: one PostgreSQL 16** (Drizzle + `pg`, pool of `POOL_MAX` = 30 per backend, `db/db.module.ts`). Units, reservations, orders, payments, webhook events and gift claims live in one database, so every state change that spans them (sell units + confirm order + convert reservation + create gift claim) is one transaction. What the code relies on, exactly:
- **Atomic transactions:** all-or-nothing reserve (fewer rows than asked → rollback), and the webhook's whole state change commits or nothing does; a savepoint for the late-payment attempt (5).
- **READ COMMITTED with a fresh snapshot per statement:** why the holder lock is its own statement before the find-and-reserve (2), and why a pause is seen by the next reserve (own KPI).
- **Row locks and re-check:** `FOR UPDATE … SKIP LOCKED` lets one transaction lock each unit, and Postgres re-evaluates the `WHERE` on the newest row version after locking (no oversell, no double serial).
- **Transaction-scoped advisory locks** (`pg_advisory_xact_lock`): the per-holder limit serialisation, released at commit or rollback, so a crash cannot leave one held.
- **Constraints:** unique `(offer_id, serial)` on units (`units_offer_serial_uq`), unique `webhook_events.event_id` (idempotency), unique `orders.reservation_id` (one order per reservation), check constraints (`units_status_consistent`, limit ≥ 1, stock ≥ 1, `ends_at > opens_at`), immediate foreign keys (a unit cannot point at a reservation that does not exist).
- **Conditional `UPDATE … WHERE status = <from>`** as the state machine's transition (4), and for the single-use gift claim.

Not relied on: `SERIALIZABLE`, SQL `now()` (time is `$now` from the injected clock), triggers, or anything outside the database for correctness (the in-process in-flight cap protects the pool, not an invariant).

**Trade-off:** one database is the throughput ceiling and the single point of failure. Fine at 10k units and one instance (the four proofs pass on a laptop); Scale says what changes first.

## Authorization: who sees an order, and gifts

**Options**
- **Ownership in the SQL of every player query:** each repository function a player route uses takes the session's user id and filters on it in the `WHERE`; there is no player read by order id alone.
- **PostgreSQL row-level security** on `orders`, `payments`, `gift_claims`: a policy such as `buyer_id = current_setting('app.user_id')::uuid OR (holder_id = … AND status = 'confirmed')`.
- Load the row, then compare ids in the service.

**Choice: ownership in SQL** (`orders/orders.repository.ts`). `GET /orders/:id` matches `buyer_id = me OR (holder_id = me AND status = 'confirmed')`; `GET /me/purchases` filters the same way, and the gift routes match the claim's `recipient_id = me` while its order is `confirmed`. `orders(buyer_id)`, `orders(holder_id)` and `units(order_id)` are indexed so these per-player reads never scan the table. Anyone else, an admin on these player routes included, a malformed id, and an unknown id get one identical 404, so order ids and gift tokens cannot be probed. Fields follow the role: payments and the recipient's email go to the buyer only, the receipt id to the holder only and only when confirmed.

**RLS considered and deferred.** It would make a forgotten filter fail closed (empty result instead of someone else's row), which is its real value. What it needs here: an app role that does not own the tables (owners bypass RLS unless `FORCE ROW LEVEL SECURITY`), `SET LOCAL app.user_id` inside a transaction on every player request (plain `SET` would leak one player's id to the next request on a pooled connection), and a second role with `BYPASSRLS` for the webhook, sweeper, admin and reserve paths, which act for no single player. Gifts make the order policy an `OR` over two people and move "the recipient sees it only once confirmed" into the schema. `units` cannot be under RLS at all: the serial grid shows other players' holds and reserve and the per-player limit count other rows. Field rules are not row rules, so code still picks the fields. Cost in the time box: two roles, a compose init script, two connections in `DbModule`, policy migrations and re-running tasks 5–9 under the restricted role, for three read-only tables. Production hardening, not a correctness gap: `test/integration/orders.test.ts` and `gifts.test.ts` prove the 404s.

**Gifts.** Units count against the recipient from the reserve on (`holder_id`). On confirm the webhook stores a receipt id (16 random bytes, base64url) and a claim row with only the SHA-256 of a 32-byte token, expiring after `GIFT_CLAIM_TTL_HOURS` (72); the link is delivered as a log line (`GIFT_CLAIM_LINK`). That is a demo channel: the raw token lands in application logs, so a production build would send it by email or in-game message and keep it out of logs. A leaked log line alone still cannot claim, because the claim needs the recipient's login. The gift is in the recipient's purchases at once, with the receipt; the buyer sees it as sent, without the receipt. A refunded gift never reached the recipient, so they do not see it.
- `GET /gifts/:token` and `POST /gifts/:token/claim` need the recipient's login: the token is looked up by its hash **and** `recipient_id = me`, so a leaked link is a 404 for everyone else.
- Claim is one statement: `UPDATE gift_claims SET used_at = $now WHERE token_hash = $h AND recipient_id = $me AND used_at IS NULL AND expires_at > $now` and the order is still `confirmed`. Ten parallel claims give one 200 and nine 409 `GIFT_ALREADY_CLAIMED`; at `expires_at` and after, 410 `GIFT_EXPIRED`. The read after zero rows only picks the error.
- Expiry changes nothing else: units stay the recipient's and keep counting toward the limit, the purchase and receipt stay listed, and a claimed gift stays readable. Claiming moves no units; it marks the gift as received.

**Deviation: a gift is addressed by email, not by player id.** The brief says "buy for another player ID". Players never see each other's ids (the API never returns them), so a player id would have to be shared outside the app; an email is what a player actually knows about a friend. The backend resolves it to the recipient's account inside the reserve (`giftEmail` in `ReserveRequest`), and from there on everything keys on the recipient's id (`holder_id`): limit, ownership, purchases, claim. An unknown email gets the same answer as a recipient at limit (see 2), so it cannot be used to find accounts. Chosen by the user at design time.

**Trade-off:** the claim adds no ownership the recipient did not already have; it exists so the link is single-use and expires. A recipient who never logs in still owns the units, which is what the user asked for (visible right after confirm).

## Back-office capability: kill switch

**Options**
- **Pause / kill switch:** the publisher stops a drop at once (wrong price, abuse, a bug) without ending it or touching stock.
- Others considered: bulk stock top-up, scheduled re-open, per-region limits. Each is useful, none stops harm in progress.

**Choice: pause / resume** (`POST /admin/offers/:id/pause|resume`, admin role checked in the API). Pause stamps `offers.paused_at` from the injected clock; resume clears it. Both are idempotent: a second pause keeps the first stamp, resuming a running drop changes nothing.

- Takes effect on the **next reserve statement**: the reserve `WHERE` requires `paused_at IS NULL` and reads the offer row on every request. Nothing caches it, so there is no propagation delay to wait out.
- Existing holds stay: their units remain reserved and the player can still pay on time. A late payment on a paused drop is refunded (see 5. Late payment).
- `paused` is a flag next to the derived state (`live` + paused), not a fifth state, so the catalog and stock views keep one state model.
- The same back office edits `perPlayerLimit` and `reservationTtlSeconds` (`PATCH /admin/offers/:id`). Reserve reads both per request, so a change applies to the next reserve only: existing holds keep their `expires_at` (holds are never extended or shortened), and a limit lowered below what a player already holds keeps those units and refuses that player more until they are under it.
- A drop is created with all its unit rows in one transaction (`POST /admin/offers`), so a drop never exists without its stock.

**Trade-off:** pause does not cancel holds already made, so up to `stock` units can still sell after the switch. Cancelling holds would need a refund path for payments already in flight; holding the line at "no new reserves" keeps one write and no money movement.

## Own KPI: time-to-halt

**Metric:** once `POST /admin/offers/:id/pause` has returned 200, **0** reserve requests that start afterwards succeed. Target: 0, always.

**How it holds:** the pause commits before the 200 is sent; every reserve statement that starts later takes a fresh READ COMMITTED snapshot and sees `paused_at`. Proven by `test/integration/admin-offers.test.ts` ("KPI time-to-halt"): 50 parallel reserves by 50 different players, fired after the pause returned, give 0 × 201 and 50 × 409 `PAUSED`. Removing `paused_at IS NULL` from the reserve statement fails that test (checked by hand).

**Accepted window:** a reserve statement already running when the pause commits may still finish and succeed. That window is one statement long (milliseconds). Closing it would need `FOR SHARE` on the offer row in every reserve, which serialises reserves against admin writes on the hottest row of a live drop; not worth it for a window shorter than any human reaction.

**UI half:** the admin who pauses sees "Paused" from the server's answer to the pause itself (the page shows that answer, never a guess). Every other open drop page, the player's `/drops/:id` and another admin's `/admin/drops/:id`, re-reads the offer every 5 s while the drop is live (`LIVE_REFRESH_MS` in `apps/frontend/src/features/drop/useDrop.ts`), so it shows "Paused" within one poll, ≤ 5 s plus a request. A player who clicks Reserve before that poll gets 409 `PAUSED`, and the page refetches at once. The UI lag is cosmetic: the API stops sales at commit.

## Latency

Measured on a laptop (Apple Silicon, Docker Desktop) against the compose stack with the seeded data (~261k unit rows), one backend instance, client on the same machine:

| Request | Measured | Target in production (`estimate`) |
|---|---|---|
| `GET /offers?pageSize=24` (catalog page), 200 sequential | p50 6 ms, p95 9 ms | p95 < 50 ms at origin; < 20 ms from the CDN edge |
| `GET /offers` with search + filters, 100 sequential | p50 4 ms, p95 11 ms | same |
| `POST /reservations`, 1 unit, uncontended (150 players in turn, pooled 10k and numbered 300) | p50 7.5 ms, p95 11–12 ms | p95 < 100 ms |
| `POST /reservations`, 300 players at once on 10k pooled units | all 300 succeed; p50 392 ms, p95 1.1 s | p95 < 300 ms behind a waiting room (Scale) |

The burst number is the honest one: 300 requests share `POOL_MAX` = 30 connections, so most of the time is queueing for a connection, not SQL.

**What threatens these targets**
- **Pool exhaustion at drop opening:** every reserve holds a connection for two statements; a queue forms past 30 concurrent reserves per instance (the burst row above). The per-user in-flight cap (3) stops one player from taking the pool, not a crowd.
- **The hot offer's rows:** all reserves of one drop scan the same `units_offer_status_idx` range and skip each other's locks; with thousands of concurrent requests the skipped-lock scanning grows, and a lapsed-hold heavy drop scans more rows per reserve.
- **Holder lock queues:** many buyers gifting one recipient wait on one advisory lock.
- **Checkout holds a connection during the provider call** (4): fine for a local mock, a real provider's latency would sit inside the transaction.
- **Uncached catalog under a crowd:** at opening the catalog and drop page are read far more than reserve is called; today each read is a query (6).
- **Polling:** each open drop page issues up to three requests every 5 s; 300k open pages would be ~180k requests/s of pure polling (300k × 3 / 5 s, `estimate`).

## Scale: 300,000 players in the first 10 s of a 10,000-unit drop

**What breaks first.** A catalog and drop-page load per player (~30k requests/s over the 10 s), then ~180k requests/s of drop-page polling once the tabs are open (Latency), and up to 300k reserve attempts (all `estimate`), land on one backend and one Postgres. In order:
1. **The connection pool**, long before CPU: 30 connections per instance, each reserve holding one for its two statements, the burst measured at p95 1.1 s with only 300 players (Latency). Requests time out while queueing.
2. **The hot offer in Postgres:** 10k unit rows of one offer behind one index range; every reserve locks rows there and every poll counts them. Lock and scan contention, plus WAL from 10k updates, concentrate on one table range.
3. **Reads that should never reach the database:** catalog and drop-page polling for 300k open tabs.
4. **The in-process in-flight cap** stops working across several instances (it is per process).

Only 10k of 300k players can succeed, so the goal is to refuse the other 290k cheaply and fairly, not to process them.

**What I would change, in order of value**
1. **Waiting room in front of the drop page:** players get a queue position at opening and are admitted at the rate the reserve path sustains (`estimate`: a few hundred per second; one instance took 300 reserves in ~1.1 s in the burst measurement); admission tokens are signed, so the reserve API rejects unadmitted calls at the edge. Turns a 10 s spike into a steady flow and makes "first come" fair.
2. **CDN for the catalog and upcoming-drop pages** (6), and **push instead of polling** for live stock (SSE from a small fan-out service fed by a stock counter), so reads stop scaling with tab count.
3. **RDS Proxy** in front of Postgres, more backend instances, and the in-flight cap and per-user rate limit moved to a shared store (ElastiCache) or the edge (WAF rate rules).
4. **A Redis-backed reservation front for the hottest drops:** a Redis set of free unit ids (or a counter for pooled), `SPOP`/Lua per reserve with the per-player count in the same script, then an asynchronous write of the hold to Postgres, which stays the system of record for orders and payments. Postgres keeps the invariants it enforces today as a backstop (unique serial, status check), so a Redis bug can fail a sale but not oversell. Expiry then needs the clock-driven sweeper to return units to Redis. This is the change that costs most (two stores, reconciliation), so it comes after 1–3 show it is needed.
5. **SQS between the payment provider and the webhook processor:** the webhook endpoint verifies the signature, enqueues and answers 200; workers process events with the same idempotent state machine (4). Provider retries no longer depend on our latency, and a confirmation burst cannot take reserve connections.
6. Checkout calls the provider outside the transaction with an idempotency key (4).

**AWS:** CloudFront (static app, cached catalog, waiting-room page) with AWS WAF (bot control, rate rules at drop opening); ALB; ECS Fargate services for the backend, the webhook workers and the SSE fan-out, autoscaled ahead of a scheduled drop; RDS PostgreSQL (Multi-AZ, a read replica for back-office reads and reporting) behind RDS Proxy; ElastiCache for Redis (waiting-room queue, shared rate limits, the reservation front); SQS (+ DLQ) for webhooks and refunds; CloudWatch alarms on pool wait, reserve p95 and webhook queue age.

## Security

**Baseline, as built (brief 3.1)**
- **Webhook signature:** HMAC-SHA256 over the raw body with a timestamp, constant-time compare; unsigned, tampered or forged webhooks are recorded as `rejected` and change nothing (4). Proven by `webhook.test.ts`.
- **Back office:** `@Roles('admin')` on every `/admin/*` route, checked in the API; a player session gets 403, no session 401. The UI hides it too, but the API is the control.
- **Players never read each other's data:** ownership is part of the SQL of every player read, one identical 404 for not-yours, unknown and malformed ids (Authorization).
- **Receipt ids:** 16 random bytes (128 bits), base64url, from `crypto.randomBytes`; the QR encodes only that id. Order ids are random UUIDs, never sequential.
- **Gift claim tokens:** 32 random bytes; only the SHA-256 is stored; expire after `GIFT_CLAIM_TTL_HOURS` (72); single use by one conditional `UPDATE`; need the recipient's login.
- **No secrets in the repo:** every variable has a dev default in `apps/backend/src/config/env.ts` and is listed in the `.env.example` files; the defaults (`dev-only-change-me`) are documented as non-secrets, and the backend refuses to start with any of them under `NODE_ENV=production` (`env.ts`, proven by `env.test.ts`).
- **Input validation:** every request body and query goes through a zod schema from `@dropvault/contracts` (400 `VALIDATION`); serials, quantities and price ranges are bounded; SQL is parameterised (Drizzle).
- **Session:** a JWT (HS256, 12 h, `iat`/`exp` from the injected clock) in an `httpOnly`, `SameSite=Lax` cookie; `Secure` is set only when `PUBLIC_API_URL` is https, and that URL is the backend's address for the mock's webhooks (`http://backend:3000` in compose), not the browser origin, so it is off in the demo (pre-production list); passwords hashed with bcrypt; the same 401 for unknown email and wrong password. The browser talks to the API on its own origin through nginx, so CORS is not enabled.
- **Test-only API** exists only with `CLOCK_MODE=controllable`, needs an admin, and the backend refuses to start that way with `NODE_ENV=production` (3).

**Known gaps (accepted for the demo):** the session is stateless: the guard trusts the token's claims, so a role change or a logout (which only clears the cookie) does not revoke a token already issued before its 12 h expiry. Gift links land in application logs (Authorization and gifts). No signature max-age on webhooks (4: replay is harmless).

**Before production**
- Tie the cookie's `Secure` flag to the browser-facing origin (or always set it outside local dev) instead of `PUBLIC_API_URL`.
- Secrets (`JWT_SECRET`, `WEBHOOK_SECRET`, `PAYMENT_MOCK_API_KEY`) from AWS Secrets Manager; the start-up refusal of the dev defaults is already built.
- Gift holds against someone else's limit: a gift hold counts toward the recipient's limit (brief 2.5) from the moment it is reserved, so any player can type a victim's email and keep the victim's limit busy for a full TTL, again every 7 minutes. Cap open gift holds per buyer (e.g. one per drop), rate-limit gift reserves per buyer and per recipient, and flag repeated unpaid gift holds; the alternative, counting a gift only once paid, would let the limit be exceeded at confirmation and need a refund there.
- Checkout outside the lock: `POST /reservations/:id/checkout` holds its transaction, the reservation row lock and a pool connection across the provider call (10 s timeout), so a slow provider can drain the 30-connection pool. Split it: one short transaction records the pending payment, the provider call runs with no transaction (idempotency key = reservation id), a second short transaction stores the result.
- Bounded rejected webhooks: every unsigned or malformed `POST /webhooks/payment` stores a `rejected` row with its payload, with no rate limit, so the table can be grown at will. Rate-limit the endpoint (WAF, provider IP ranges below), store a hash and a truncated payload for rejected rows, and expire them after a retention window (rejections stay a metric and an alarm).
- Rate limits: login (per IP and per account, with backoff), reserve and checkout per user and per IP, shared across instances (WAF rate rules + ElastiCache).
- Bot protection at drop opening: the waiting room with signed admission tokens, WAF Bot Control, a challenge for suspicious clients, one active session per account during a drop.
- Revocable sessions: short-lived access token plus a server-side session or token version checked on role-sensitive routes, so logout and role changes take effect at once.
- CSRF: `SameSite=Lax` covers cross-site POSTs to the API; add a CSRF token (or require a custom header) on state-changing routes and on login (login CSRF).
- Gift links by email or in-game message, never in logs; log scrubbing for tokens and cookies.
- Security headers (CSP, HSTS, frame-ancestors) on the frontend, request body size limits, audit log of admin actions (pause, limit edits).
- Row-level security as a fail-closed backstop for player reads (Authorization).
- Webhook endpoint reachable only from the provider's published IP ranges in addition to the signature.

## AI workflow

**How Claude was set up.** Claude Code was the only development tool. The repo carries its instructions: `CLAUDE.md` (what the system is, status, the invariants that are never traded for speed, deliverables); path-scoped rules in `.claude/rules/` (facts per workspace: stack, layout, commands, env); project skills in `.claude/skills/` (`nestjs-backend-conventions`, `react-frontend-conventions`, `maintaining-docs` with a `check-docs.sh` script, `maintaining-ai-log`, `create-pr-and-commit`, `verify-dropvault`); hooks (`.claude/hooks/`: every prompt captured for `AI_LOG.md`; every file Claude edits queued and its related tests run when Claude ends a turn, failures sent back to Claude; husky pre-commit related tests and pre-push typecheck + lint + all tests). MCP servers for current docs (Mantine, Context7).

**How work ran.** One GitHub issue per plan task. Per task: brainstorm with me → a short design (I approved every design and made the product calls: Postgres only, row per unit, late payment fulfil-or-refund, gift by email, kill switch as the own capability) → plan → test-first implementation → a **fresh reviewer subagent** on the task's diff → fixes test-first → docs in the same commit → AI log. For the first design, a "builder check" subagent read the design as if it had to build it and asked what was missing.

**Where Claude was wrong, and how it was caught.** In Task 9 Claude designed and implemented late payments (a `succeeded` webhook after the hold lapsed). Its design said: if the lapsed hold's units are still tagged with this reservation, nobody took them, so sell them as they are. All its own tests passed. A fresh Opus reviewer subagent, which had not written the code and read the diff against the invariants in `CLAUDE.md`, found that this path skipped every reserve guard: a player whose hold lapsed, who then made a **new** hold up to the limit, ended up owning 4 units at limit 2 when the old payment arrived, and a paused or ended drop still sold late. The bug was reproduced with a failing test before anything was fixed. The fix (commit `9d69a40`, test-first) sends every late payment through the full reserve statement, limit and drop window included, and made `refunded` orders terminal; the regression tests are in `test/integration/webhook.test.ts` ("a late payment never takes a player past the limit", pooled and numbered; "units untouched but the drop is paused / has ended → late_refunded"). The lesson: the implementer's own tests encoded the implementer's assumption ("untouched units are safe to sell"), so they could not catch it; a reviewer that did not share the assumption could. That is why no task was closed on its own green tests, only after a fresh review.

A second, earlier catch: the builder check on the first design made checkout lock the reservation row (two parallel checkouts would each have created a provider payment), added the "second payment of an already confirmed order is refunded" path, and moved refund calls out of the webhook transaction, all before any code existed.
