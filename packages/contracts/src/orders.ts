import type { OrderStatus, PaymentStatus } from './enums.js';

/** `POST /reservations/:id/checkout`: where to send the browser to pay. The redirect back changes nothing. */
export interface CheckoutResponse {
  orderId: string;
  payUrl: string;
}

/** One payment attempt of an order, oldest first. Shown to the buyer only. */
export interface OrderPayment {
  status: PaymentStatus;
  createdAt: string;
}

/**
 * `GET /orders/:id`: visible to the buyer (any status) and to a gift's recipient (confirmed only); anyone else gets 404.
 * Optional fields are present only for the role named on them.
 */
export interface OrderView {
  id: string;
  status: OrderStatus;
  offerId: string;
  offerTitle: string;
  qty: number;
  /** Numbered offers only; pooled units' internal serials are never shown. */
  serials: number[] | null;
  createdAt: string;
  confirmedAt: string | null;
  isGift: boolean;
  /** Buyer of a gift only. */
  giftRecipientEmail?: string;
  /** Recipient of a gift only. */
  giftFromDisplayName?: string;
  /** Holder only (the recipient for a gift), confirmed orders only. */
  receiptId?: string;
  /** Buyer only. */
  payments?: OrderPayment[];
  /** Buyer only: the reservation this order pays for (retry a failed payment from it). */
  reservationId?: string;
  /** Buyer only: when that reservation lapses (after it, a failed payment cannot be retried). */
  reservationExpiresAt?: string;
}

export type PurchaseGift =
  | { direction: 'sent'; recipientEmail: string }
  | { direction: 'received'; fromDisplayName: string; claimedAt: string | null };

/** One row of `GET /me/purchases`: confirmed or refunded orders held by the viewer, plus gifts the viewer sent. */
export interface PurchaseItem {
  orderId: string;
  offerId: string;
  offerTitle: string;
  qty: number;
  serials: number[] | null;
  status: OrderStatus;
  createdAt: string;
  confirmedAt: string | null;
  /** Holder only, confirmed only: never on a gift the viewer sent. */
  receiptId?: string;
  gift: PurchaseGift | null;
}

/** `GET /gifts/:token` and `POST /gifts/:token/claim`: the recipient's view of a gift. */
export interface GiftView {
  orderId: string;
  offerTitle: string;
  qty: number;
  serials: number[] | null;
  fromDisplayName: string;
  receiptId: string;
  claimedAt: string | null;
  expiresAt: string;
}
