import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { games, offers, units, users } from '../../src/db/schema.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';

/** Drizzle wraps driver errors; the pg error (code, constraint) is the cause. */
async function pgError(p: Promise<unknown>): Promise<{ code?: string; constraint?: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { cause?: unknown };
    return (err.cause ?? e) as { code?: string; constraint?: string };
  }
  throw new Error('expected the statement to fail');
}

describe('schema constraints', () => {
  let t: TestApp;
  let gameId: string;
  const opensAt = new Date('2030-01-01T10:00:00Z');
  const endsAt = new Date('2030-01-02T10:00:00Z');
  const offer = (over: Partial<typeof offers.$inferInsert> = {}) => ({
    gameId,
    title: 'Gem pack',
    description: '',
    category: 'currency_pack' as const,
    priceCents: 499,
    stockType: 'pooled' as const,
    stockTotal: 10,
    opensAt,
    endsAt,
    perPlayerLimit: 2,
    reservationTtlSeconds: 420,
    createdAt: opensAt,
    ...over,
  });

  beforeAll(async () => {
    t = await bootTestApp();
    [{ id: gameId }] = await t.db.insert(games).values({ name: 'Game', slug: 'game' }).returning({ id: games.id }) as [{ id: string }];
  });
  afterAll(() => t?.close());

  it('a serial is unique per offer', async () => {
    const [{ id: offerId }] = (await t.db.insert(offers).values(offer()).returning({ id: offers.id })) as [{ id: string }];
    await t.db.insert(units).values({ offerId, serial: 1 });
    const e = await pgError(t.db.insert(units).values({ offerId, serial: 1 }));
    expect(e.code).toBe('23505');
    expect(e.constraint).toBe('units_offer_serial_uq');
  });

  it('ends_at must be after opens_at', async () => {
    const e = await pgError(t.db.insert(offers).values(offer({ endsAt: opensAt })));
    expect(e.code).toBe('23514');
    expect(e.constraint).toBe('offers_window_valid');
  });

  it('per_player_limit must be at least 1', async () => {
    const e = await pgError(t.db.insert(offers).values(offer({ perPlayerLimit: 0 })));
    expect(e.code).toBe('23514');
    expect(e.constraint).toBe('offers_per_player_limit_min');
  });

  it('stock_total must be at least 1', async () => {
    const e = await pgError(t.db.insert(offers).values(offer({ stockTotal: 0 })));
    expect(e.code).toBe('23514');
    expect(e.constraint).toBe('offers_stock_total_min');
  });

  it('reservation_ttl_seconds has no default: every insert must pass the configured value', async () => {
    const e = await pgError(
      t.db.execute(sql`
        insert into offers (game_id, title, category, price_cents, stock_type, stock_total, opens_at, ends_at, per_player_limit, created_at)
        values (${gameId}, 'x', 'skin', 100, 'numbered', 1, ${opensAt.toISOString()}, ${endsAt.toISOString()}, 1, ${opensAt.toISOString()})`),
    );
    expect(e.code).toBe('23502');
  });

  describe('unit status matches its columns', () => {
    let offerId: string;
    beforeAll(async () => {
      [{ id: offerId }] = (await t.db.insert(offers).values(offer()).returning({ id: offers.id })) as [{ id: string }];
    });

    it('reserved needs a holder, reservation and reserved_until', async () => {
      const e = await pgError(t.db.insert(units).values({ offerId, serial: 1, status: 'reserved' }));
      expect(e.code).toBe('23514');
      expect(e.constraint).toBe('units_status_consistent');
    });

    it('sold needs a holder and an order', async () => {
      const e = await pgError(t.db.insert(units).values({ offerId, serial: 2, status: 'sold' }));
      expect(e.constraint).toBe('units_status_consistent');
    });

    it('free carries no holder', async () => {
      const [{ id: holderId }] = (await t.db
        .insert(users)
        .values({ email: 'p@x.test', displayName: 'P', role: 'player', passwordHash: 'x' })
        .returning({ id: users.id })) as [{ id: string }];
      const e = await pgError(t.db.insert(units).values({ offerId, serial: 3, holderId }));
      expect(e.constraint).toBe('units_status_consistent');
    });
  });

  it('player order reads are indexed: orders by buyer and by holder, units by order', async () => {
    const { rows } = await t.db.execute<{ indexname: string }>(
      sql`select indexname from pg_indexes where indexname in ('orders_buyer_idx', 'orders_holder_idx', 'units_order_idx') order by 1`,
    );
    expect(rows.map((r) => r.indexname)).toEqual(['orders_buyer_idx', 'orders_holder_idx', 'units_order_idx']);
  });

  it('my reservations read is indexed: held reservations by buyer and expiry', async () => {
    const { rows } = await t.db.execute<{ indexdef: string }>(
      sql`select indexdef from pg_indexes where indexname = 'reservations_buyer_held_idx'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.indexdef).toMatch(/\(buyer_id, expires_at\) WHERE \(status = 'held'/);
  });

  it('a second bootTestApp starts from empty tables', async () => {
    const again = await bootTestApp();
    try {
      const { rows } = await again.db.execute<{ n: number }>(sql`select count(*)::int as n from offers`);
      expect(rows[0]?.n).toBe(0);
    } finally {
      await again.close();
    }
  });
});
