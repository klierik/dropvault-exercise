import { sql } from 'drizzle-orm';
import { hashPassword } from '../auth/password.js';
import { env } from '../config/env.js';
import type { Db } from '../db/db.module.js';
import { games, offers, users } from '../db/schema.js';
import { truncateAll } from '../db/truncate.js';
import { buildGames, buildOffers, buildUsers, DEMO_PASSWORD } from './data.js';

export interface SeedSummary {
  games: number;
  offers: number;
  units: number;
  users: number;
}

/**
 * Wipes every table and inserts the demo data (design spec §13), all in one transaction, so a reseed is
 * idempotent. Offer times are relative to `now`; the caller owns time.
 */
export async function runSeed(db: Db, now: Date): Promise<SeedSummary> {
  // Every seeded account shares the demo password: hash once, at the production cost. A cheaper hash would
  // answer a wrong password faster than the unknown-email dummy compare and reveal which emails exist.
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  return db.transaction(async (tx) => {
    await truncateAll(tx);

    const gameRows = await tx.insert(games).values(buildGames()).returning({ id: games.id, slug: games.slug });
    const gameId = new Map(gameRows.map((g) => [g.slug, g.id]));

    const userRows = await tx
      .insert(users)
      .values(buildUsers().map((u) => ({ ...u, passwordHash })))
      .returning({ id: users.id });

    const offerRows = await tx
      .insert(offers)
      .values(
        buildOffers(now).map(({ gameSlug, ...o }) => ({
          ...o,
          gameId: gameId.get(gameSlug)!,
          reservationTtlSeconds: env.RESERVATION_TTL_SECONDS,
          createdAt: now,
        })),
      )
      .returning({ id: offers.id });

    // One row per unit, serials 1..stock_total, all free (§5.2).
    const unitResult = await tx.execute(
      sql`insert into units (offer_id, serial) select o.id, s from offers o, generate_series(1, o.stock_total) s`,
    );

    return { games: gameRows.length, offers: offerRows.length, units: unitResult.rowCount ?? 0, users: userRows.length };
  });
}
