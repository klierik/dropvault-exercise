import type { CreateOfferRequest } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Tx } from '../db/db.module.js';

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
}
