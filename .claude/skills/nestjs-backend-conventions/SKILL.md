---
name: nestjs-backend-conventions
description: Use when writing, structuring, testing or reviewing server code in DropVault — apps/backend (NestJS 12 ESM, SWC, Drizzle, PostgreSQL 16), packages/contracts (zod schemas) or apps/payment-mock (Fastify); adding an endpoint, controller, service, repository, module, migration, env var, error code or integration test; deciding where a file goes. Symptoms include "add an endpoint", "admin endpoint", "new module", "nest g", "validate the body", "BadRequestException", "ConfigService", "process.env", "Date.now", "new Date()", "SQL now()", "Drizzle query", "migration", "jest", "mock the repository", "integration test", "bootTestApp", "error code", "webhook".
---

# NestJS backend conventions (DropVault)

## Overview

The backend exists to make the inventory invariants in `CLAUDE.md` provable. Every convention below serves one of three things: **one atomic SQL statement per inventory decision**, **time only from the injected clock**, **every error a typed code in one body shape**. Code that "works" but breaks one of these fails review.

Layout is the target from the implementation plan. Once code exists, `ls apps/backend/src` wins over this file; if they disagree, follow the code and fix this skill in the same commit.

## Where things go

```
packages/contracts/src/         zod schemas + TS types shared by backend, frontend, mock, tests
  <area>.ts                     catalog, reservations, orders, admin, webhook, errors (ErrorCode), enums
  server/signature.ts           node-only (entry "@dropvault/contracts/server"): signWebhook, verifyWebhookSignature
apps/backend/src/
  main.ts, app.module.ts        bootstrap: rawBody: true, migrations, global JwtGuard, ErrorFilter (APP_FILTER), ServerNowMiddleware
  config/env.ts                 THE env: zod-parsed once at boot, exported as `env`
  clock/clock.ts                CLOCK token, Clock, SystemClock, ControllableClock
  db/schema.ts, migrations/     Drizzle schema; generated migrations (never hand-edit an applied one)
  common/                       DomainError, ErrorFilter, ServerNowMiddleware, ids.ts (receipt ids, gift tokens), zod pipe
  auth/                         login, JwtGuard (global) + @Public(), RolesGuard + @Roles('admin'), @CurrentUser()
  inventory/                    reserve.sql.ts + inventory.repository.ts: the ONLY code that writes `units`
  <domain>/                     catalog, reservations, payments, orders, admin, sweeper, test-api, seed
apps/backend/test/
  helpers/app.ts                bootTestApp(): Nest app + ControllableClock + truncated test DB
  helpers/global-setup.ts       creates dropvault_test if missing
  unit/<topic>.test.ts          pure functions (env, clock, ids); no DB
  helpers/factories.ts          createOffer, createPlayer (with session cookie)
  integration/<topic>.test.ts   Vitest + supertest against real Postgres
  proof/*.proof.test.ts         the four proof tests, HTTP against the running stack
apps/payment-mock/src/          Fastify, in-memory store; signs with contracts/server
```

A new endpoint goes into the **domain module that owns the table it writes**: offer settings → `admin/`, anything touching `units` → through `inventory/`. Tables are `users, games, offers, units, reservations, orders, payments, webhook_events, gift_claims`. A "drop" in the UI is an `offers` row; there is no `drops` table. Column names to use, not guess: `offers.opens_at, ends_at, paused_at, per_player_limit, reservation_ttl_seconds, stock_type, stock_total`; `units.status ('free'|'reserved'|'sold'), holder_id, reservation_id, reserved_until, order_id`. Check `db/schema.ts` for the rest.

Business rules (what happens to held units, late payments, gifts, paused or ended drops) live in `DECISIONS.md`; until it covers a topic, in the design spec `.claude/specs/*-design.md`. Read the relevant section before changing offer timing, reservation, payment or gift behaviour; do not infer the rule from the endpoint you are writing.

## Module system (NestJS 12 is ESM-only)

- `apps/backend` is `"type": "module"` with `NodeNext` resolution: relative imports end in `.js` (`import { env } from '../config/env.js'`), even in tests.
- Nest DI needs decorator metadata, which esbuild/oxc do not emit: `nest build` uses the SWC builder and Vitest uses `unplugin-swc`. Never switch either to the default transformer. Inject tokens with `@Inject(TOKEN)`.
- `@dropvault/contracts` resolves to TS source in tests and tooling (`source` condition) and to `dist` in Node: run `pnpm -r build` before `node dist/main.js`.

