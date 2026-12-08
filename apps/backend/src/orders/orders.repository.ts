import type { OrderPayment, OrderStatus, PaymentStatus } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db } from '../db/db.module.js';

/** An order with what any of its viewers may see; the service picks fields by role. */
export interface OrderRow {
  id: string;
  reservationId: string;
  reservationExpiresAt: Date;
  status: OrderStatus;
  offerId: string;
  offerTitle: string;
  qty: number;
  serials: number[] | null;
  buyerId: string;
  holderId: string;
  buyerDisplayName: string;
  holderEmail: string;
  receiptId: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
  claimedAt: Date | null;
  /** Gift claim link expiry; null when the order is not a confirmed gift. */
  claimExpiresAt: Date | null;
}

type RawOrder = {
  id: string;
  reservation_id: string;
  reservation_expires_at: Date;
  status: OrderStatus;
  offer_id: string;
  title: string;
  qty: number;
  serials: number[] | null;
  buyer_id: string;
  holder_id: string;
  buyer_name: string;
  holder_email: string;
  receipt_id: string | null;
  created_at: Date;
  confirmed_at: Date | null;
  used_at: Date | null;
  expires_at: Date | null;
};

/**
 * Columns and joins shared by every order read. Serials only for numbered offers: those sold to the order, else the
 * reservation's requested ones (sorted). Pooled → NULL: internal serials are never shown.
 */
const ORDER_SELECT = sql`
  select o.id, o.reservation_id, r.expires_at as reservation_expires_at, o.status, o.offer_id, off.title, o.qty, o.buyer_id, o.holder_id, b.display_name as buyer_name,
         h.email as holder_email, o.receipt_id, o.created_at, o.confirmed_at, g.used_at, g.expires_at,
         case when off.stock_type = 'numbered' then coalesce(
           (select array_agg(u.serial order by u.serial) from units u where u.order_id = o.id),
           (select array_agg(s order by s) from unnest(r.requested_serials) s)
         ) end as serials
  from orders o
  join offers off on off.id = o.offer_id
  join reservations r on r.id = o.reservation_id
  join users b on b.id = o.buyer_id
  join users h on h.id = o.holder_id
  left join gift_claims g on g.order_id = o.id`;

function toRow(r: RawOrder): OrderRow {
  return {
    id: r.id,
    reservationId: r.reservation_id,
    reservationExpiresAt: new Date(r.reservation_expires_at),
    status: r.status,
    offerId: r.offer_id,
    offerTitle: r.title,
    qty: r.qty,
    serials: r.serials,
    buyerId: r.buyer_id,
    holderId: r.holder_id,
    buyerDisplayName: r.buyer_name,
    holderEmail: r.holder_email,
    receiptId: r.receipt_id,
    createdAt: new Date(r.created_at),
    confirmedAt: r.confirmed_at ? new Date(r.confirmed_at) : null,
    claimedAt: r.used_at ? new Date(r.used_at) : null,
    claimExpiresAt: r.expires_at ? new Date(r.expires_at) : null,
  };
}

/** Player-facing reads. Every function filters on the viewer in SQL: there is no read by order id alone. */
@Injectable()
export class OrdersRepository {
  /** The buyer sees any status; a gift's recipient only once it is confirmed. */
  async findOrderForViewer(db: Db, orderId: string, viewerId: string): Promise<OrderRow | null> {
    const { rows } = await db.execute<RawOrder>(sql`${ORDER_SELECT}
      where o.id = ${orderId}
        and (o.buyer_id = ${viewerId} or (o.holder_id = ${viewerId} and o.status = 'confirmed'))`);
    return rows[0] ? toRow(rows[0]) : null;
  }

  /** Call only after the order's ownership is established. */
  async paymentsOf(db: Db, orderId: string): Promise<OrderPayment[]> {
    const { rows } = await db.execute<{ status: PaymentStatus; created_at: Date }>(
      sql`select status, created_at from payments where order_id = ${orderId} order by created_at, id`,
    );
    return rows.map((p) => ({ status: p.status, createdAt: new Date(p.created_at).toISOString() }));
  }

  /**
   * My purchases: orders I hold that are confirmed or refunded (a gift I received only when confirmed: a refunded one
   * never reached me), plus gifts I sent that are confirmed or refunded. Newest first.
   */
  async purchasesOf(db: Db, viewerId: string): Promise<OrderRow[]> {
    const { rows } = await db.execute<RawOrder>(sql`${ORDER_SELECT}
      where (o.holder_id = ${viewerId} and (o.status = 'confirmed' or (o.status = 'refunded' and o.buyer_id = ${viewerId})))
         or (o.buyer_id = ${viewerId} and o.holder_id <> ${viewerId} and o.status in ('confirmed', 'refunded'))
      order by coalesce(o.confirmed_at, o.created_at) desc, o.id`);
    return rows.map(toRow);
  }

  /** The gift behind a claim token, only for its recipient and only while its order is confirmed. Tokens are looked up by their SHA-256 alone. */
  async findGiftForRecipient(db: Db, tokenHash: string, recipientId: string): Promise<OrderRow | null> {
    const { rows } = await db.execute<RawOrder>(sql`${ORDER_SELECT}
      where g.token_hash = ${tokenHash} and g.recipient_id = ${recipientId} and o.status = 'confirmed'`);
    return rows[0] ? toRow(rows[0]) : null;
  }

  /** Single use (design spec §9): one conditional UPDATE; false when not this recipient's, not confirmed, already used or expired. */
  async claimGift(db: Db, tokenHash: string, recipientId: string, now: Date): Promise<boolean> {
    const { rows } = await db.execute<{ id: string }>(sql`
      update gift_claims set used_at = ${now}
      where token_hash = ${tokenHash} and recipient_id = ${recipientId} and used_at is null and expires_at > ${now}
        and exists (select 1 from orders o where o.id = gift_claims.order_id and o.status = 'confirmed')
      returning id`);
    return rows.length === 1;
  }
}
