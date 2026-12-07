// Each enum is a readonly tuple (for runtime checks and zod) plus a union type derived from it,
// so the list and the type cannot drift apart.

export const CATEGORIES = ['currency_pack', 'skin', 'bundle', 'battle_pass'] as const;
export type Category = (typeof CATEGORIES)[number];

export const STOCK_TYPES = ['pooled', 'numbered'] as const;
export type StockType = (typeof STOCK_TYPES)[number];

/** Derived from the clock and unit counts, never stored. `paused` is a flag, not a state. */
export const DROP_STATES = ['upcoming', 'live', 'sold_out', 'ended'] as const;
export type DropState = (typeof DROP_STATES)[number];

/** A serial-picker cell as seen by the requesting player. */
export const UNIT_CELL_STATES = ['free', 'reserved_by_others', 'reserved_by_me', 'sold'] as const;
export type UnitCellState = (typeof UNIT_CELL_STATES)[number];

export const ORDER_STATUSES = ['awaiting_payment', 'confirmed', 'failed', 'expired', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'refund_pending', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const WEBHOOK_TYPES = ['payment.succeeded', 'payment.failed'] as const;
export type WebhookType = (typeof WEBHOOK_TYPES)[number];

/** What processing a received webhook did; one per webhook_events row. */
export const WEBHOOK_OUTCOMES = [
  'applied',
  'duplicate',
  'ignored_terminal',
  'late_fulfilled',
  'late_refunded',
  'duplicate_payment_refunded',
  'rejected',
] as const;
export type WebhookOutcome = (typeof WEBHOOK_OUTCOMES)[number];

export const USER_ROLES = ['player', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];
