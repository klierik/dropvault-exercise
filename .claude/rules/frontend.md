---
paths:
  - "apps/frontend/**"
---

# apps/frontend

Status: Tasks 17 and 19 done — Vite app, themed UI layer over Mantine 9, API client with server clock, login, session, role routes, app shell, nginx image in compose, catalog page with URL filters and the DateTimeRangePicker, drop page with the SerialPicker, reservation and order-return pages, My purchases with the receipt modal, gift claim page, back office (drops, create drop, live stock and kill switch, orders, order detail with webhook history).

How to write code here (src/ui layer, API client, server clock, URL filters, tests): the `react-frontend-conventions` skill. This file holds the facts.

## Stack

- Vite 8 + React 19, React Router 8 (`react-router` package), TanStack Query 5.
- Mantine 9 (`@mantine/core`, `hooks`, `dates`, `notifications`; `dayjs`) behind the own themed layer in `src/ui`; `qrcode` for receipts. Mantine docs: the `mantine` MCP server (v9 differs from v8, e.g. `Text` has no `color`, use `c`).
- `@dropvault/contracts` resolved from its TypeScript sources (`source` condition in `vite.config.ts` and `tsconfig.json`); no contracts build needed.
- Vitest + Testing Library + jsdom (`src/test-setup.ts` stubs `matchMedia`/`ResizeObserver` for Mantine); tests run with `TZ=America/New_York` (`vite.config.ts`) so local-vs-UTC mistakes fail.
- ESLint: `@mantine/*` imports are an error outside `src/ui/**`.
- Mantine CSS: `UiProvider` imports only `@mantine/core/styles/<Component>.css` for the components in use (plus baseline, variables, global; dates and notifications whole). A new Mantine component in `src/ui` needs its CSS import, or it renders unstyled with no test failing. Check after a build: every `m_xxxxxxxx` class in `dist/assets/*.js` must appear in `dist/assets/*.css`.

## Layout

