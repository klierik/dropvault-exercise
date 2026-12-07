import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { games, offers, units } from '../../src/db/schema.js';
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
  afterAll(() => t.close());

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
