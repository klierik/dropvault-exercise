import type { CreateOfferRequest, UpdateOfferRequest } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/db.module.js';

/** Writes to `offers` from the back office. Units are created by InventoryRepository, never here. */
@Injectable()
export class AdminRepository {
  /** Inserts the offer only if its game exists, in the same statement; null = unknown game. */
  async insertOffer(
    tx: Tx,
    o: CreateOfferRequest & { reservationTtlSeconds: number },
    now: Date,
  ): Promise<{ id: string } | null> {
    const { rows } = await tx.execute<{ id: string }>(sql`
      insert into offers (game_id, title, description, category, price_cents, stock_type, stock_total, opens_at, ends_at,
                          per_player_limit, reservation_ttl_seconds, created_at)
      select g.id, ${o.title}, ${o.description}, ${o.category}, ${o.priceCents}, ${o.stockType}, ${o.stockTotal},
             ${o.opensAt}, ${o.endsAt}, ${o.perPlayerLimit}, ${o.reservationTtlSeconds}, ${now}
      from games g where g.id = ${o.gameId}
      returning id`);
    return rows[0] ?? null;
  }

  /**
   * Kill switch. Pause keeps the first paused_at (a repeat pause is a no-op); resume clears it. Reserve reads
   * paused_at in its own WHERE, so the change acts on the next reserve statement after this commits.
   * False = no such offer.
   */
  async setPaused(db: Db, id: string, pausedAt: Date | null): Promise<boolean> {
    const { rowCount } = await db.execute(sql`
      update offers set paused_at = ${pausedAt === null ? sql`null` : sql`coalesce(paused_at, ${pausedAt})`}
      where id = ${id}`);
    return rowCount === 1;
  }

  /** Limit and TTL; omitted fields stay. Reserve reads both per request, so existing holds are untouched. */
  async update(db: Db, id: string, p: UpdateOfferRequest): Promise<boolean> {
    const { rowCount } = await db.execute(sql`
      update offers set per_player_limit = coalesce(${p.perPlayerLimit ?? null}::int, per_player_limit),
                        reservation_ttl_seconds = coalesce(${p.reservationTtlSeconds ?? null}::int, reservation_ttl_seconds)
      where id = ${id}`);
    return rowCount === 1;
  }
}
