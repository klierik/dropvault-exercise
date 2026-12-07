import { z } from 'zod';
import { CATEGORIES, type DropState, STOCK_TYPES } from './enums.js';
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
