---
paths:
  - "apps/backend/**"
---

# apps/backend

Status: Task 12 of 18 done — env, clock, schema, migrations, error body, `/health`, cookie-JWT auth with roles, idempotent demo seed, reserve (`POST /reservations`, `GET /reservations/:id`), public catalog (`GET /games`, `/offers`, `/offers/:id`, `/offers/:id/units`), admin offers API (create, list, stock, limit/TTL edit, pause/resume), checkout + payment webhooks (late payment, refunds), orders, my purchases and one-time gift claims, admin order history, sweeper, test-only API (`CLOCK_MODE=controllable`), runs in docker compose, proof tests against the running stack.

How to write code here (layers, errors, validation, clock, tests): the `nestjs-backend-conventions` skill. This file holds the facts.

## Stack

- NestJS 12, Express adapter. **ESM-only**: relative imports end in `.js`.
- Compiled with SWC (Nest DI needs decorator metadata); Vitest uses `unplugin-swc`.
- Drizzle ORM + `pg`, PostgreSQL 16; zod for env and request validation.
- Port 3000.

## Layout

```
src/            main.ts, app.module.ts, health.controller.ts
  config/env.ts           zod-parsed env; every variable has a dev default
  clock/clock.ts          CLOCK token, SystemClock, ControllableClock
  db/                     schema.ts, db.module.ts (POOL_MAX 30), migrate.ts, truncate.ts (truncateAll), migrations/ (generated, never hand-edit an applied one)
  auth/                   POST /auth/login|logout, GET /me; cookie dv_session (JWT HS256, 12 h, iat/exp from CLOCK);
                          global JwtGuard + @Public() (a public route still gets req.user from a valid cookie; a bad one stays anonymous),
                          RolesGuard + @Roles('admin'), @CurrentUser(), @OptionalUser() (AuthUser | null); password.ts (bcrypt)
  seed/                   data.ts (fixed-seed PRNG: 3 games, 150 offers, 606 users; times relative to `now`),
                          seed.ts runSeed(db, now) (truncate + insert, one transaction), guard.ts (local hosts only),
                          cli.ts (migrate + seed; built into dist-seed/ so it never deletes a running backend's dist/)
  catalog/                public GET /games, /offers (OfferListQuery), /offers/:id, /offers/:id/units; GET /offers/:id/my-limit (session, own MyLimitController: CatalogController is class-level @Public); read-only repository (also listAll/getOffer for admin)
  admin/                  @Roles('admin'): POST/GET /admin/offers, PATCH /admin/offers/:id, POST :id/pause|resume, GET :id/stock;
                          admin.repository.ts writes offers (insert only if the game exists, paused_at, limit/TTL); units via inventory
                          GET /admin/orders?offerId&status&page (50 per page, newest first), GET /admin/orders/:id (+ payments, webhook events; bad id 404);
                          admin-orders.repository.ts: read-only
  inventory/              state.sql.ts: availableUnitPredicate + dropStateSql, THE definition of available and drop state (catalog reads it);
                          reserve.sql.ts (holder lock + find-and-reserve, §6.2), inventory.repository.ts: the ONLY writer of units
                          (lockHolder, reserveUnits, diagnose, sellHeld, releaseReservations, stockCounts, createUnits)
  reservations/           POST /reservations (any logged-in user; max 3 in flight per user, else 429), GET /reservations/:id (buyer only, else 404),
                          GET /me/reservations (caller's held, unexpired holds as buyer, gifts included; filtered in SQL);
                          reservations.repository.ts inserts the 'held' row before units (immediate FK)
  payments/               POST /webhooks/payment (@Public, HMAC over rawBody; one tx per event, conditional-UPDATE state machine; refunds after commit, in the background, via RefundService.kick → flushPending);
                          POST /reservations/:id/checkout (buyer only; one tx under the reservation row lock, provider called inside it);
                          PAYMENT_PROVIDER token: HttpPaymentProvider (PAYMENT_MOCK_URL + X-Api-Key) in the app, FakePaymentProvider in tests
  sweeper/                SweeperService.runOnce({ batchSize? = 1000 }): one sweep at a time (exclusive queue); per batch locks lapsed 'held' reservations FOR UPDATE SKIP LOCKED, marks them and their
                          awaiting_payment orders 'expired', frees their units; then RefundService.flushPending(); bookkeeping only. Interval SWEEP_INTERVAL_MS,
                          started in main.ts (never in bootTestApp; tests call runOnce)
  test-api/               imported only when CLOCK_MODE=controllable; @Roles('admin'), 404 unless CLOCK is a ControllableClock:
                          GET /__test/clock, POST /__test/clock/advance {ms} | reset, POST /__test/sweep, POST /__test/sessions {count ≤ 600} (load-* players),
                          POST /__test/seed (runSeed at the controlled now; wipes users)
  orders/                 GET /orders/:id (buyer any status + payments + reservationId/reservationExpiresAt, gift recipient confirmed only, else 404), GET /me/purchases;
                          GET /gifts/:token, POST /gifts/:token/claim (recipient only, else 404; unclaimed past expiry 410; single use by one conditional UPDATE, repeat 409);
                          orders.repository.ts: every read filters on the viewer in SQL (no read by order id alone)
  common/                 domain-error.ts, error.filter.ts, server-now.middleware.ts, ids.ts, zod.pipe.ts (body → 400 VALIDATION),
                          inflight-limiter.ts (in-process per-key cap)
test/
  unit/                   no DB
  integration/            bootTestApp() on dropvault_test (created by helpers/global-setup.ts if missing)
  proof/                  HTTP-only proof tests against the running stack (vitest.proof.config.ts, not in `pnpm test`):
                          proof-client.ts (admin API, /__test, mock /deliver; prints `PROOF <n> <PASS|FAIL> stock_total=… …`), 1..4-*.proof.test.ts
  helpers/                app.ts bootTestApp({ extraControllers?, testApi? }) → { app, clock, db, provider: FakePaymentProvider (fake-provider.ts), close }, login.ts insertUser + loginAs,
                          webhook.ts postWebhook, paidReservation, confirmedPurchase (→ giftToken from the log line),
                          factories.ts createGame(db, name?), createOffer(db, now, overrides? incl. gameId/category/description) + createPlayer(t, email?, role?) (session signed, no HTTP login)
```