## Layers

`controller → service → repository → Drizzle/SQL`.

- **Controller:** route, guards, parse the body with the contracts schema, call one service method, return a contracts type. No SQL, no business `if`.
- **Service:** reads `clock.now()` once per request, opens the transaction (`withTx`), maps "0 rows" to a `DomainError`.
- **Repository:** SQL only. Every decision that guards state (limit, stock, "not ended", status transition) lives **inside the `WHERE`** of the statement that writes, with `$now` as a parameter. A read that is followed by a write that depends on it is a bug.

## Example

A complete admin endpoint (contracts schema, controller with `@Roles` and `ZodPipe`, service with clock + one guarded `UPDATE` + diagnostic read): [REFERENCE.md](REFERENCE.md). Read it before writing your first endpoint.

## Non-negotiables

| Rule | Instead of |
|---|---|
| Time: `@Inject(CLOCK) clock` → `clock.now()`, passed to SQL as a parameter | `Date.now()`, `new Date()`, SQL `now()`/`CURRENT_TIMESTAMP` in inventory, payment, gift, state or expiry code. Only `seed.ts` may use real time, with a comment. |
| Errors: `throw new DomainError(code, status, message?)`; `code` is a contracts `ErrorCode`; ErrorFilter renders `{ "error": { "code", "message" } }` | `BadRequestException`, `ConflictException`, hand-built error JSON. New code → add it to `ErrorCode` in contracts first. |
| Validation: contracts zod schema through `ZodPipe` at the controller | class-validator DTOs, `safeParse` inside handlers, backend-only request types |
| Config: `env` from `config/env.ts` (zod schema with default); add the var to `apps/backend/.env.example` and the compose default in the same commit | `ConfigService`, `process.env` outside `config/env.ts` |
| Auth: global `JwtGuard`; `@Public()` only with a one-line reason; `@Roles('admin')` on every `admin/*` controller; player data filtered by `@CurrentUser().id`, never by an id from the URL | per-controller guard lists, trusting `:userId` params |
| Units: written only by `inventory.repository.ts` | `db.update(units)` anywhere else |
| Webhooks: verify with `verifyWebhookSignature` over `req.rawBody`; idempotency via `webhook_events.event_id` unique; each payment transition is one `UPDATE … WHERE status = <from>` | parsing then re-stringifying the body, checking status in TS before updating |
| Secrets/ids: `newReceiptId()` / `newGiftToken()` from `common/ids.ts`; store only `sha256Hex(token)` | `Math.random`, uuid as a secret, storing raw tokens |
| Logging: Nest `Logger` | `console.log` |

## Tests

- Runner is **Vitest** (`describe/it/expect` from `vitest`, `vi.fn()`). No Jest.
- Behaviour touching SQL is tested in `test/integration/` with `bootTestApp()` against real Postgres and HTTP via supertest. Do not mock the repository: the guard is in the `WHERE`, and a mock never runs it.
- Move time with `clock.advance(ms)`, never with `sleep`.
- Every endpoint gets: the happy path, the 0-rows/conflict path with its `ErrorCode`, a 400 for invalid body, and for `admin/*` a player cookie → 403.
- Anything about concurrency: fire the requests in parallel with `Promise.all` and assert the final DB counts.
- Commands: `pnpm --filter backend test`, one file `pnpm --filter backend test <name>` (no `--`: with it pnpm passes the filter through and Vitest runs everything).

## Same commit

- New env var → `apps/backend/.env.example` + compose default.
- Behaviour a decision describes (limit, TTL, expiry, webhook, late payment, kill switch) → DECISIONS.md (see `maintaining-docs`).
- Schema change → edit `db/schema.ts`, `pnpm --filter backend db:generate <name>`, commit both. Name every constraint you will assert on.

## Red flags: stop

- `Date.now()`, `new Date()` or `now()` in a diff outside `clock.ts` / `seed.ts`.
- A `select` whose result decides a following `update`/`insert`.
- `@nestjs/common` exception classes, `ConfigService`, `process.env`, `jest` in new code.
- A repository mocked in a test that claims to prove a guard, limit or state transition.
- An `admin/*` route without `@Roles('admin')` and without a 403 test.
