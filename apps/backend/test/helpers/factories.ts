import type { UserRole } from '@dropvault/contracts';
import { sql } from 'drizzle-orm';
import { hashPassword } from '../../src/auth/password.js';
import { SESSION_COOKIE, signSession } from '../../src/auth/token.js';
import type { Db } from '../../src/db/db.module.js';
import { games, offers, users } from '../../src/db/schema.js';
import type { TestApp } from './app.js';
import { DEMO_PASSWORD } from './login.js';

export interface OfferOverrides {
  stockType: 'pooled' | 'numbered';
  stockTotal: number;
  perPlayerLimit: number;
  opensAt: Date;
  endsAt: Date;
  pausedAt: Date | null;
  reservationTtlSeconds: number;
  title: string;
  priceCents: number;
}

let seq = 0;
const next = () => ++seq;

/** Inserts a game, an offer and its unit rows (serial 1..stockTotal) in one transaction. Live by default. */
export async function createOffer(db: Db, now: Date, o: Partial<OfferOverrides> = {}): Promise<{ id: string }> {
  const n = next();
  return db.transaction(async (tx) => {
    const [game] = await tx
      .insert(games)
      .values({ name: `Game ${n}`, slug: `game-${n}-${Math.random().toString(36).slice(2, 8)}` })
      .returning({ id: games.id });
    const [offer] = await tx
      .insert(offers)
      .values({
        gameId: game!.id,
        title: o.title ?? `Offer ${n}`,
        category: 'skin',
        priceCents: o.priceCents ?? 499,
        stockType: o.stockType ?? 'pooled',
        stockTotal: o.stockTotal ?? 5,
        opensAt: o.opensAt ?? new Date(now.getTime() - 3_600_000),
        endsAt: o.endsAt ?? new Date(now.getTime() + 3_600_000),
        perPlayerLimit: o.perPlayerLimit ?? 5,
        reservationTtlSeconds: o.reservationTtlSeconds ?? 420,
        pausedAt: o.pausedAt ?? null,
        createdAt: now,
      })
      .returning({ id: offers.id });
    await tx.execute(
      sql`insert into units (offer_id, serial) select ${offer!.id}::uuid, s from generate_series(1, ${o.stockTotal ?? 5}::int) s`,
    );
    return offer!;
  });
}

let passwordHash: Promise<string> | undefined;

/**
 * Inserts a user and signs a session for it with the test clock: no HTTP login, so hundreds of players stay cheap.
 * `cookie` is the `dv_session=…` pair for `.set('cookie', …)`.
 */
export async function createPlayer(
  t: TestApp,
  email = `p-${next()}@dropvault.test`,
  role: UserRole = 'player',
): Promise<{ id: string; email: string; cookie: string }> {
  passwordHash ??= hashPassword(DEMO_PASSWORD, 4);
  const [row] = await t.db
    .insert(users)
    .values({ email, role, displayName: email.split('@')[0]!, passwordHash: await passwordHash })
    .returning({ id: users.id });
  const token = await signSession({ id: row!.id, role, email }, t.clock.now());
  return { id: row!.id, email, cookie: `${SESSION_COOKIE}=${token}` };
}