## Commands (from the repo root)

```
pnpm --filter backend dev                  backend on :3000, watch mode (migrates on start)
pnpm --filter backend test                 backend tests (needs Postgres up; creates dropvault_test if missing)
pnpm --filter backend test clock           tests whose path matches "clock"
pnpm --filter backend test:proof           proof tests against the running stack (API_URL, MOCK_URL, MOCK_API_KEY; defaults fit compose)
pnpm --filter backend db:generate <name>   generate a migration from db/schema.ts
pnpm --filter backend seed                 build contracts + seed, migrate, then WIPE and reseed DATABASE_URL (~4 s, ~261k unit rows);
                                           refuses a non-local host unless SEED_ALLOW_REMOTE=true. Drop times use wall-clock
                                           now: restart a CLOCK_MODE=controllable backend after reseeding (its offset is in memory), or call POST /__test/seed
docker compose up -d postgres              start Postgres (healthcheck: pg_isready)
```

## Docker

`apps/backend/Dockerfile` (context: repo root; two stages like the mock's; runtime image has prod deps and `dist` only, no Nest CLI). The image sets `NODE_ENV=production`, under which `env.ts` refuses `CLOCK_MODE=controllable`; no `HEALTHCHECK` in the image (compose defines it). Compose service `backend`: `NODE_ENV=development`, `CLOCK_MODE=controllable`, `DATABASE_URL` → `postgres:5432`, `PAYMENT_MOCK_URL=http://payment-mock:4000`, `PUBLIC_API_URL=http://backend:3000` (the mock posts webhooks there), secrets shared with the mock, host port `${BACKEND_PORT:-3000}`, healthcheck `GET /health`, starts after postgres and payment-mock are healthy. Migrations run on boot. Seed inside: `docker compose exec backend node apps/backend/dist/seed/cli.js` (`pnpm seed` needs the dev toolchain).

## Env

Every variable has a dev default in `src/config/env.ts`, so a `.env` is optional; the full list with comments is `apps/backend/.env.example`. A new variable goes into both in the same commit.
