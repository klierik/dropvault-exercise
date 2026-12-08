---
name: verify-dropvault
description: Use when asked to verify DropVault, prove the inventory invariants, run the proof tests, check "no oversell", or confirm the running stack works before a review, a push or submission; also after changes to reservations, payments, webhooks, the sweeper, the clock or docker-compose.yml.
---

# Verify DropVault

Runs the four proof tests against the **running** compose stack and reports pass/fail with stock numbers. The proofs are HTTP-only (`apps/backend/test/proof`), each creates its own drop, so they can run any number of times on the same stack.

## 1. Preconditions

```bash
docker compose ps --format '{{.Service}} {{.Status}}'
```

Need `postgres`, `payment-mock`, `backend` all `(healthy)`. If not:

```bash
docker compose up -d --build --wait
```

Seeded? `curl -s -o /dev/null -w '%{http_code}\n' -H 'content-type: application/json' -d '{"email":"admin@dropvault.test","password":"dropvault"}' localhost:3000/auth/login` must print `200`. If not (or the run says `seeded load players: got 0`):

```bash
docker compose exec backend node apps/backend/dist/seed/cli.js
```

## 2. Run

```bash
pnpm --filter backend test:proof 2>&1 | tee /tmp/dropvault-proof.log | grep -E 'PROOF|Tests |Error'
```

Env (defaults fit the compose stack): `API_URL` (`http://localhost:3000`), `MOCK_URL` (`http://localhost:4000`), `MOCK_API_KEY` (`dev-only-change-me`).

## 3. Read the PROOF lines

One per test, printed pass or fail, in whatever order the files ran:

```
PROOF <n> <PASS|FAIL> stock_total=<n> available=<n> reserved=<n> sold=<n> confirmed=<n>
```

Expected end state:

| Proof | What | stock_total | available | reserved | sold | confirmed |
|---|---|---|---|---|---|---|
| 1 | 500 players reserve-and-pay on 50 pooled units | 50 | 0 | 0 | 50 | 50 |
| 2a | 50 players race for serial #7 | 20 | 19 | 1 | 0 | 0 |
| 2b | one player, 20 parallel reserves, limit 2 | 20 | 18 | 2 | 0 | 0 |
| 3 | `succeeded` ×3 then `failed` | 5 | 3 | 0 | 2 | 1 |
| 4 | hold lapses on the controlled clock, late payment refunded | 3 | 0 | 3 | 0 | 0 |

(2b: the per-player in-flight cap (3) answers most of the 20 with 429 at once, so the database limit is raced by 3 concurrent requests; the proof requires at least one 409 from that limit. It may hold 1 instead of 2: available 19, reserved 1, still a PASS.)

## 4. Report

Print a table sorted by proof number, from the actual lines, never from the expectations above:

```
| Proof | Result | stock_total | available | reserved | sold | confirmed |
|---|---|---|---|---|---|---|
| 1 | PASS | 50 | 0 | 0 | 50 | 50 |
...
```

Then one line: `5/5 PASS` or `<k>/5 PASS — FAIL: <proofs>`.

## 5. On FAIL

- Quote the failing assertion or error from the log (`grep -A15 'FAIL' /tmp/dropvault-proof.log`).
- `docker compose logs backend --tail 100` and `docker compose logs payment-mock --tail 50`.
- Setup errors name their fix: `backend not reachable` (stack down), `test API not available` (backend not on `CLOCK_MODE=controllable`), `seeded load players` (run the seed), `mock deliver → 401` (`MOCK_API_KEY` differs from the stack's).
- A timeout waiting for orders to settle usually means webhooks do not reach the backend (`PUBLIC_API_URL` in compose must be `http://backend:3000`).
- A wrong stock number is an invariant bug: report it as such. Never loosen an assertion, rerun until green, or report a FAIL as passed.
