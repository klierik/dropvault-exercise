import { z } from 'zod';
import {
  CATEGORIES,
  type DropState,
  ORDER_STATUSES,
  type OrderStatus,
  type PaymentStatus,
  STOCK_TYPES,
  type WebhookOutcome,
} from './enums.js';
import { instant } from './instant.js';

/** price_cents and the counts are Postgres int4. */
const INT4_MAX = 2_147_483_647;
/** Postgres text cannot hold NUL; refusing it here keeps it a 400, not a 500 from the insert. */
const text = (max: number) => z.string().max(max).refine((s) => !s.includes('\0'), 'must not contain NUL');
/**
 * A drop window within years 2000..2999. Without a range, a year-0 or 9999 instant would be stored and then not
 * round-trip through a JS Date, breaking every list that includes the offer.
 */
const dropInstant = instant.refine((d) => d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2999, 'year out of range');
const perPlayerLimit = z.int().min(1).max(10_000);
/** Reservation window a drop may have; the server's default TTL is held to the same range. */
export const RESERVATION_TTL_MIN_SECONDS = 60;
export const RESERVATION_TTL_MAX_SECONDS = 3600;
const reservationTtlSeconds = z.int().min(RESERVATION_TTL_MIN_SECONDS).max(RESERVATION_TTL_MAX_SECONDS);

/** Body of POST /admin/offers. The offer and its units 1..stockTotal are created in one transaction. */
export const CreateOfferRequest = z
  .strictObject({
    gameId: z.uuid(),
    title: text(120).trim().min(1),
    description: text(2000).default(''),
    category: z.enum(CATEGORIES),
    priceCents: z.int().min(1).max(INT4_MAX),
    stockType: z.enum(STOCK_TYPES),
    stockTotal: z.int().min(1).max(10_000),
    opensAt: dropInstant,
    endsAt: dropInstant,
    perPlayerLimit,
    /** Omitted → the server's RESERVATION_TTL_SECONDS. */
    reservationTtlSeconds: reservationTtlSeconds.optional(),
  })
  .refine((r) => r.endsAt.getTime() > r.opensAt.getTime(), { path: ['endsAt'], message: 'must be after opensAt' });
export type CreateOfferRequest = z.output<typeof CreateOfferRequest>;

/** Body of PATCH /admin/offers/:id. Applies to reserves made after it; existing holds keep their expiry. */
export const UpdateOfferRequest = z
  .strictObject({
    perPlayerLimit: perPlayerLimit.optional(),
    reservationTtlSeconds: reservationTtlSeconds.optional(),
  })
  .refine((r) => r.perPlayerLimit !== undefined || r.reservationTtlSeconds !== undefined, 'give at least one field');
export type UpdateOfferRequest = z.output<typeof UpdateOfferRequest>;

/** Body of GET /admin/offers/:id/stock: counts by the same availability rule as reserve, from one snapshot. */
export interface StockView {
  offerId: string;
  stockTotal: number;
  /**
   * Free units plus lapsed holds: stock not yet spoken for. Counted whatever the state, so an ended or paused drop
   * can show available > 0; a reserve also needs the drop live and not paused.
   */
  available: number;
  /** Reserved and not lapsed at serverNow. */
  reserved: number;
  sold: number;
  state: DropState;
  paused: boolean;
  serverNow: string;
}

export const ADMIN_ORDERS_PAGE_SIZE = 50;

/** Query of GET /admin/orders. Query strings arrive as text: a typo is a 400, never a silent default. */
export const AdminOrderListQuery = z.strictObject({
  offerId: z.uuid().optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  page: z
    .string()
    .regex(/^\d+$/, 'whole number')
    .transform(Number)
    .pipe(z.int().min(1).max(1_000_000))
    .default(1),
});
export type AdminOrderListQuery = z.output<typeof AdminOrderListQuery>;

export interface AdminOrderView {
  id: string;
  buyerEmail: string;
  /** The buyer for a normal purchase; the recipient for a gift. */
  holderEmail: string;
  offerId: string;
  offerTitle: string;
  qty: number;
  /** Numbered offers: sold serials, else the requested ones. Pooled: null. */
  serials: number[] | null;
  status: OrderStatus;
  createdAt: string;
  /** Status of the order's latest payment; null before checkout created one. */
  paymentStatus: PaymentStatus | null;
}

export interface AdminOrderPage {
  items: AdminOrderView[];
  total: number;
  page: number;
  pageSize: number;
}

/** One received webhook. Rejected (unsigned) events carry no payment id, so they never show under an order. */
export interface WebhookEventView {
  receivedAt: string;
  type: string;
  /** Null for duplicate rows: only the first verified delivery claims the event id. */
  eventId: string | null;
  signatureValid: boolean;
  outcome: WebhookOutcome;
}

export interface AdminOrderPayment {
  providerPaymentId: string;
  status: PaymentStatus;
  amountCents: number;
  createdAt: string;
  settledAt: string | null;
}

export interface AdminOrderDetail extends AdminOrderView {
  receiptId: string | null;
  confirmedAt: string | null;
  /** Oldest first. */
  payments: AdminOrderPayment[];
  /** Every webhook for the order's payments, in the order received. */
  webhookEvents: WebhookEventView[];
}

/** What one sweeper run did (POST /__test/sweep). Bookkeeping only: availability never waits for it. */
export interface SweepResult {
  /** Lapsed 'held' reservations moved to 'expired'. */
  expiredReservations: number;
  /** Units of those reservations reset to 'free'. */
  releasedUnits: number;
  /** refund_pending payments refunded at the provider. */
  refunded: number;
}

// Test-only API (/__test/*): served only by a CLOCK_MODE=controllable backend, admin session required.

/** Body of POST /__test/clock/advance. Forward only, at most 30 days per call. */
export const AdvanceClockRequest = z.strictObject({ ms: z.int().min(0).max(30 * 24 * 3600 * 1000) });
export type AdvanceClockRequest = z.output<typeof AdvanceClockRequest>;

/** Body of POST /__test/sessions: sessions for the first `count` seeded load-NNN players. */
export const MintSessionsRequest = z.strictObject({ count: z.int().min(1).max(600) });
export type MintSessionsRequest = z.output<typeof MintSessionsRequest>;

export interface TestClockView {
  now: string;
  offsetMs: number;
}

export interface MintedSessions {
  /** `cookie` is the `dv_session=<jwt>` pair, ready for a Cookie header. Fewer than asked if fewer are seeded. */
  sessions: { email: string; cookie: string }[];
}
