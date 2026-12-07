---
paths:
  - "apps/frontend/**"
---

# apps/frontend

Status: not created yet (plan Tasks 13–17). Replace this section with the real layout and commands when Task 13 lands.

How to write code here (src/ui layer, API client, server clock, URL filters, tests): the `react-frontend-conventions` skill. This file holds the facts.

## Stack (planned)

- Vite + React 19, React Router, TanStack Query.
- Mantine 8 (`@mantine/core`, `@mantine/dates`, `dayjs`) behind an own themed layer in `src/ui`; `qrcode` for receipts.
- Custom components: `SerialPicker` (keyboard grid), `DateTimeRangePicker` (dates and times in one popover).
- Vitest + Testing Library.
- Port 5173; Vite dev proxy `/api` → backend :3000.
