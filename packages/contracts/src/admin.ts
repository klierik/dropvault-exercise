import { z } from 'zod';
import { CATEGORIES, type DropState, STOCK_TYPES } from './enums.js';
import { instant } from './instant.js';

/** price_cents and the counts are Postgres int4. */
const INT4_MAX = 2_147_483_647;
const perPlayerLimit = z.int().min(1).max(10_000);
const reservationTtlSeconds = z.int().min(60).max(3600);

/** Body of POST /admin/offers. The offer and its units 1..stockTotal are created in one transaction. */
export const CreateOfferRequest = z
  .strictObject({
    gameId: z.uuid(),
    title: z.string().trim().min(1).max(120),
    description: z.string().max(2000).default(''),
    category: z.enum(CATEGORIES),
    priceCents: z.int().min(1).max(INT4_MAX),
    stockType: z.enum(STOCK_TYPES),
    stockTotal: z.int().min(1).max(10_000),
    opensAt: instant,
    endsAt: instant,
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
  /** Units a reserve could take now (lapsed holds count as available). */
  available: number;
  /** Reserved and not lapsed at serverNow. */
  reserved: number;
  sold: number;
  state: DropState;
  paused: boolean;
  serverNow: string;
}
