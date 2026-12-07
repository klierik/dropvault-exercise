import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { giftClaims, orders, payments, reservations, units, webhookEvents } from '../../src/db/schema.js';
import { runSeed, type SeedSummary } from '../../src/seed/seed.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { loginAs } from '../helpers/login.js';

// The test owns time: a fixed instant, never the wall clock.
const now = new Date('2026-12-07T12:00:00Z');
const MIN = 60_000;
const DAY = 86_400_000;

describe('seed', () => {
  let t: TestApp;
  let first: SeedSummary;
  let second: SeedSummary;
  let firstCatalog: unknown[];

  const rows = async <T>(q: ReturnType<typeof sql>): Promise<T[]> => (await t.db.execute(q)).rows as T[];
  const count = async (q: ReturnType<typeof sql>): Promise<number> =>
    Number((await rows<{ n: string }>(q))[0]!.n);
  const catalog = () =>
    rows(sql`select title, stock_total, price_cents from offers order by title, stock_total, price_cents`);

  beforeAll(async () => {
    t = await bootTestApp();
    first = await runSeed(t.db, now);
    firstCatalog = await catalog();

    // Demo state left behind by a previous session must not survive a reseed.
    const [offer] = await rows<{ id: string }>(sql`select id from offers limit 1`);
    const [player] = await rows<{ id: string }>(
      sql`select id from users where email = 'player1@dropvault.test'`,
    );
    // A full purchase trail: reservation → sold unit → order → payment → webhook → gift claim.
    const [reservation] = await t.db
      .insert(reservations)
      .values({
        offerId: offer!.id,
        buyerId: player!.id,
        holderId: player!.id,
        qty: 1,
        status: 'converted',
        expiresAt: new Date(now.getTime() + 7 * MIN),
        createdAt: now,
      })
      .returning({ id: reservations.id });
    const [order] = await t.db
      .insert(orders)
      .values({
        reservationId: reservation!.id,
        offerId: offer!.id,
        buyerId: player!.id,
        holderId: player!.id,
        qty: 1,
        status: 'confirmed',
        createdAt: now,
      })
      .returning({ id: orders.id });
    await t.db
      .update(units)
      .set({
        status: 'sold',
        holderId: player!.id,
        reservationId: reservation!.id,
        reservedUntil: now,
        orderId: order!.id,
      })
      .where(sql`${units.offerId} = ${offer!.id} and ${units.serial} = 1`);
    await t.db
      .insert(payments)
      .values({ orderId: order!.id, providerPaymentId: 'pay_1', amountCents: 100, status: 'succeeded', createdAt: now });
    await t.db.insert(webhookEvents).values({
      eventId: 'evt_1',
      providerPaymentId: 'pay_1',
      type: 'payment.succeeded',
      payload: {},
      signatureValid: true,
      outcome: 'applied',
      receivedAt: now,
    });
    await t.db
      .insert(giftClaims)
      .values({ orderId: order!.id, recipientId: player!.id, tokenHash: 'h', expiresAt: now });

    second = await runSeed(t.db, now);
  }, 60_000);
  afterAll(() => t?.close());

  it('runs twice with the same counts', async () => {
    expect(first).toEqual({ games: 3, offers: 150, users: 606, units: expect.any(Number) });
    expect(second).toEqual(first);
    expect(await count(sql`select count(*) n from games`)).toBe(3);
    expect(await count(sql`select count(*) n from offers`)).toBe(150);
    expect(await count(sql`select count(*) n from users`)).toBe(606);
    expect(await count(sql`select count(*) n from units`)).toBe(first.units);
  });

  it('reseed wipes demo state', async () => {
    for (const table of ['reservations', 'orders', 'payments', 'webhook_events', 'gift_claims']) {
      expect(await count(sql`select count(*) n from ${sql.identifier(table)}`), table).toBe(0);
    }
    expect(await count(sql`select count(*) n from units where status <> 'free'`)).toBe(0);
  });

  it('gives every offer a title unique within its game, without bare numeric suffixes', async () => {
    expect(await count(sql`select count(*) - count(distinct (game_id, title)) n from offers`)).toBe(0);
    expect(await count(sql`select count(*) n from offers where title ~ ' [0-9]+$'`)).toBe(0);
  });

  it('produces the same catalog on every run', async () => {
    expect(await catalog()).toEqual(firstCatalog);
  });

  it('places offers in time buckets relative to now', async () => {
    const soon = await rows<{ stock_type: string }>(
      sql`select stock_type from offers where opens_at > ${now} and opens_at <= ${new Date(now.getTime() + 15 * MIN)}`,
    );
    expect(soon.length).toBeGreaterThanOrEqual(2);
    expect(soon.map((r) => r.stock_type).sort()).toEqual(expect.arrayContaining(['numbered', 'pooled']));
    expect(await count(sql`select count(*) n from offers where ends_at <= ${now}`)).toBe(20);
    expect(await count(sql`select count(*) n from offers where opens_at <= ${now} and ends_at > ${now}`)).toBe(110);
    expect(
      await count(
        sql`select count(*) n from offers where opens_at between ${new Date(now.getTime() + DAY)} and ${new Date(now.getTime() + 7 * DAY)}`,
      ),
    ).toBe(18);
  });

  it('creates exactly stock_total free units per offer, serials 1..N', async () => {
    const mismatched = await rows(sql`
      select o.id from offers o left join units u on u.offer_id = o.id
      group by o.id, o.stock_total
      having count(u.id) <> o.stock_total or max(u.serial) <> o.stock_total or min(u.serial) <> 1`);
    expect(mismatched).toEqual([]);
    expect(await count(sql`select count(*) n from units where status <> 'free'`)).toBe(0);
  });

  it('keeps stock, limits and prices in their ranges', async () => {
    const numbered = await count(sql`select count(*) n from offers where stock_type = 'numbered'`);
    expect(numbered).toBeGreaterThanOrEqual(40);
    expect(numbered).toBeLessThanOrEqual(60);
    expect(
      await count(
        sql`select count(*) n from offers where stock_type = 'numbered' and stock_total not between 50 and 300`,
      ),
    ).toBe(0);
    expect(
      await count(sql`select count(*) n from offers where stock_type = 'pooled' and stock_total not between 20 and 5000`),
    ).toBe(0);
    expect(await count(sql`select count(*) n from offers where per_player_limit not between 1 and 5`)).toBe(0);
    expect(await count(sql`select count(*) n from offers where price_cents not between 99 and 9999`)).toBe(0);
    expect(await count(sql`select count(distinct category) n from offers`)).toBe(4);
  });

  it('seeds working logins that share one password hash', async () => {
    for (const [email, role] of [
      ['admin@dropvault.test', 'admin'],
      ['player5@dropvault.test', 'player'],
      ['load-600@dropvault.test', 'player'],
    ] as const) {
      const cookie = await loginAs(t.app, email);
      const me = await request(t.app.getHttpServer()).get('/me').set('cookie', cookie);
      expect(me.body.role).toBe(role);
    }
    expect(await count(sql`select count(*) n from users where email = 'load-001@dropvault.test'`)).toBe(1);
    expect(await count(sql`select count(distinct password_hash) n from users`)).toBe(1);
  });
});
