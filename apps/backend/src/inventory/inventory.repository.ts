import type { ErrorCode } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { availableUnitPredicate } from './state.sql.js';
import type { Db, Tx } from '../db/db.module.js';
import { findAndReserveSql, type FindAndReserveParams, holderLockSql, intArray } from './reserve.sql.js';

export interface StockCounts {
  available: number;
  reserved: number;
  sold: number;
}

/** The only code that writes `units`. */
@Injectable()
export class InventoryRepository {
  /** Statement 1 of a reserve; must run in the same transaction, before reserveUnits. */
  async lockHolder(tx: Tx, holderId: string, offerId: string): Promise<void> {
    await tx.execute(holderLockSql(holderId, offerId));
  }

  /** Statement 2 of a reserve. Returns the reserved serials, ascending; fewer than qty means the caller rolls back. */
  async reserveUnits(tx: Tx, p: FindAndReserveParams): Promise<number[]> {
    const { rows } = await tx.execute<{ serial: number }>(findAndReserveSql(p));
    return rows.map((r) => r.serial).sort((a, b) => a - b);
  }

  /**
   * Why a reserve returned too few units. Read-only and run after the rollback: it picks the error code, it never
   * decides anything (a race may make it answer INSUFFICIENT_STOCK for a state that no longer holds).
   *
   * For a gift (`gift: true`) the only recipient-dependent answer, LIMIT_REACHED, is checked last, after every
   * drop and stock check, and `holderId: null` (unknown recipient) always ends there. So a buyer learns neither
   * whether an account exists nor how many units its owner holds: both get the drop's answer, or the same refusal.
   */
  async diagnose(
    db: Db,
    p: { offerId: string; holderId: string | null; qty: number; serials: number[] | null; now: Date; gift: boolean },
  ): Promise<ErrorCode> {
    const { rows } = await db.execute<{
      opens_at: Date;
      ends_at: Date;
      paused: boolean;
      per_player_limit: number;
      owned: number;
      available: number;
      requested_available: number;
    }>(sql`
      select o.opens_at, o.ends_at, o.paused_at is not null as paused, o.per_player_limit,
        (select count(*)::int from units where offer_id = o.id and holder_id = ${p.holderId}
           and (status = 'sold' or (status = 'reserved' and reserved_until > ${p.now}))) as owned,
        (select count(*)::int from units where offer_id = o.id
           and ${availableUnitPredicate(p.now)}) as available,
        (select count(*)::int from units where offer_id = o.id and serial = any(${intArray(p.serials)})
           and ${availableUnitPredicate(p.now)}) as requested_available
      from offers o where o.id = ${p.offerId}`);
    const o = rows[0];
    if (!o) return 'NOT_FOUND';
    const now = p.now.getTime();
    if (now < new Date(o.opens_at).getTime()) return 'NOT_OPEN';
    if (now >= new Date(o.ends_at).getTime()) return 'ENDED';
    if (o.paused) return 'PAUSED';
    const overLimit = p.holderId === null || o.owned + p.qty > o.per_player_limit;
    if (!p.gift && overLimit) return 'LIMIT_REACHED';
    if (p.serials !== null && o.requested_available < p.serials.length) return 'SERIAL_TAKEN';
    if (o.available === 0) return 'SOLD_OUT';
    if (p.gift) {
      if (o.available < p.qty) return 'INSUFFICIENT_STOCK';
      if (overLimit) return 'LIMIT_REACHED';
    }
    return 'INSUFFICIENT_STOCK';
  }

  /**
   * Sells every unit still tagged with this reservation (design spec §7.3). No expiry condition on purpose: a unit
   * still carrying our reservation id was not taken by anyone, so selling it is right even after it lapsed. A
   * competing reserver that locked the row first has re-tagged it, and Postgres' re-check after the lock excludes it.
   */
  async sellHeld(tx: Tx, p: { reservationId: string; orderId: string }): Promise<number[]> {
    const { rows } = await tx.execute<{ serial: number }>(sql`
      update units set status = 'sold', order_id = ${p.orderId}
      where reservation_id = ${p.reservationId} and status = 'reserved'
      returning serial`);
    return rows.map((r) => r.serial).sort((a, b) => a - b);
  }

  /**
   * Sweeper bookkeeping (design spec §6.3): units still reserved under these lapsed reservations go back to 'free'.
   * Availability never needed this (a lapsed hold already counts as available); it keeps the rows tidy. The caller
   * holds the reservations' row locks, so no webhook is selling these units meanwhile.
   */
  async releaseReservations(tx: Tx, reservationIds: string[]): Promise<number> {
    if (reservationIds.length === 0) return 0;
    const r = await tx.execute(sql`
      update units set status = 'free', holder_id = null, reservation_id = null, reserved_until = null
      where reservation_id = any(${`{${reservationIds.join(',')}}`}::uuid[]) and status = 'reserved'`);
    return r.rowCount ?? 0;
  }

  /** One free unit per serial 1..stockTotal, for a new offer (same transaction as the offer row). */
  async createUnits(tx: Tx, offerId: string, stockTotal: number): Promise<number> {
    const r = await tx.execute(
      sql`insert into units (offer_id, serial) select ${offerId}::uuid, s from generate_series(1, ${stockTotal}::int) s`,
    );
    return r.rowCount ?? 0;
  }

  /** Stock by the same availability predicate as reserve, so it is right before the sweeper runs. */
  async stockCounts(db: Db | Tx, offerId: string, now: Date): Promise<StockCounts> {
    const { rows } = await db.execute<{ available: number; reserved: number; sold: number }>(sql`
      select
        count(*) filter (where ${availableUnitPredicate(now)})::int as available,
        count(*) filter (where status = 'reserved' and reserved_until > ${now})::int as reserved,
        count(*) filter (where status = 'sold')::int as sold
      from units where offer_id = ${offerId}`);
    return rows[0]!;
  }
}
