# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

DropVault: a limited-drop store for in-game offers. A publisher launches a drop (e.g. 5,000 gem packs, or 300 numbered skins) that opens at a set time; players reserve units for a short window, and a purchase completes only when the (mock) payment provider confirms it by webhook.

This is a time-boxed (4–6 h) take-home test for a Team Lead role. The reviewers start the system from the README, run the tests plus their own checks against the API, then hold a 60-minute live session on this code. Correctness of the inventory core beats UI polish.

## Status

All tasks (1–19) done; Task 18 delivered the final docs: `DECISIONS.md` complete (seven decisions, caching, latency measured, scale, security, own KPI, AI workflow), README "What was cut" per brief §5, clean run timed at ~6 min and verify 5/5 PASS (plan: local `.claude/plans/`): pnpm workspace, shared contracts, Postgres in compose, backend skeleton, cookie-JWT auth with server-side roles, idempotent demo seed (`pnpm --filter backend seed`; logins `admin@dropvault.test`, `player1..5@dropvault.test`, `load-001..600@dropvault.test`, password `dropvault`), inventory core: `POST /reservations` (atomic find-and-reserve, per-holder limit, gifts) and `GET /reservations/:id`; public catalog: `GET /games`, `GET /offers` (filters, paging, derived drop state), `GET /offers/:id`, `GET /offers/:id/units` (per-viewer serial grid), `GET /offers/:id/my-limit` (caller's limit/used/remaining, login required, display only); admin back office API: `POST/GET /admin/offers`, `PATCH /admin/offers/:id` (limit, TTL), `POST /admin/offers/:id/pause|resume` (kill switch), `GET /admin/offers/:id/stock`; checkout and payments: `POST /reservations/:id/checkout` (one provider payment per reservation), `POST /webhooks/payment` (HMAC-verified, idempotent state machine, late payment fulfilled or refunded, refunds after commit); orders and gifts: `GET /orders/:id` (buyer also gets payments, `reservationId` and its expiry), `GET /me/purchases`, `GET /me/reservations` (caller's held, unexpired holds as buyer) (ownership filtered in SQL, same 404 for not-yours), `GET /gifts/:token`, `POST /gifts/:token/claim` (recipient only, single-use, expires); admin order history: `GET /admin/orders` (filters, paging), `GET /admin/orders/:id` (payments + webhook events); sweeper (expiry bookkeeping, refund retry; correctness never depends on it); test-only API `/__test/*` (clock, sweep, sessions, seed; only when `CLOCK_MODE=controllable`, admin only); `apps/payment-mock` (pay page, HMAC-signed webhooks with retries, delivery control for duplicates/late/out-of-order events, idempotent refunds) with signing helpers in `@dropvault/contracts/server`. Full backend stack in compose (`docker compose up -d --build --wait`, then seed with `docker compose exec backend node apps/backend/dist/seed/cli.js`; backend runs `CLOCK_MODE=controllable`); four proof tests against the running stack (`pnpm --filter backend test:proof`, `apps/backend/test/proof`) and the `verify-dropvault` skill; `README.md` written. `apps/frontend` (Vite, React 19, Mantine 9): themed `src/ui` layer (ESLint keeps `@mantine/*` inside it), `api<T>()` client that syncs a server clock from `X-Server-Now` (countdowns follow server time), login (clickable demo accounts, admin and players, fill the form), session, role routes and shell ("My reservations" link only while a hold is unexpired, "My purchases" for every role); served by nginx in compose on :5173 with `/api` proxied to the backend; catalog `/` (filters in the URL, own `DateTimeRangePicker` emitting ISO UTC); drop page `/drops/:id` (own keyboard `SerialPicker`, quantity capped by `my-limit`, gift email only while live and not paused), reservation page `/reservations/:id` (server-clock countdown, Pay → mock) and `/orders/:id/return` (polls the order, never writes; latest payment failed while the hold lasts → "Payment failed" + retry link); `/reservations` (my ongoing holds, row → payment page); `/purchases` (own and sent-gift rows, receipt QR only where the server sends `receiptId`); gift claim `/gift/:token` (login, then claim; claimed / already claimed / expired / not found); back office `/admin/*` (admin role; drops list with per-row pause/resume, create drop with own `DateTimeInput`, drop page (link to the public page) with live stock polled every 2 s while live, kill switch, limit/TTL edit; orders with filters in the URL, order detail with payments and webhook history).

## Repository map

Per-workspace facts (stack, layout, commands, env) live in path-scoped rules under `.claude/rules/`; they load when you work on files in that workspace. How to write code there lives in the skills.

