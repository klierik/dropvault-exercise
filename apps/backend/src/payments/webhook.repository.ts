import type { OrderStatus, WebhookOutcome } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/db.module.js';

export interface EventRow {
  /** NULL for rejected and duplicate rows: only a verified, first-seen event claims its id (§7.2). */
  eventId: string | null;
  providerPaymentId: string | null;
  type: string;
  payload: unknown;
  signatureValid: boolean;
  outcome: WebhookOutcome;
  receivedAt: Date;
}

export interface LockedOrder {
  id: string;
  status: OrderStatus;
  reservationId: string;
  offerId: string;
  buyerId: string;
  holderId: string;
  qty: number;
  stockType: 'pooled' | 'numbered';
  endsAt: Date;
  paused: boolean;
  /** When the order's reservation lapses; after it, units go through the reserve guards again. */
  reservationExpiresAt: Date;
  /** Numbered: the serials this order is for (never substituted). Null for pooled. */
  serials: number[] | null;
}

/** Webhook bookkeeping and the payment/order state machine: every transition is one conditional UPDATE. */
@Injectable()
export class WebhookRepository {
  /** Inserts the event; null when `eventId` was already recorded (a duplicate). */
  async insertEvent(db: Db | Tx, e: EventRow): Promise<number | null> {
    const { rows } = await db.execute<{ id: number }>(sql`
      insert into webhook_events (event_id, provider_payment_id, type, payload, signature_valid, outcome, received_at)
      values (${e.eventId}, ${e.providerPaymentId}, ${e.type}, ${JSON.stringify(e.payload)}::jsonb, ${e.signatureValid},
              ${e.outcome}, ${e.receivedAt})
      on conflict (event_id) do nothing
      returning id`);
    return rows[0]?.id ?? null;
  }

  async setOutcome(tx: Tx, eventRowId: number, outcome: WebhookOutcome): Promise<void> {
    await tx.execute(sql`update webhook_events set outcome = ${outcome} where id = ${eventRowId}`);
  }

  /** Identity only (which payment, which order, how much); never the status a later write depends on. */
  async findPayment(tx: Tx, providerPaymentId: string): Promise<{ id: string; orderId: string; amountCents: number } | null> {
    const { rows } = await tx.execute<{ id: string; order_id: string; amount_cents: number }>(
      sql`select id, order_id, amount_cents from payments where provider_payment_id = ${providerPaymentId}`,
    );
    const r = rows[0];
    return r ? { id: r.id, orderId: r.order_id, amountCents: r.amount_cents } : null;
  }

  /** pending → failed. */
  async failPayment(tx: Tx, paymentId: string, now: Date): Promise<boolean> {
    const r = await tx.execute(
      sql`update payments set status = 'failed', settled_at = ${now} where id = ${paymentId} and status = 'pending'`,
    );
    return (r.rowCount ?? 0) > 0;
  }

  /** awaiting_payment → failed, only once the reservation has lapsed (before that the player may retry). */
  async failOrderIfLapsed(tx: Tx, orderId: string, now: Date): Promise<void> {
    await tx.execute(sql`
      update orders set status = 'failed'
      where id = ${orderId} and status = 'awaiting_payment'
        and exists (select 1 from reservations r where r.id = orders.reservation_id and r.expires_at <= ${now})`);
  }

  /** pending | failed → succeeded: money moved, so succeeded wins whatever the arrival order. */
  async succeedPayment(tx: Tx, paymentId: string, now: Date): Promise<boolean> {
    const r = await tx.execute(sql`
      update payments set status = 'succeeded', settled_at = ${now}
      where id = ${paymentId} and status in ('pending', 'failed')`);
    return (r.rowCount ?? 0) > 0;
  }

  /** succeeded → refund_pending; the provider is called after commit (RefundService). */
  async markRefundPending(tx: Tx, paymentId: string): Promise<void> {
    await tx.execute(sql`update payments set status = 'refund_pending' where id = ${paymentId} and status = 'succeeded'`);
  }

