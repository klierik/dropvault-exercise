import type { ReservationStatus } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/db.module.js';
import { offers, users } from '../db/schema.js';
import { intArray } from '../inventory/reserve.sql.js';

export interface ReservationRow {
  id: string;
  offerId: string;
  holderId: string;
  buyerId: string;
  qty: number;
  serials: number[] | null;
  stockType: 'pooled' | 'numbered';
  status: ReservationStatus;
  expiresAt: Date;
  offerTitle: string;
  priceCents: number;
  orderId: string | null;
}

export interface MyReservationRow {
  id: string;
  offerId: string;
  offerTitle: string;
  qty: number;
  serials: number[] | null;
  priceCents: number;
  expiresAt: Date;
  holderId: string;
  holderEmail: string;
  orderId: string | null;
}

@Injectable()
export class ReservationsRepository {
  /** Input validation only (serial range, pooled vs numbered); decides nothing about stock. */
  async offerForValidation(db: Db, offerId: string): Promise<{ stockType: 'pooled' | 'numbered'; stockTotal: number } | null> {
    const [row] = await db
      .select({ stockType: offers.stockType, stockTotal: offers.stockTotal })
      .from(offers)
      .where(eq(offers.id, offerId));
    return row ?? null;
  }

  /** Emails are stored lower-case (seed, login). */
  async findUserByEmail(db: Db, email: string): Promise<{ id: string } | null> {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email.toLowerCase()));
    return row ?? null;
  }

  /**
   * Inserts the 'held' row before any unit is touched: units.reservation_id is an immediate FK to it. expires_at
   * comes from the offer's own TTL. Null when the offer does not exist. Rolled back with the rest on a short reserve.
   */
  async insertHeld(
    tx: Tx,
    p: { offerId: string; buyerId: string; holderId: string; qty: number; serials: number[] | null; now: Date },
  ): Promise<{ id: string; expiresAt: Date } | null> {
    const { rows } = await tx.execute<{ id: string; expires_at: Date }>(sql`
      insert into reservations (offer_id, buyer_id, holder_id, qty, requested_serials, status, expires_at, created_at)
      select id, ${p.buyerId}, ${p.holderId}, ${p.qty}::int, ${intArray(p.serials)}, 'held',
             ${p.now}::timestamptz + make_interval(secs => reservation_ttl_seconds), ${p.now}
      from offers where id = ${p.offerId}
      returning id, expires_at`);
    const row = rows[0];
    return row ? { id: row.id, expiresAt: new Date(row.expires_at) } : null;
  }

  /** Records the serials actually reserved (numbered "any available" requests choose them in the statement). */
  async setSerials(tx: Tx, id: string, serials: number[]): Promise<void> {
    await tx.execute(sql`update reservations set requested_serials = ${intArray(serials)} where id = ${id}`);
  }

  /** The reservation only if `buyerId` made it; never by id alone. */
  async findForBuyer(db: Db, id: string, buyerId: string): Promise<ReservationRow | null> {
    const { rows } = await db.execute<{
      id: string;
      offer_id: string;
      holder_id: string;
      buyer_id: string;
      qty: number;
      requested_serials: number[] | null;
      stock_type: 'pooled' | 'numbered';
      status: ReservationStatus;
      expires_at: Date;
      title: string;
      price_cents: number;
      order_id: string | null;
    }>(sql`
      select r.id, r.offer_id, r.holder_id, r.buyer_id, r.qty, r.requested_serials, o.stock_type, r.status,
             r.expires_at, o.title, o.price_cents, ord.id as order_id
      from reservations r
      join offers o on o.id = r.offer_id
      left join orders ord on ord.reservation_id = r.id
      where r.id = ${id} and r.buyer_id = ${buyerId}`);
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      offerId: r.offer_id,
      holderId: r.holder_id,
      buyerId: r.buyer_id,
      qty: r.qty,
      serials: r.requested_serials,
      stockType: r.stock_type,
      status: r.status,
      expiresAt: new Date(r.expires_at),
      offerTitle: r.title,
      priceCents: r.price_cents,
      orderId: r.order_id,
    };
  }

  /** My reservations: holds `buyerId` pays for, still held and unexpired at `now`. Newest first. */
  async listHeldForBuyer(db: Db, buyerId: string, now: Date): Promise<MyReservationRow[]> {
    const { rows } = await db.execute<{
      id: string;
      offer_id: string;
      title: string;
      qty: number;
      requested_serials: number[] | null;
      stock_type: 'pooled' | 'numbered';
      price_cents: number;
      expires_at: Date;
      holder_id: string;
      holder_email: string;
      order_id: string | null;
    }>(sql`
      select r.id, r.offer_id, o.title, r.qty, r.requested_serials, o.stock_type, o.price_cents, r.expires_at,
             r.holder_id, h.email as holder_email, ord.id as order_id
      from reservations r
      join offers o on o.id = r.offer_id
      join users h on h.id = r.holder_id
      left join orders ord on ord.reservation_id = r.id
      where r.buyer_id = ${buyerId} and r.status = 'held' and r.expires_at > ${now}
      order by r.created_at desc, r.id`);
    return rows.map((r) => ({
      id: r.id,
      offerId: r.offer_id,
      offerTitle: r.title,
      qty: r.qty,
      serials: r.stock_type === 'numbered' && r.requested_serials ? [...r.requested_serials].sort((a, b) => a - b) : null,
      priceCents: r.price_cents,
      expiresAt: new Date(r.expires_at),
      holderId: r.holder_id,
      holderEmail: r.holder_email,
      orderId: r.order_id,
    }));
  }
}
