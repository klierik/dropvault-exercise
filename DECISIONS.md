# DropVault — Decisions

Each decision: options considered, the choice, and what it costs. Code references are under `apps/backend/src/`.
Sections for webhook handling, late payment, caching, data stores, the remaining KPIs and the AI workflow are added with the code they describe.

## 1. Inventory model

**Options**
- **Counter per offer** (`offers.available`, decremented with `UPDATE … WHERE available >= $qty`): one hot row, cheapest write. Cannot represent numbered serials; expiry needs a timer or job to give units back, and that timer is hard to drive from a controlled clock.
- **Row per unit** (`units`, one row per sellable unit with `status`, `holder_id`, `reservation_id`, `reserved_until`): more rows (an offer of 5,000 is 5,000 rows), but pooled and numbered offers share one model, a serial is a row with a unique key, and expiry is a predicate.
- **Hybrid** (counter for pooled, rows for numbered): two code paths and two sets of proofs for one invariant.

**Choice: row per unit.** Pooled offers also get internal serials 1..N, never shown to players. `units` is the single source of truth for availability: a unit is available iff `status = 'free'` or `status = 'reserved' AND reserved_until <= $now`. A check constraint (`units_status_consistent`) keeps a unit's columns consistent with its status. Only `inventory/inventory.repository.ts` writes `units`.

**Trade-off:** more rows and a scan of the offer's free units per reserve (indexed by `(offer_id, status)`). At 10k units per drop that is cheap. It is the first thing to revisit for drops of millions of units (see scale KPI, to be written).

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

**Per-user in-flight cap:** a request waiting on the advisory lock holds a pool connection (`POOL_MAX` = 30). Without a cap, one player firing 100 parallel reserves would occupy the whole pool and stall every other player. So each user may have at most `RESERVE_MAX_INFLIGHT_PER_USER` = 3 reserve requests in flight. The check runs before any database work, and extra requests get an immediate 429 `TOO_MANY_REQUESTS` without taking a connection. Trade-offs: the counter lives in process memory, so it bounds one backend instance (compose runs one); several instances need a shared counter or a rate limit at the edge (see scale KPI, to be written). Many different buyers gifting one recipient still queue on that recipient's lock; each buyer counts against their own cap only.

**Proof:** `test/integration/reserve-concurrency.test.ts`: 200 players on 50 units → exactly 50 reserved; 30 players on one serial → 1 winner; one player firing 20 requests at limit 2 → exactly 2 units (the invariant is ≤ 2; exactly 2 also catches a limit that refuses too early); a 4th request of one player while 3 wait on its lock → 429; two buyers gifting one recipient at limit 1 → 1 gift. Removing the advisory lock fails the limit and gift tests; removing `FOR UPDATE SKIP LOCKED` fails the stock and serial tests (checked by hand).

## 3. Reservation state and expiry

**Options**
- **Timer or job that frees units at expiry:** correctness would depend on the job running on time; tests would have to wait or fake the scheduler.
- **Expiry as a predicate evaluated in every query** (`reserved_until <= $now` counts as available), with an optional background sweeper for bookkeeping.

**Choice: predicate.** No timer has to fire for units to return: the next reserve after `reserved_until` takes them. `$now` always comes from the injected clock (`clock/clock.ts`), never SQL `now()`, so tests advance a `ControllableClock` and see expiry without real waiting. A sweeper (Task 11) will mark lapsed `reservations` as `expired` for reporting only; correctness never depends on it.

- TTL: `offers.reservation_ttl_seconds`, default `RESERVATION_TTL_SECONDS` = 420 (7 minutes) when the drop is created. Holds cannot be extended or renewed; there is no endpoint for it.
- The `reservations` row (`status 'held'`, `expires_at = $now + TTL` computed in SQL from the offer) is inserted **before** the units are updated, in the same transaction, because `units.reservation_id` is an immediate foreign key to it. The units get `reserved_until = expires_at`, so both lapse at the same instant.
- The predicate is written once, `availableUnitPredicate` in `inventory/state.sql.ts`, and used by reserve, its diagnosis, stock counts and the catalog, so no view of stock disagrees with what a reserve would take.
- Drop state is derived the same way (`ended` > `sold_out` > `live` > `upcoming`, never stored): a `sold_out` drop shows `live` again as soon as holds lapse, before any sweeper runs. `paused` is a flag on the state, not a fifth state.
- `GET /reservations/:id` shows `expired` for a `held` row whose `expires_at` has passed, before any sweeper runs. A lapsed hold also stops counting toward the player's limit.
- Numbered reservations store the serials actually reserved in `requested_serials`, so the reservation still shows them after its units went to another player.

## Back-office capability: kill switch

**Options**
- **Pause / kill switch:** the publisher stops a drop at once (wrong price, abuse, a bug) without ending it or touching stock.
- Others considered: bulk stock top-up, scheduled re-open, per-region limits. Each is useful, none stops harm in progress.

**Choice: pause / resume** (`POST /admin/offers/:id/pause|resume`, admin role checked in the API). Pause stamps `offers.paused_at` from the injected clock; resume clears it. Both are idempotent: a second pause keeps the first stamp, resuming a running drop changes nothing.

- Takes effect on the **next reserve statement**: the reserve `WHERE` requires `paused_at IS NULL` and reads the offer row on every request. Nothing caches it, so there is no propagation delay to wait out.
- Existing holds stay: their units remain reserved and the player can still pay on time. A late payment on a paused drop is refunded (design spec §7.3; lands with checkout, Task 9).
- `paused` is a flag next to the derived state (`live` + paused), not a fifth state, so the catalog and stock views keep one state model.
- The same back office edits `perPlayerLimit` and `reservationTtlSeconds` (`PATCH /admin/offers/:id`). Reserve reads both per request, so a change applies to the next reserve only: existing holds keep their `expires_at` (holds are never extended or shortened), and a limit lowered below what a player already holds keeps those units and refuses that player more until they are under it.
- A drop is created with all its unit rows in one transaction (`POST /admin/offers`), so a drop never exists without its stock.

**Trade-off:** pause does not cancel holds already made, so up to `stock` units can still sell after the switch. Cancelling holds would need a refund path for payments already in flight; holding the line at "no new reserves" keeps one write and no money movement.

## Own KPI: time-to-halt

**Metric:** once `POST /admin/offers/:id/pause` has returned 200, **0** reserve requests that start afterwards succeed. Target: 0, always.

**How it holds:** the pause commits before the 200 is sent; every reserve statement that starts later takes a fresh READ COMMITTED snapshot and sees `paused_at`. Proven by `test/integration/admin-offers.test.ts` ("KPI time-to-halt"): 50 parallel reserves by 50 different players, fired after the pause returned, give 0 × 201 and 50 × 409 `PAUSED`. Removing `paused_at IS NULL` from the reserve statement fails that test (checked by hand).

**Accepted window:** a reserve statement already running when the pause commits may still finish and succeed. That window is one statement long (milliseconds). Closing it would need `FOR SHARE` on the offer row in every reserve, which serialises reserves against admin writes on the hottest row of a live drop; not worth it for a window shorter than any human reaction.

**UI half (estimate):** the back-office and drop pages show "Paused" within one poll interval (≤ 2 s). Marked `estimate` until the frontend (Tasks 15, 17) exists and it is measured.
