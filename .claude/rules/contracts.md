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
  reservations.ts  ReserveRequest (zod: exactly one of qty/serials), ReserveResponse, ReservationView
  catalog.ts    OfferListQuery (zod over query strings: prices in major units ≤ 2 dp, ISO instants with offset, strict), Game, OfferSummary, OfferDetail, OfferPage, UnitCell
  admin.ts      CreateOfferRequest, UpdateOfferRequest (zod: strict, endsAt > opensAt, at least one field), StockView
  instant.ts    shared ISO-instant-with-offset parser (internal, not re-exported)
  errors.ts     ErrorCode union, ApiError type
  index.ts      browser-safe entry: nothing that imports node:* goes here
```

Planned (Task 8): `src/server/signature.ts` behind a separate `@dropvault/contracts/server` entry (node:crypto webhook signing), so the frontend bundle never pulls it in.

## Resolution: source vs dist

- Tests and tooling read `src` through the `"source"` export condition: `resolve.conditions: ['source']` in each Vitest project config, `NODE_OPTIONS=--conditions=source` for drizzle-kit.
- Node at runtime reads `dist`: run `pnpm -r build` after changing contracts, before starting the backend from `dist`.
- ESM: relative imports end in `.js`, in tests too.

## Commands

```
pnpm vitest run packages/contracts/src/enums.test.ts   single test file
pnpm --filter @dropvault/contracts build               build dist
```
