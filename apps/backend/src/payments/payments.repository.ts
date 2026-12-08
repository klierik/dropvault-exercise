import type { OrderStatus, PaymentStatus } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Tx } from '../db/db.module.js';

export interface LockedReservation {
  id: string;
  offerId: string;
  buyerId: string;
  holderId: string;
  qty: number;
  status: 'held' | 'converted' | 'expired';
  expiresAt: Date;
  priceCents: number;
  orderId: string | null;
  orderStatus: OrderStatus | null;
}

@Injectable()
export class PaymentsRepository {
  /**
   * The reservation, row-locked until commit, only if `buyerId` made it. The lock serializes checkouts of one
   * reservation, so parallel calls cannot both create a payment.
   */
  async lockReservationForBuyer(tx: Tx, id: string, buyerId: string): Promise<LockedReservation | null> {
    const { rows } = await tx.execute<{
      id: string;
      offer_id: string;
      buyer_id: string;
      holder_id: string;
      qty: number;
      status: LockedReservation['status'];
      expires_at: Date;
      price_cents: number;
      order_id: string | null;
      order_status: OrderStatus | null;
    }>(sql`
      select r.id, r.offer_id, r.buyer_id, r.holder_id, r.qty, r.status, r.expires_at, o.price_cents,
             ord.id as order_id, ord.status as order_status
      from reservations r
      join offers o on o.id = r.offer_id
      left join orders ord on ord.reservation_id = r.id
      where r.id = ${id} and r.buyer_id = ${buyerId}
      for update of r`);
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      offerId: r.offer_id,
      buyerId: r.buyer_id,
      holderId: r.holder_id,
      qty: r.qty,
      status: r.status,
      expiresAt: new Date(r.expires_at),
      priceCents: r.price_cents,
      orderId: r.order_id,
      orderStatus: r.order_status,
    };
  }

  /** The reservation's order, created 'awaiting_payment' on first call (orders.reservation_id is unique). */
  async upsertOrder(tx: Tx, r: LockedReservation, now: Date): Promise<string> {
    const { rows } = await tx.execute<{ id: string }>(sql`
      with ins as (
        insert into orders (reservation_id, offer_id, buyer_id, holder_id, qty, status, created_at)
        values (${r.id}, ${r.offerId}, ${r.buyerId}, ${r.holderId}, ${r.qty}::int, 'awaiting_payment', ${now})
        on conflict (reservation_id) do nothing
        returning id
      )
      select id from ins union all select id from orders where reservation_id = ${r.id}
      limit 1`);
    return rows[0]!.id;
  }

  async pendingPayment(tx: Tx, orderId: string): Promise<{ payUrl: string } | null> {
    const { rows } = await tx.execute<{ pay_url: string }>(
      sql`select pay_url from payments where order_id = ${orderId} and status = 'pending' and pay_url is not null
          order by created_at desc limit 1`,
    );
    return rows[0] ? { payUrl: rows[0].pay_url } : null;
  }

  async insertPayment(
    tx: Tx,
    p: { orderId: string; providerPaymentId: string; amountCents: number; payUrl: string; now: Date },
  ): Promise<void> {
    const status: PaymentStatus = 'pending';
    await tx.execute(sql`
      insert into payments (order_id, provider_payment_id, amount_cents, status, pay_url, created_at)
      values (${p.orderId}, ${p.providerPaymentId}, ${p.amountCents}::int, ${status}, ${p.payUrl}, ${p.now})`);
  }

  /**
   * The oldest `refund_pending` payment, row-locked until commit; SKIP LOCKED leaves one that another flush is
   * refunding, so two flushes never refund one payment twice.
   */
  async takeRefundPending(tx: Tx): Promise<{ id: string; providerPaymentId: string } | null> {
    const { rows } = await tx.execute<{ id: string; provider_payment_id: string }>(sql`
      select id, provider_payment_id from payments where status = 'refund_pending'
      order by created_at limit 1 for update skip locked`);
    return rows[0] ? { id: rows[0].id, providerPaymentId: rows[0].provider_payment_id } : null;
  }

  /** refund_pending → refunded. */
  async markRefunded(tx: Tx, paymentId: string): Promise<void> {
    await tx.execute(sql`update payments set status = 'refunded' where id = ${paymentId} and status = 'refund_pending'`);
  }
}
