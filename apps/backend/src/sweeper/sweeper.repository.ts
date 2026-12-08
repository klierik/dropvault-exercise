import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Tx } from '../db/db.module.js';

const uuidArray = (ids: string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;

/** Reservation and order bookkeeping for the sweeper. Units are released by InventoryRepository (their only writer). */
@Injectable()
export class SweeperRepository {
  /**
   * Row-locks every lapsed 'held' reservation until commit. SKIP LOCKED: one a webhook or checkout holds right now is
   * left for the next run, so the sweeper never frees units a confirming webhook is about to sell, and never waits.
   * At most `limit` rows, so one transaction never locks every hold of a big drop at once.
   */
  async lockLapsed(tx: Tx, now: Date, limit: number): Promise<string[]> {
    const { rows } = await tx.execute<{ id: string }>(sql`
      select id from reservations where status = 'held' and expires_at <= ${now}
      order by id
      limit ${limit}
      for update skip locked`);
    return rows.map((r) => r.id);
  }

  /** held → expired, and their orders still awaiting payment → expired. Returns how many reservations moved. */
  async expire(tx: Tx, reservationIds: string[]): Promise<number> {
    if (reservationIds.length === 0) return 0;
    const r = await tx.execute(
      sql`update reservations set status = 'expired' where id = any(${uuidArray(reservationIds)}) and status = 'held'`,
    );
    await tx.execute(
      sql`update orders set status = 'expired' where reservation_id = any(${uuidArray(reservationIds)}) and status = 'awaiting_payment'`,
    );
    return r.rowCount ?? 0;
  }
}
