---
paths:
  - "apps/payment-mock/**"
---

# apps/payment-mock

Status: not created yet (plan Task 8). Replace this section with the real layout and commands when it lands.

Conventions: the `nestjs-backend-conventions` skill (its webhook and secrets rules apply here too).

## Stack (planned)

- Fastify, in-memory state; port 4000.
- Signs webhooks with HMAC-SHA256 using `@dropvault/contracts/server`: header `X-Signature: t=<unix>,v1=<hex HMAC(secret, t + "." + rawBody)>`. The secret is the backend's `WEBHOOK_SECRET`.
- Backend → mock calls are authenticated with `PAYMENT_MOCK_API_KEY`.
- Pay page with Succeed / Fail / Slow; stable `event_id` per (payment, type); retries until 2xx.
- Control API for demos and proof tests: deliver duplicates, delayed or out-of-order events; refunds keyed by `providerPaymentId` (a repeat is a no-op).