```
src/
  main.tsx                createQueryClient() + UiProvider + browser router
  router.tsx              route table (exported `routes`, also used by tests)
  api/client.ts           api<T>(path, init): base /api, cookie, ApiError {status, code, message} (non-JSON → INTERNAL), X-Server-Now → serverClock.syncNow
  api/server-clock.ts     createServerClock(localNow) → sync/syncNow/now/subscribe, serverClock, useServerNow(intervalMs = 1000); the only reader of local time
  ui/                     theme.ts (primary "vault" violet, "ember" accent, `cursorType: pointer`), UiProvider, layout.ts, wrappers, Countdown, StateBadge, OrderStatusBadge, OfferCard, QrCode, StatTile, ButtonLink (route link styled as a button), Textarea (fixed rows: Mantine autosize breaks in jsdom), format.ts (formatPrice, formatDateTime), toast, test-utils.tsx
  ui/DateTimeRangePicker/ custom: one trigger + popover (range calendar, from/to time), draft until Apply, emits ISO UTC (end = whole minute, e.g. 23:59:59.999; a start day with no end day = open end), shows the browser zone
  ui/DateTimeInput.tsx    one instant (Mantine DateTimePicker, to the minute): value/onChange ISO UTC, browser zone shown; labels "<label> hours/minutes", submit "Set <label>"
  ui/SerialPicker/        custom: role="grid" of rows/gridcells, roving tabindex (one cell tabIndex 0), Arrows / Home-End (row) / PageUp-Down (±5 rows) / Enter-Space, no wrap; only `free` cells selectable, `maxSelectable` caps new picks (polite status line "Limit reached…"); states by colour + pattern + mark + aria-label (serial-picker.css)
  app/                    Layout (AppShell + nav by role; failed logout → toast, stays logged in),
                          query-client.ts (any 401 from a query/mutation → every cached answer but the session dropped, session null → login; `shouldRetry`: 5xx/network once, 4xx never), test-app.tsx (renderApp(path, queries = { retry: false }), stubApi(replies))
  features/catalog/       CatalogPage (`/`), Filters, useOffers / useGames, query-params.ts (filters ⇄ URL, same keys as GET /offers; invalid keys dropped); picks push history (Back undoes), typing replaces
  features/drop/          DropPage (`/drops/:id`, public; reserve needs a session: qty capped at min(available, my-limit remaining), a gift by the drop's limit (the server checks the recipient); opening countdown end refetches; a failed background refresh keeps data and input, numbered SerialPicker + "Any available", optional gift email), useDrop (offer/units/my-limit keys, all three refreshed every 5 s while live; malformed id → "Drop not found"; useReserve invalidates on stale-stock codes)
  features/checkout/      ReservationPage (`/reservations/:id`: Countdown to expiresAt on the server clock, Pay → POST checkout → browser.assign(payUrl); lapsed / RESERVATION_EXPIRED → disabled; converted / ALREADY_PAID → link to the order; any orderId → "View order status"; re-read every 15 s while held so a moved server clock shows), OrderReturnPage (`/orders/:id/return`: polls GET /orders/:id every 1.5 s while awaiting_payment (10 s once the latest payment failed), read-only; awaiting_payment + latest payment failed and none pending (order-verdict.ts) → "Payment failed" + "Try again" → `/reservations/:reservationId`, or once `reservationExpiresAt` passed on the server clock → "Reservation expired before payment" and polling stops; a verdict invalidates myReservationsKey), useCheckout
  features/reservations/  MyReservationsPage (`/reservations`: cards of GET /me/reservations, row → `/reservations/:id`), useMyReservations (`myReservationsKey`), useOngoingReservations (`{ query, ongoing }`: rows past expiresAt on the server clock dropped by one timer at the earliest expiry plus server-clock re-syncs, no per-second tick; feeds the nav link, shown only when > 0)
  features/purchases/     PurchasesPage (`/purchases`: DataTable of GET /me/purchases; "Gift to <email>" for sent gifts, "Gift from <name>" + claimed state for received; Receipt button only when the row has `receiptId`; a failed background refresh keeps the list), ReceiptModal (QrCode of `receiptId`, id as text; keeps the last receipt during the close transition), usePurchases (`purchasesKey`), unitsLabel
  features/gift/          GiftClaimPage (`/gift/:token`, protected so logged-out → /login?next=…: unclaimed → Claim; claimed → QR ("Gift claimed" / "Already claimed on …"); 410 → expired, units still in My purchases; 404 (load or claim) → "Gift not found" + "Log in as another account" (logout → /login?next=this link), no retry; another failed refresh keeps the gift on screen; claim 409 → re-read), useGift / useClaimGift (`giftKey`; success invalidates purchasesKey)
  features/admin/         all under RoleRoute admin; `/admin` → `/admin/drops`. DropsListPage (all drops from GET /admin/offers, paged 25 in the client, `?page=`; per-row PauseToggle), CreateDropPage (`/admin/drops/new`, checked with CreateOfferRequest before sending, price in dollars → cents, opens/ends via DateTimeInput), DropStockPage (`/admin/drops/:id`: StatTiles from GET /admin/offers/:id/stock, polled every 2 s while live and every 10 s while upcoming (turns live on its own); a failed re-read keeps the numbers with a "Last update failed" line; unknown or malformed id → "Drop not found"; offer detail (limit/TTL/paused) from public GET /offers/:id), PauseToggle (shows the server's `paused`; a sync guard ignores clicks until the answer is on screen, so a double click sends one request), OfferSettingsForm (limit/TTL, only changed fields, UpdateOfferRequest; follows new server values unless mid-edit, then keeps the edits and notes the server's values), OrdersPage (`/admin/orders`: drop/status/page in the URL via order-params.ts, invalid keys dropped; a URL drop the list lacks still shows as "Drop <id8>"; a page past the end offers "Go to page 1"; server paging), OrderDetailPage (`/admin/orders/:id`: payments and webhook history tables; 404 → "Order not found", no retry), useAdmin (keys `['admin', …]`; pause/resume/update cancel an in-flight offer poll, put the returned OfferDetail in `offerKey` and in the list row, then re-read list + stock; create invalidates the list; errors → toast), form-errors.ts (zod issues → field messages)
  features/auth/          LoginPage, useSession / useLogin / useLogout (sessionKey), ProtectedRoute, RoleRoute, safe-next.ts
  pages/                  NotFound, Forbidden
```

## Commands (from the repo root)

```
pnpm --filter frontend dev      Vite on :5173; /api → VITE_API_PROXY (default http://localhost:3000), prefix stripped
pnpm --filter frontend test     component and unit tests (no backend needed)
pnpm --filter frontend build    tsc --noEmit + vite build → dist/ (vendor chunks: react, mantine, vendor)
```

## Docker

`apps/frontend/Dockerfile` (context: repo root): build stage runs `pnpm --filter frontend build`; runtime `nginx:1.29-alpine` with `nginx.conf`: `/api` and `/api/…` → `http://backend:3000` (prefix stripped, query kept; resolved through Docker DNS every 10 s, so a recreated backend needs no nginx restart), SPA fallback to `index.html` (`no-cache`), `/assets/` cached a year, gzip for CSS/JS/JSON (assets and `/api`), `/favicon.ico` → 204 until there is one. Compose service `frontend`: host port `${FRONTEND_PORT:-5173}` (the backend's `FRONTEND_URL` follows it), starts after the backend is healthy, healthcheck `GET /`.
