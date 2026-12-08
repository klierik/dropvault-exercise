import {
  ADMIN_ORDERS_PAGE_SIZE,
  type AdminOrderDetail,
  type AdminOrderListQuery,
  type AdminOrderPage,
  type AdminOrderView,
  type OrderStatus,
  type PaymentStatus,
  type WebhookOutcome,
} from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';

type RawOrder = {
  id: string;
  buyer_email: string;
  holder_email: string;
  offer_id: string;
  title: string;
  qty: number;
  serials: number[] | null;
  status: OrderStatus;
  created_at: Date;
  payment_status: PaymentStatus | null;
  receipt_id: string | null;
  confirmed_at: Date | null;
};

/**
 * Columns shared by the list and the detail. Serials as on player views: numbered only (sold to the order, else the
 * reservation's requested ones); payment status from the latest payment.
 */
const ORDER_SELECT = sql`
  select o.id, b.email as buyer_email, h.email as holder_email, o.offer_id, off.title, o.qty, o.status, o.created_at,
         o.receipt_id, o.confirmed_at,
         case when off.stock_type = 'numbered' then coalesce(
           (select array_agg(u.serial order by u.serial) from units u where u.order_id = o.id),
           (select array_agg(s order by s) from unnest(r.requested_serials) s)
         ) end as serials,
         (select p.status from payments p where p.order_id = o.id order by p.created_at desc, p.id desc limit 1) as payment_status
  from orders o
  join offers off on off.id = o.offer_id
  join reservations r on r.id = o.reservation_id
  join users b on b.id = o.buyer_id
  join users h on h.id = o.holder_id`;

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

function toView(r: RawOrder): AdminOrderView {
  return {
    id: r.id,
    buyerEmail: r.buyer_email,
    holderEmail: r.holder_email,
    offerId: r.offer_id,
    offerTitle: r.title,
    qty: r.qty,
    serials: r.serials,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    paymentStatus: r.payment_status,
  };
}

/** Back-office reads of orders, payments and webhook history. Read-only; admin role is checked by the controller. */
@Injectable()
export class AdminOrdersRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(q: AdminOrderListQuery): Promise<AdminOrderPage> {
    const where: SQL[] = [];
    if (q.offerId) where.push(sql`o.offer_id = ${q.offerId}`);
    if (q.status) where.push(sql`o.status = ${q.status}`);
    const filter = where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``;
    const offset = (q.page - 1) * ADMIN_ORDERS_PAGE_SIZE;

    const [{ rows: items }, { rows: counts }] = await Promise.all([
      this.db.execute<RawOrder>(sql`
        ${ORDER_SELECT} ${filter}
        order by o.created_at desc, o.id desc
        limit ${ADMIN_ORDERS_PAGE_SIZE} offset ${offset}`),
      this.db.execute<{ n: string }>(sql`select count(*) as n from orders o ${filter}`),
    ]);
    return { items: items.map(toView), total: Number(counts[0]!.n), page: q.page, pageSize: ADMIN_ORDERS_PAGE_SIZE };
  }

  async detail(id: string): Promise<AdminOrderDetail | null> {
    const { rows } = await this.db.execute<RawOrder>(sql`${ORDER_SELECT} where o.id = ${id}`);
    const r = rows[0];
    if (!r) return null;

    const [{ rows: payments }, { rows: events }] = await Promise.all([
      this.db.execute<{ provider_payment_id: string; status: PaymentStatus; amount_cents: number; created_at: Date; settled_at: Date | null }>(sql`
        select provider_payment_id, status, amount_cents, created_at, settled_at
        from payments where order_id = ${id} order by created_at, id`),
      this.db.execute<{ received_at: Date; type: string; event_id: string | null; signature_valid: boolean; outcome: WebhookOutcome }>(sql`
        select e.received_at, e.type, e.event_id, e.signature_valid, e.outcome
        from webhook_events e
        where e.provider_payment_id in (select p.provider_payment_id from payments p where p.order_id = ${id})
        order by e.received_at, e.id`),
    ]);

    return {
      ...toView(r),
      receiptId: r.receipt_id,
      confirmedAt: iso(r.confirmed_at),
      payments: payments.map((p) => ({
        providerPaymentId: p.provider_payment_id,
        status: p.status,
        amountCents: p.amount_cents,
        createdAt: new Date(p.created_at).toISOString(),
        settledAt: iso(p.settled_at),
      })),
      webhookEvents: events.map((e) => ({
        receivedAt: new Date(e.received_at).toISOString(),
        type: e.type,
        eventId: e.event_id,
        signatureValid: e.signature_valid,
        outcome: e.outcome,
      })),
    };
  }
}
