import type { ErrorCode } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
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
   */
  async diagnose(
    db: Db,
    p: { offerId: string; holderId: string; qty: number; serials: number[] | null; now: Date },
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
           and (status = 'free' or (status = 'reserved' and reserved_until <= ${p.now}))) as available,
        (select count(*)::int from units where offer_id = o.id and serial = any(${intArray(p.serials)})
           and (status = 'free' or (status = 'reserved' and reserved_until <= ${p.now}))) as requested_available
      from offers o where o.id = ${p.offerId}`);
    const o = rows[0];
    if (!o) return 'NOT_FOUND';
    const now = p.now.getTime();
    if (now < new Date(o.opens_at).getTime()) return 'NOT_OPEN';
    if (now >= new Date(o.ends_at).getTime()) return 'ENDED';
    if (o.paused) return 'PAUSED';
    if (o.owned + p.qty > o.per_player_limit) return 'LIMIT_REACHED';
    if (p.serials !== null && o.requested_available < p.serials.length) return 'SERIAL_TAKEN';
    if (o.available === 0) return 'SOLD_OUT';
    return 'INSUFFICIENT_STOCK';
  }

  /** Stock by the same availability predicate as reserve, so it is right before the sweeper runs. */
  async stockCounts(db: Db, offerId: string, now: Date): Promise<StockCounts> {
    const { rows } = await db.execute<{ available: number; reserved: number; sold: number }>(sql`
      select
        count(*) filter (where status = 'free' or (status = 'reserved' and reserved_until <= ${now}))::int as available,
        count(*) filter (where status = 'reserved' and reserved_until > ${now})::int as reserved,
        count(*) filter (where status = 'sold')::int as sold
      from units where offer_id = ${offerId}`);
    return rows[0]!;
  }
}
