---
paths:
  - "apps/payment-mock/**"
---

# apps/payment-mock

Stand-in payment provider: Fastify, in-memory state (a restart forgets payments), port 4000. Conventions: the `nestjs-backend-conventions` skill (its webhook and secrets rules apply here too).

## Layout

```
src/
  env.ts       zod-parsed env; the only reader of process.env
  store.ts     PaymentStore (Map); ids `pay_` + 16 random bytes base64url
  deliver.ts   Deliverer: builds WebhookPayload, serialises once, signs at each send, retries 1/2/4/8 s (5 tries)
  pages.ts     pay page HTML (plain, escaped; not part of the design system)
  server.ts    buildServer({ env, fetch?, sleep?, now?, logger? }) → { app, idle() }; all routes
  main.ts      loads env, listens on 0.0.0.0:PORT
test/mock.test.ts  app.inject + a local Fastify receiver; fake sleep/now, so no real waiting
```

## HTTP

Server-to-server routes need `X-Api-Key: PAYMENT_MOCK_API_KEY` (else 401 `UNAUTHENTICATED`); `/pay/*` is for the browser.

| Route | Result |
|---|---|
| `POST /payments {orderId, amountCents, returnUrl, webhookUrl}` (key) | 201 `{ providerPaymentId, payUrl }`; URLs must be http(s) |
| `GET /pay/:id` | HTML: Succeed / Fail / Slow |
| `POST /pay/:id/{succeed,fail,slow}` | 303 to `returnUrl`; any other action → 404. The first click decides and schedules one webhook (slow: after `SLOW_DELAY_MS`); later clicks only redirect |
| `POST /payments/:id/deliver {type, times? 1..10, delayMs? 0..600000}` (key) | 202; sends `times` deliveries of that event, whatever the recorded outcome (duplicates, late, `failed` after `succeeded`). Per payment, deliveries form one queue in request order (pay-page click included): a call starts after the previous one finished, its `delayMs` and retries included, so a delay also holds back later calls |
| `POST /refunds {providerPaymentId}` (key) | 200 `{ refunded: true, alreadyRefunded }`; a repeat is a no-op. Only a paid payment (a `payment.succeeded` was scheduled, by pay page or `/deliver`) → else 409 `NOT_PAID` |
| `GET /health` | 200 `{ ok: true }` (compose healthcheck) |

Errors: `{ error: { code, message } }`; unknown payment → 404 `NOT_FOUND`, bad body or malformed JSON → 400 `VALIDATION`, unsupported content type → 415 `UNSUPPORTED_MEDIA_TYPE`, body over 1 MiB → 413 `PAYLOAD_TOO_LARGE`. The provider-only codes (`NOT_PAID` and the two transport ones) are local to the mock, not in the backend's `ERROR_CODES`.

Webhooks: `eventId = "<providerPaymentId>:<type>"`, header `X-Signature: t=<unix>,v1=<hex HMAC-SHA256(WEBHOOK_SECRET, t + "." + body)>` from `@dropvault/contracts/server`. `occurredAt` and `t` use the real clock: the mock is the external provider, not inventory code.

## Env (`.env.example`)

`PORT` 4000, `PUBLIC_URL` (base of `payUrl`), `WEBHOOK_SECRET` (= backend's), `PAYMENT_MOCK_API_KEY` (= backend's), `SLOW_DELAY_MS` 30000. Secrets default to `dev-only-change-me`.

## Commands

```
pnpm --filter payment-mock dev          tsx watch on src (contracts read from source)
pnpm --filter payment-mock build        tsc → dist (build contracts first: pnpm -r build)
pnpm --filter payment-mock start        node dist/main.js
pnpm vitest run apps/payment-mock       tests
```

## Docker

`docker compose up -d payment-mock` builds `apps/payment-mock/Dockerfile` (context: repo root, `.dockerignore` at the root; two stages, the runtime image has production dependencies and `dist` only; the build needs network for corepack and pnpm). Compose passes `PUBLIC_URL` (`PAYMENT_MOCK_PUBLIC_URL`, default `http://localhost:${PAYMENT_MOCK_PORT:-4000}`), `WEBHOOK_SECRET`, `PAYMENT_MOCK_API_KEY`, `SLOW_DELAY_MS` with the dev defaults, and health-checks `GET /health`. In compose the backend hands it `webhookUrl` `http://backend:3000/webhooks/payment`. A backend run on the host (`pnpm --filter backend dev`) sends a `localhost` URL the container cannot reach: then run the mock on the host too (`pnpm --filter payment-mock dev`).
