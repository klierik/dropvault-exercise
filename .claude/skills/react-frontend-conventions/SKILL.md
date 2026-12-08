---
name: react-frontend-conventions
description: Use when writing, structuring, testing or reviewing frontend code in DropVault apps/frontend (Vite, React 19, React Router, TanStack Query, Mantine 9); adding a page, route, feature, component, hook, filter, countdown, form or API call; deciding where a file goes; touching the theme, src/ui, SerialPicker or DateTimeRangePicker. Symptoms include "new page", "add a route", "import from @mantine/core", "fetch the API", "useQuery", "countdown", "timer", "Date.now", "filters survive reload", "query params", "admin page", "role check in UI", "Mantine default theme", "keyboard grid", "date range filter", "src/pages".
---

# React frontend conventions (DropVault)

## Overview

The brief grades the UI on three things the reviewers will check in the code: **an own themed component layer over the base library**, **two custom components** (SerialPicker, DateTimeRangePicker), and **a UI that never decides anything the server owns** (time, stock, roles, payment state). Everything below follows from those.

Layout is the target from the implementation plan. Once code exists, `ls apps/frontend/src` wins over this file; if they disagree, follow the code and fix this skill in the same commit.

## Where things go

```
apps/frontend/src/
  main.tsx, router.tsx        providers (UiProvider = MantineProvider with OUR theme, QueryClient), route table
  app/                        Layout (shell + nav by role), Placeholder, test-app.tsx (renderApp + stubApi for route tests)
  api/client.ts               api<T>(path, init): credentials include, throws ApiError {status, code, message},
                              feeds every X-Server-Now header to serverClock
  api/server-clock.ts         serverClock.now(), useServerNow(): server time = local time + measured offset
  ui/                         THE themed layer: theme.ts + one file per component, re-exported from ui/index.ts;
                              layout.ts re-exports Mantine layout/typography (Group, Stack, Text, Title, Card…)
  ui/SerialPicker/            custom: role="grid", roving tabindex, 4 cell states
  ui/DateTimeRangePicker/     custom: one trigger, one popover, dates + times, emits ISO UTC
  features/<area>/            auth, catalog, drop, checkout, purchases, gift, admin
    <Name>Page.tsx            route component: reads params, composes ui + hooks, no fetch inside
    use<Thing>.ts             TanStack Query hook: exports its query key + calls api()
    query-params.ts           filters ⇄ URLSearchParams (when the page has filters)
  pages/                      only NotFound and Forbidden
```

A new page goes in the feature it belongs to (`features/catalog/UpcomingPage.tsx`), never a new `src/pages/<X>.tsx`. Components and hooks: `PascalCase.tsx` for components, `useCamelCase.ts` for hooks, `kebab-case.ts` for other modules (matches the plan's file list).

## Example

A list page with a URL filter, a TanStack Query hook with an exported key, and server-clock countdowns: [REFERENCE.md](REFERENCE.md). Read it before writing your first page or hook.

## Non-negotiables

| Rule | Instead of |
|---|---|
| Import UI only from `src/ui` (`import { Button } from '../../ui'`). Need a Mantine component that `ui/` lacks → add a themed wrapper to `ui/` first. Only `src/ui/**` imports `@mantine/*` | `import { Button } from '@mantine/core'` in a feature; Mantine default theme or inline colours |
| Routing from `react-router` (v8; `react-router-dom` is gone) | `import … from 'react-router-dom'` |
| Server calls only through `api<T>()` inside a feature `use<Thing>.ts` hook; mutations via `useMutation` that invalidate the exported key | raw `fetch`/axios, fetch inside components, hard-coded `/api` base |
| Time on screen from `useServerNow()` / `<Countdown to=…>` | `Date.now()`, `new Date()` for countdowns, expiry or "is open" checks: they break when reviewers move the server clock |
| Request/response types from `@dropvault/contracts`; form validation with the same zod schema | redeclared interfaces, guessed field names |
| Filters, sort, page → URL search params via `query-params.ts`, sent to the API | `useState` filters, localStorage, client-side filtering of a fetched page |
| Errors: branch on `ApiError.code` (`SOLD_OUT`, `LIMIT_REACHED`, …) for copy; every list has loading (`Skeleton`), empty (`EmptyState`) and error (`ErrorState`) states | parsing `message`, a blank screen on error |
| Roles: `<RoleRoute role="admin">` hides admin UI; the API's 403 is the real control. Handle 401 → login, 403 → Forbidden page | treating the UI check as the security boundary |
| Server state stays in TanStack Query; after reserve/checkout/pay, refetch from the server | copying stock or order status into local state and editing it |
| Accessibility: interactive things are buttons/links with labels; SerialPicker cells carry state in `aria-label`, not only colour | `div onClick`, colour-only state |

## Tests

- Vitest + Testing Library, co-located `*.test.ts(x)`.
- Test what can break silently: `query-params.ts` round-trip, server-clock offset, SerialPicker keyboard and selection limits, DateTimeRangePicker ISO UTC output and `from > to`, any hook that maps `ApiError.code` to UI.
- A new `query-params.ts`, hook with error mapping, or custom-component behaviour ships with its test in the same change. A line budget or "the reviewer is watching" cuts UI polish, not the test.
- Commands: `pnpm --filter frontend test`, `pnpm --filter frontend build` (type-checks).

## Red flags: stop

- `@mantine/` in an import outside `src/ui/`.
- `fetch(` or `Date.now()` in a feature file.
- A new file under `src/pages/` other than NotFound/Forbidden.
- `useState` holding filters, or `.filter(` over a fetched list to apply a user filter.
- A type for API data declared in the frontend instead of imported from contracts.
