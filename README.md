# DropVault

A limited-drop store for in-game offers. A publisher launches a drop (say 5,000 gem packs, or 300 numbered skins) that opens at a set time. Players reserve units for a short window, and a purchase completes only when the (mock) payment provider confirms it by a signed webhook. The inventory core guarantees no oversell, a per-player limit from the drop's config, all-or-nothing reservations that expire, and exactly one outcome per payment however webhooks arrive.

Design choices and trade-offs: [`DECISIONS.md`](DECISIONS.md).

## Setup

Needs Docker (with compose). From a clean clone (about 6 minutes on a laptop with the base images already pulled; the first pull of the Node, Postgres and nginx images adds to that):

```bash
docker compose up -d --build --wait                            # Postgres, payment mock, backend, frontend; returns once all are healthy (migrated)
docker compose exec backend node apps/backend/dist/seed/cli.js # demo data: wipes and reseeds the database
```

| Service | URL |
|---|---|
| App (frontend) | http://localhost:5173 (log in with a test login below) |
| Backend API | http://localhost:3000 (`GET /health`); the app reaches it as `/api/*` |
| Payment mock | http://localhost:4000 (pay page for `payUrl`) |
| Postgres | localhost:5432, db/user/password `dropvault` |

Host ports follow `FRONTEND_PORT`, `BACKEND_PORT`, `PAYMENT_MOCK_PORT`, `POSTGRES_PORT`. Every variable in `docker-compose.yml` has a dev default; the secrets there (`dev-only-change-me`) are not secrets: replace them anywhere shared.

## Test logins

Password for every seeded account: `dropvault`. The login page lists the admin and `player1..5` as `email:password`; a click fills the form.

| Login | Role |
|---|---|
| `admin@dropvault.test` | admin (back office at `/admin`) |
| `player1@dropvault.test` … `player5@dropvault.test` | player |
| `load-001@dropvault.test` … `load-600@dropvault.test` | player (load tests) |

## Tests

Local toolchain for these: Node 22.12+, pnpm (`corepack enable`), then `pnpm install`.

```bash
pnpm test                          # all unit + integration tests (needs Postgres: docker compose up -d postgres)
pnpm --filter backend test:proof   # the four proof tests, against the running stack above
```

The proof tests talk HTTP only to `API_URL` (default `http://localhost:3000`) and `MOCK_URL` (default `http://localhost:4000`, key `MOCK_API_KEY`). Each creates its own drop and prints one line, e.g. `PROOF 1 PASS stock_total=50 available=0 reserved=0 sold=50 confirmed=50`:

1. 500 players reserve-and-pay in parallel on 50 pooled units → exactly 50 confirmed, stock 0.
2. (a) players race for serial #7 → one winner; (b) one player fires 20 parallel reserves at limit 2 → at most 2 held (the per-player in-flight cap of 3 answers most with 429, so 3 race the database limit; at least one must get its 409).
3. The same `succeeded` webhook ×3, then a late `failed` → one confirmed order, stock sold once.
4. A hold lapses on the controlled clock (no real waiting) → another player reserves the units; the late payment is refunded.

The proofs add their own drops (titled `proof …`) to the catalog; run setup command 2 again to get the clean demo data back.

In Claude Code, the `verify-dropvault` skill (`.claude/skills/verify-dropvault/SKILL.md`; ask Claude to "verify DropVault") checks the stack is up and seeded, runs the four proofs and prints a pass/fail table with the stock numbers.

### Load test

`node scripts/load.mjs` (Node 22.12+, no install needed) fires `POST /reservations` from up to 600 seeded load players at once against the running stack and prints status counts, latency p50/p95/p99 and the drop's stock. By default it creates its own pooled drop (300 players, 100 units, limit 1); `--players`, `--units`, `--limit`, `--qty` change that, `--offer <id>` targets an existing live drop, `--pay` also checks out and confirms each hold by signed webhook. Needs the test-only API below.

### Test-only API (dev stack only)

The compose backend runs with `CLOCK_MODE=controllable`, which mounts `/__test/*` (clock advance, sweep, load-player sessions, reseed at the controlled time). Every route needs an admin session. A backend with the default `CLOCK_MODE=system` has none of these routes, and one with `NODE_ENV=production` (the image's default; compose sets `development`) refuses to start with `CLOCK_MODE=controllable`.

## What was cut

Everything in the brief's "Must work" row is built and demoable: catalog with combinable filters (kept in the URL) and the date-time range filter, reservation with a server-clock countdown and expiry, checkout confirmed only by the signed mock webhook, per-player limit from the drop's config, login with My purchases and receipt QR, gifting with a one-time claim link, back office, two-command setup, the verify skill and the four proof tests. The optional items from brief §5:

- **Live stock for players:** polling only. The drop page re-reads stock, the serial grid and the player's remaining limit every 5 s while the drop is live; no SSE or WebSocket. Push would save requests at scale (see `DECISIONS.md`, Scale), not change correctness.
- **Stock meter component:** not built. The back office shows available / reserved / sold as three numbers, polled every 2 s while live.
- **Manual refund from the back office:** not built. Refunds happen only automatically (a late payment that cannot be fulfilled, or a second payment of an order that is already confirmed). It would need an admin endpoint, a decision on whether units go back to stock, and a guard against refunding twice.
- **Virtual queue / waiting room:** not built; described as the first change in `DECISIONS.md`, Scale.
- **Back-office extras:** pause / resume (the kill switch) is built and is the proposed own capability; limit and TTL can be edited on a live drop. Add stock mid-drop, a sales chart per minute, CSV export and fraud flags: not built.
- **Player extras** (wishlist and notify-on-drop, bundle discounts, receipt email): not built.
- **Gift link delivery:** the backend logs the link instead of sending mail (no mail catcher): `docker compose logs backend | grep GIFT_CLAIM_LINK`. The gift is addressed by the recipient's email, not a player id (`DECISIONS.md`, Authorization and gifts).
- **Row-level security in Postgres:** considered and deferred (`DECISIONS.md`, Authorization and gifts); ownership is filtered in SQL and proven by tests.