  /**
   * The order row-locked until commit: only one payment can confirm it. Its reservation is locked first, in the same
   * order as checkout (reservation, then order), so a checkout and a confirming webhook never deadlock.
   */
  async lockOrder(tx: Tx, orderId: string): Promise<LockedOrder> {
    await tx.execute(sql`
      select r.id from reservations r join orders ord on ord.reservation_id = r.id
      where ord.id = ${orderId} for update of r`);
    const { rows } = await tx.execute<{
      id: string;
      status: OrderStatus;
      reservation_id: string;
      offer_id: string;
      buyer_id: string;
      holder_id: string;
      qty: number;
      stock_type: 'pooled' | 'numbered';
      ends_at: Date;
      paused: boolean;
      expires_at: Date;
      requested_serials: number[] | null;
    }>(sql`
      select ord.id, ord.status, ord.reservation_id, ord.offer_id, ord.buyer_id, ord.holder_id, ord.qty,
             o.stock_type, o.ends_at, o.paused_at is not null as paused, r.expires_at, r.requested_serials
      from orders ord join offers o on o.id = ord.offer_id join reservations r on r.id = ord.reservation_id
      where ord.id = ${orderId}
      for update of ord`);
    const r = rows[0]!;
    return {
      id: r.id,
      status: r.status,
      reservationId: r.reservation_id,
      offerId: r.offer_id,
      buyerId: r.buyer_id,
      holderId: r.holder_id,
      qty: r.qty,
      stockType: r.stock_type,
      endsAt: new Date(r.ends_at),
      paused: r.paused,
      reservationExpiresAt: new Date(r.expires_at),
      serials: r.stock_type === 'numbered' ? r.requested_serials : null,
    };
  }

  /** Not yet confirmed → confirmed, with its receipt id; the reservation becomes 'converted'. */
  async confirmOrder(tx: Tx, o: { orderId: string; reservationId: string; receiptId: string; now: Date }): Promise<void> {
    await tx.execute(sql`
      update orders set status = 'confirmed', receipt_id = ${o.receiptId}, confirmed_at = ${o.now}
      where id = ${o.orderId} and status <> 'confirmed'`);
    await tx.execute(sql`update reservations set status = 'converted' where id = ${o.reservationId}`);
  }

  /** Serials still tagged with a reservation and not sold. Read only to label the outcome; it decides no write. */
  async heldSerials(tx: Tx, reservationId: string): Promise<number[]> {
    const { rows } = await tx.execute<{ serial: number }>(
      sql`select serial from units where reservation_id = ${reservationId} and status = 'reserved' order by serial`,
    );
    return rows.map((r) => r.serial);
  }

  /** Not confirmed → refunded (late payment that could not be fulfilled). */
  async refundOrder(tx: Tx, orderId: string): Promise<void> {
    await tx.execute(sql`update orders set status = 'refunded' where id = ${orderId} and status <> 'confirmed'`);
  }

  /**
   * The reservation a late pooled payment reserves its missing units under (units.reservation_id is an immediate FK).
   * Born 'converted': its units are sold in the same transaction, it is never held.
   */
  async insertLateReservation(
    tx: Tx,
    r: { offerId: string; buyerId: string; holderId: string; qty: number; now: Date },
  ): Promise<string> {
    const { rows } = await tx.execute<{ id: string }>(sql`
      insert into reservations (offer_id, buyer_id, holder_id, qty, status, expires_at, created_at)
      values (${r.offerId}, ${r.buyerId}, ${r.holderId}, ${r.qty}::int, 'converted', ${r.now}, ${r.now})
      returning id`);
    return rows[0]!.id;
  }

  async insertGiftClaim(tx: Tx, g: { orderId: string; recipientId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
    await tx.execute(sql`
      insert into gift_claims (order_id, recipient_id, token_hash, expires_at)
      values (${g.orderId}, ${g.recipientId}, ${g.tokenHash}, ${g.expiresAt})`);
  }
}
