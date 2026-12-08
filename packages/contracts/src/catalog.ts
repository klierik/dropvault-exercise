import { z } from 'zod';
import { CATEGORIES, type Category, DROP_STATES, type DropState, type StockType, type UnitCellState } from './enums.js';
import { instant } from './instant.js';

/** Largest price in major units that fits price_cents (int4): 2^31 - 1 cents. */
export const MAX_PRICE = 21_474_836.47;

// Query strings arrive as strings; each field parses its own text, so a typo is a 400, never a silent default.
const price = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'price in major units, at most 2 decimals')
  .transform(Number)
  // price_cents is a Postgres int: anything above would be a 500, not a filter.
  .pipe(z.number().max(MAX_PRICE));
const int = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/, 'whole number')
    .transform(Number)
    .pipe(z.int().min(min).max(max));

/** Query of GET /offers. Prices in major units (9.99 = 999 cents); opensFrom/opensTo inclusive. */
export const OfferListQuery = z.strictObject({
  q: z
    .string()
    .max(100)
    .transform((s) => s.trim() || undefined)
    .optional(),
  gameIds: z
    .string()
    .transform((s) => s.split(','))
    .pipe(z.array(z.uuid()).min(1).max(20))
    .optional(),
  category: z.enum(CATEGORIES).optional(),
  priceMin: price.optional(),
  priceMax: price.optional(),
  state: z.enum(DROP_STATES).optional(),
  opensFrom: instant.optional(),
  opensTo: instant.optional(),
  page: int(1, 1_000_000).default(1),
  pageSize: int(1, 100).default(24),
  sort: z.enum(['opens_at', 'price', '-price']).default('opens_at'),
});
export type OfferListQuery = z.output<typeof OfferListQuery>;

export interface Game {
  id: string;
  name: string;
  slug: string;
}

export interface OfferSummary {
  id: string;
  title: string;
  gameId: string;
  gameName: string;
  category: Category;
  priceCents: number;
  stockType: StockType;
  stockTotal: number;
  /** Free units plus lapsed holds, whatever the state; a reserve also needs the drop live and not paused. */
  available: number;
  opensAt: string;
  endsAt: string;
  state: DropState;
  /** Kill switch on; a flag on the state, not a state. */
  paused: boolean;
  perPlayerLimit: number;
}

export interface OfferDetail extends OfferSummary {
  description: string;
  reservationTtlSeconds: number;
}

export interface OfferPage {
  items: OfferSummary[];
  total: number;
  page: number;
  pageSize: number;
}

/** `GET /offers/:id/my-limit`: the caller's own units on the offer. Display only: the reserve statement enforces the limit. */
export interface MyLimitView {
  limit: number;
  /** Sold to the caller, or held for the caller by a hold that has not lapsed (gifts count for the recipient). */
  used: number;
  /** max(0, limit - used): lowering the limit below `used` gives 0, never negative. */
  remaining: number;
}

/** A serial-picker cell; `reserved_by_me` only for the viewer who made the reservation (a gift's buyer, not its recipient). */
export interface UnitCell {
  serial: number;
  state: UnitCellState;
}
