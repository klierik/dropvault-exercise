---
paths:
  - "apps/backend/**"
---

# apps/backend

Status: Task 2 of 18 done — env, clock, schema, migrations, error body, `/health`. Not in compose yet; seed arrives with Task 4.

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
  db/                     schema.ts, db.module.ts, migrate.ts, migrations/ (generated, never hand-edit an applied one)
  common/                 domain-error.ts, error.filter.ts, server-now.middleware.ts, ids.ts, zod.pipe.ts (body → 400 VALIDATION)
test/
  unit/                   no DB
  integration/            bootTestApp() on dropvault_test (created by helpers/global-setup.ts if missing)
  helpers/
```

## Commands (from the repo root)

```
pnpm --filter backend dev                  backend on :3000, watch mode (migrates on start)
pnpm --filter backend test                 backend tests (needs Postgres up; creates dropvault_test if missing)
pnpm --filter backend test clock           tests whose path matches "clock"
pnpm --filter backend db:generate <name>   generate a migration from db/schema.ts
docker compose up -d postgres              start Postgres (healthcheck: pg_isready)
```

## Env

Every variable has a dev default in `src/config/env.ts`, so a `.env` is optional; the full list with comments is `apps/backend/.env.example`. A new variable goes into both in the same commit.
