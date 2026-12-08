import { z } from 'zod';

/** Body of POST /reservations. Exactly one of `qty` (pooled, or numbered "any available") and `serials`. */
export const ReserveRequest = z
  .strictObject({
    offerId: z.uuid(),
    qty: z.int().min(1).max(50).optional(),
    serials: z
      .array(z.int().min(1))
      .min(1)
      .max(50)
      .refine((s) => new Set(s).size === s.length, 'serials must be unique')
      .optional(),
    giftEmail: z.email().optional(),
  })
  .refine((r) => (r.qty === undefined) !== (r.serials === undefined), 'give exactly one of qty and serials');
export type ReserveRequest = z.infer<typeof ReserveRequest>;

/** 201 body of POST /reservations. */
export interface ReserveResponse {
  reservationId: string;
  offerId: string;
  /** True when the units count against a gift recipient, not the buyer. */
  holderIsGift: boolean;
  /** Reserved serials; null for pooled offers (their serials are internal). */
  serials: number[] | null;
  qty: number;
  /** ISO timestamp; the hold cannot be extended. */
  expiresAt: string;
}

/** One row of GET /me/reservations: a hold the caller pays for, still held and unexpired. Newest first. */
export interface MyReservation {
  reservationId: string;
  offerId: string;
  offerTitle: string;
  qty: number;
  /** Numbered offers only. */
  serials: number[] | null;
  /** Unit price, as in ReservationView. */
  priceCents: number;
  expiresAt: string;
  holderIsGift: boolean;
  /** Gifts only. */
  giftRecipientEmail?: string;
  /** Set once checkout has started; the hold can still be paid from its page. */
  orderId: string | null;
}

export const RESERVATION_STATUSES = ['held', 'converted', 'expired'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

/** Body of GET /reservations/:id (buyer only). `status` is 'expired' once expiresAt has passed. */
export interface ReservationView extends ReserveResponse {
  status: ReservationStatus;
  offerTitle: string;
  priceCents: number;
  orderId: string | null;
}
