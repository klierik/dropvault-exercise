# DropVault

A limited-drop store for in-game offers. A publisher launches a drop (say 5,000 gem packs, or 300 numbered skins) that opens at a set time. Players reserve units for a short window, and a purchase completes only when the (mock) payment provider confirms it by a signed webhook. The inventory core guarantees no oversell, a per-player limit from the drop's config, all-or-nothing reservations that expire, and exactly one outcome per payment however webhooks arrive.

Design choices and trade-offs: [`DECISIONS.md`](DECISIONS.md).

## Setup

Needs Docker (with compose). From a clean clone:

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

### Test-only API (dev stack only)

The compose backend runs with `CLOCK_MODE=controllable`, which mounts `/__test/*` (clock advance, sweep, load-player sessions, reseed at the controlled time). Every route needs an admin session. A backend with the default `CLOCK_MODE=system` has none of these routes, and one with `NODE_ENV=production` (the image's default; compose sets `development`) refuses to start with `CLOCK_MODE=controllable`.

## What was cut

- **Frontend pages:** the foundation (login, role-aware shell, themed UI layer, server-clock countdowns) the catalog (combinable filters kept in the URL, date-time range picker) and the buy path (drop page with a keyboard serial picker, reservation countdown, pay on the mock, a return page that waits for the webhook and offers a retry after a failed payment, My reservations for ongoing holds) My purchases (receipt QR), gift claim and the back office (create drops, live stock, kill switch, limit/TTL edit, orders with webhook history) are built. Gift links are not emailed: the backend logs them (`docker compose logs backend | grep GIFT_CLAIM_LINK`). The API is complete and covered by tests.
- Optional brief features (live stock for players, stock meter, manual refund, waiting room): not built.
- Row-level security in Postgres: considered and deferred (`DECISIONS.md`, authorization); ownership is filtered in SQL and proven by tests.
