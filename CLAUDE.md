# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

DropVault: a limited-drop store for in-game offers. A publisher launches a drop (e.g. 5,000 gem packs, or 300 numbered skins) that opens at a set time; players reserve units for a short window, and a purchase completes only when the (mock) payment provider confirms it by webhook.

This is a time-boxed (4–6 h) take-home test for a Team Lead role. The reviewers start the system from the README, run the tests plus their own checks against the API, then hold a 60-minute live session on this code. Correctness of the inventory core beats UI polish.

## Status

Tasks 1–2 of 18 done: pnpm workspace, shared contracts, Postgres in compose, backend skeleton (env, clock, schema, migrations, error body, `/health`). `apps/payment-mock` and `apps/frontend` are not created yet; the backend is not in compose yet.

Stack: Node 22.12+ (`.nvmrc` 22), pnpm workspaces, TypeScript 6.0 strict (pinned below 6.1: typescript-eslint does not support TS 7 yet), Vitest (root `vitest.config.ts` with `test.projects`; the old `vitest.workspace.ts` file was removed in Vitest 4), ESLint flat config + typescript-eslint, PostgreSQL 16. Backend: NestJS 12 (ESM-only, so relative imports end in `.js`), compiled with SWC (Nest DI needs decorator metadata; Vitest uses `unplugin-swc`), Drizzle ORM + `pg`, zod.

Layout so far:

```
packages/contracts/src/   enums.ts (tuples + union types), errors.ts (ErrorCode, ApiError), index.ts (browser-safe entry)
                          tests/tooling read src via the "source" export condition; Node reads dist (pnpm -r build)
apps/backend/src/         main.ts, app.module.ts, config/env.ts, clock/clock.ts, db/{schema,db.module,migrate}.ts,
                          db/migrations/ (generated), common/{domain-error,error.filter,server-now.middleware,ids}.ts,
                          health.controller.ts
apps/backend/test/        unit/ (no DB), integration/ (bootTestApp on dropvault_test), helpers/
docker-compose.yml        postgres only for now (db/user/password default `dropvault`, host port `${POSTGRES_PORT:-5432}`)
```

Commands (from the repo root):

```
pnpm install                                           install
pnpm -r build                                          build contracts dist + backend dist
pnpm test                                              all tests (Vitest projects; backend needs Postgres up)
pnpm vitest run packages/contracts/src/enums.test.ts   single test file
pnpm --filter backend test                             backend tests (creates dropvault_test if missing)
pnpm --filter backend test clock                       backend tests whose path matches "clock"
pnpm --filter backend dev                              backend on :3000, watch mode (migrates on start)
pnpm --filter backend db:generate <name>               generate a migration from db/schema.ts
pnpm -r typecheck                                      typecheck every package
pnpm lint                                              ESLint
docker compose up -d postgres                          start Postgres (healthcheck: pg_isready)
```

Backend env: every variable has a dev default; see `apps/backend/.env.example`. Seed arrives with Task 4.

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

## Working rules

- Build from scratch: no starter kits, boilerplates or admin templates. The UI uses an own themed component layer over a base library; the serial picker (keyboard-usable grid: free / reserved-by-others / reserved-by-me / sold) and the single-control date+time range filter are custom work.
- Keep commit history real and granular; never squash. Commit, push and open PRs with the `create-pr-and-commit` skill.
- Server code (apps/backend, packages/contracts, apps/payment-mock) follows the `nestjs-backend-conventions` skill; apps/frontend follows `react-frontend-conventions`.
- Any code change that a doc describes updates that doc in the same commit: follow the `maintaining-docs` skill and run its `check-docs.sh` before committing.
- Use only the candidate brief as the source of requirements.
- If time runs short, cut from the optional features upward and record the cut in `README.md`.