| Path | Rule (facts) | Skill (conventions) |
|---|---|---|
| `apps/backend` | `.claude/rules/backend.md` | `nestjs-backend-conventions` |
| `packages/contracts` | `.claude/rules/contracts.md` | `nestjs-backend-conventions` |
| `apps/payment-mock` | `.claude/rules/payment-mock.md` | `nestjs-backend-conventions` |
| `apps/frontend` | `.claude/rules/frontend.md` | `react-frontend-conventions` |
| `docker-compose.yml` | `postgres` (db/user/password default `dropvault`, host port `${POSTGRES_PORT:-5432}`), `payment-mock` (host port `${PAYMENT_MOCK_PORT:-4000}`) and `backend` (host port `${BACKEND_PORT:-3000}`, `CLOCK_MODE=controllable`, webhooks via `http://backend:3000`) and `frontend` (nginx, host port `${FRONTEND_PORT:-5173}`, `/api/` proxied to the backend) | |

## Toolchain (whole repo)

Node 22.12+ (`.nvmrc` 22), pnpm workspaces, TypeScript 6.0 strict (pinned below 6.1: typescript-eslint does not support TS 7 yet), ESM everywhere, Vitest (root `vitest.config.ts` with `test.projects`; the old `vitest.workspace.ts` file was removed in Vitest 4), ESLint flat config + typescript-eslint.

Commands (from the repo root; per-workspace commands are in its rule):

```
pnpm install                                           install
pnpm -r build                                          build every package (contracts dist + backend dist)
pnpm test                                              all tests (Vitest projects; backend needs Postgres up)
pnpm -r typecheck                                      typecheck every package
pnpm lint                                              ESLint
docker compose up -d postgres                          start Postgres
docker compose up -d --build --wait                    full stack: postgres, payment-mock, backend, frontend (returns when healthy)
docker compose exec backend node apps/backend/dist/seed/cli.js   seed the compose stack (wipes it)
pnpm --filter backend test:proof                       four proof tests against the running stack
node scripts/load.mjs [--players N] [--pay]            load test: N seeded players reserve at once (running stack)
```

MCP servers (`.mcp.json`, approve on first start): `mantine` (Mantine docs and props) and `context7` (current docs for React, Vite, TanStack, NestJS and others). React, Vite, NestJS and TanStack have no working official MCP server.

Hooks (installed by `pnpm install` via husky): **pre-commit** runs `vitest related` on the staged files (by hand: `pnpm test:related <file>...`); **pre-push** runs `pnpm -r typecheck && pnpm lint && pnpm test` (Postgres must be up). Claude Code: a `PostToolUse` hook queues every file Claude edits, and a `Stop` hook runs the related tests once Claude ends its turn, so a file is never tested mid-edit; failures block the stop (up to 3 times in a row) and go back to Claude to fix. Never bypass with `--no-verify`.

## Invariants (never trade these for speed)

- **No oversell:** sold + reserved never exceeds stock; stock never below zero; a numbered serial is sold at most once. Enforce in the data store atomically, not with read-then-write in application code.
- **Per-player limit** per offer comes from the drop's back-office config, never a constant, and must hold under parallel requests from the same player. Gifts count toward the *recipient's* limit.
- **Reservations** are all-or-nothing for multi-unit requests, default 7 minutes (configurable), cannot be extended or renewed.
- **Time goes through an injectable clock.** Expiry must be testable with a controlled clock and no real waiting, including when tests run against the running stack.
- **Only the signed webhook confirms a purchase**, never the browser redirect. Webhooks can arrive duplicated, late, or out of order (`failed` after `succeeded`): exactly one outcome per payment. Unsigned or tampered webhooks change nothing.
- **Authorization is server-side:** players never read other players' purchases; back office is role-protected in the API, not only in the UI.
- Receipt IDs / QR payloads and gift-claim tokens are unguessable; claim tokens expire and are single-use.
- No secrets committed; use example env files.

## Required deliverables (keep in sync with the code)

- `README.md`: what it is, setup in ≤ 2 commands from a clean machine (< 10 min), test logins, what was cut.
- `DECISIONS.md`: the seven decisions (inventory model, concurrency, reservation state + expiry, webhook handling, late payment, caching, data stores) with options / choice / trade-off; written KPIs (caching, latency, scale at 300k players / 10k units with AWS services, security, own KPI); AI-workflow section incl. one case where Claude was wrong and how it was caught. Written answers must match the code.
- `AI_LOG.md`: the main user prompts, word for word, in order. A `UserPromptSubmit` hook captures every prompt to gitignored `.claude/ai-log/raw-prompts.jsonl`; curate it into `AI_LOG.md` with the `maintaining-ai-log` skill (redactions are marked, never silent).
- `.claude/skills/verify-dropvault/SKILL.md`: runs the four proof tests against the running stack and prints a pass/fail report with stock numbers.
- Four proof tests: 500 parallel reserve-and-pay on 50 units → exactly 50 confirmed, stock 0; parallel attempts on one serial → 1 winner, and one player firing 20 parallel requests at limit 2 → ≤ 2 units; same `succeeded` webhook ×3 + late `failed` → exactly 1 confirmed order and correct stock; controlled-clock expiry returns units and another player can reserve them.