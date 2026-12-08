---
paths:
  - "packages/contracts/**"
---

# packages/contracts (`@dropvault/contracts`)

zod schemas (zod is a runtime dependency here) and TS types shared by backend, frontend, payment-mock and tests. Conventions: the `nestjs-backend-conventions` skill.

## Layout

```
src/
  enums.ts      readonly tuples + union types (DropState, UnitCellState, OrderStatus, PaymentStatus, UserRole, …)
  auth.ts       LoginRequest (zod), SessionUser
  reservations.ts  ReserveRequest (zod: exactly one of qty/serials), ReserveResponse, ReservationView, MyReservation
  orders.ts     CheckoutResponse
  catalog.ts    OfferListQuery (zod over query strings: prices in major units ≤ 2 dp, ISO instants with offset, strict), Game, OfferSummary, OfferDetail, OfferPage, UnitCell
  admin.ts      CreateOfferRequest, UpdateOfferRequest (zod: strict, endsAt > opensAt, at least one field), StockView
  webhook.ts    WebhookPayload (zod, strict), webhookEventId(providerPaymentId, type) = "<id>:<type>"
  server/       node-only entry `@dropvault/contracts/server`: signWebhook, verifyWebhookSignature (HMAC-SHA256, timingSafeEqual, no max-age)
  instant.ts    shared ISO-instant-with-offset parser (internal, not re-exported)
  errors.ts     ErrorCode union, ApiError type
  index.ts      browser-safe entry: nothing that imports node:* goes here
```

Only `src/server/` may use Node APIs: the tsconfig carries node types for it, and `browser-safe.test.ts` fails if any module outside `src/server` (nested folders included) imports a Node builtin (with or without `node:`), imports from `server/`, or uses `Buffer`, `process`, `require`, `__dirname`. The frontend imports only the root entry.

## Resolution: source vs dist

- Tests and tooling read `src` through the `"source"` export condition: `resolve.conditions: ['source']` in each Vitest project config, `NODE_OPTIONS=--conditions=source` for drizzle-kit.
- Node at runtime reads `dist`: run `pnpm -r build` after changing contracts, before starting the backend from `dist`.
- ESM: relative imports end in `.js`, in tests too.

## Commands

```
pnpm vitest run packages/contracts/src/enums.test.ts   single test file
pnpm --filter @dropvault/contracts build               build dist
```
