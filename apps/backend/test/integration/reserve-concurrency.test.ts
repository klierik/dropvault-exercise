import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer, createPlayer } from '../helpers/factories.js';

// Real parallel HTTP against one app and real Postgres: the guards live in SQL, so only a race proves them.
describe('reserve under parallel requests', () => {
  let t: TestApp;
  const reserve = (cookie: string, body: object) =>
    request(t.app.getHttpServer()).post('/reservations').set('cookie', cookie).send(body);
  const count = async (q: ReturnType<typeof sql>) => Number((await t.db.execute<{ n: string }>(q)).rows[0]!.n);
  const players = (n: number) => Promise.all(Array.from({ length: n }, () => createPlayer(t)));

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  it('200 players on 50 pooled units: exactly 50 win', async () => {
    const { id } = await createOffer(t.db, t.clock.now(), { stockTotal: 50, perPlayerLimit: 1 });
    const ps = await players(200);

    const res = await Promise.all(ps.map((p) => reserve(p.cookie, { offerId: id, qty: 1 })));

    expect(res.filter((r) => r.status === 201)).toHaveLength(50);
    const losers = res.filter((r) => r.status !== 201);
    expect(losers).toHaveLength(150);
    for (const r of losers) {
      expect(r.status).toBe(409);
      expect(['SOLD_OUT', 'INSUFFICIENT_STOCK']).toContain(r.body.error.code);
    }
    expect(await count(sql`select count(*) as n from units where offer_id = ${id} and status = 'reserved'`)).toBe(50);
    expect(await count(sql`select count(distinct holder_id) as n from units where offer_id = ${id}`)).toBe(50);
    expect(await count(sql`select count(*) as n from reservations where offer_id = ${id}`)).toBe(50);
  });

  it('30 players on serial 7: exactly 1 wins', async () => {
    const { id } = await createOffer(t.db, t.clock.now(), { stockType: 'numbered', stockTotal: 10 });
    const ps = await players(30);

    const res = await Promise.all(ps.map((p) => reserve(p.cookie, { offerId: id, serials: [7] })));

    const winners = res.map((r, i) => ({ r, p: ps[i]! })).filter(({ r }) => r.status === 201);
    expect(winners).toHaveLength(1);
    const { rows } = await t.db.execute<{ holder_id: string }>(
      sql`select holder_id from units where offer_id = ${id} and serial = 7`,
    );
    expect(rows[0]!.holder_id).toBe(winners[0]!.p.id);
    expect(await count(sql`select count(*) as n from reservations where offer_id = ${id}`)).toBe(1);
  });

  it('one player firing 20 requests at limit 2 gets at most 2 units', async () => {
    const { id } = await createOffer(t.db, t.clock.now(), { stockTotal: 50, perPlayerLimit: 2 });
    const [p] = await players(1);

    const res = await Promise.all(Array.from({ length: 20 }, () => reserve(p!.cookie, { offerId: id, qty: 1 })));

    const wins = res.filter((r) => r.status === 201).length;
    expect(wins).toBeLessThanOrEqual(2);
    const held = await count(
      sql`select count(*) as n from units where offer_id = ${id} and holder_id = ${p!.id} and status = 'reserved'`,
    );
    expect(held).toBe(wins);
    expect(held).toBeLessThanOrEqual(2);
  });

  it('two buyers gifting one recipient at limit 1: exactly 1 gift', async () => {
    const { id } = await createOffer(t.db, t.clock.now(), { stockTotal: 10, perPlayerLimit: 1 });
    const [a, b, recipient] = await players(3);

    const res = await Promise.all(
      [a!, b!].map((buyer) => reserve(buyer.cookie, { offerId: id, qty: 1, giftEmail: recipient!.email })),
    );

    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    const loser = res.find((r) => r.status !== 201)!;
    expect(loser.status).toBe(409);
    expect(loser.body.error.code).toBe('GIFT_NOT_ALLOWED');
    expect(await count(sql`select count(*) as n from units where offer_id = ${id} and holder_id = ${recipient!.id}`)).toBe(1);
  });
});
