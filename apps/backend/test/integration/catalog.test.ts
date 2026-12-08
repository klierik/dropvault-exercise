import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createGame, createOffer, createPlayer, type OfferOverrides } from '../helpers/factories.js';
import { confirmedPurchase } from '../helpers/webhook.js';

const HOUR = 3_600_000;
const TTL_MS = 420_000;

/** The same instant written as local time at +02:00, as a browser east of UTC might send it. */
const plus2 = (d: Date) => new Date(d.getTime() + 2 * HOUR).toISOString().replace('Z', '+02:00');

describe('catalog', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const now = () => t.clock.now();
  const offer = (o: Partial<OfferOverrides> = {}) => createOffer(t.db, now(), o);
  const list = (query: Record<string, string>, cookie?: string) => {
    const r = http().get('/offers').query(query);
    return cookie ? r.set('cookie', cookie) : r;
  };
  const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);
  const reserve = (cookie: string, body: object) => http().post('/reservations').set('cookie', cookie).send(body);
  const detail = (id: string) => http().get(`/offers/${id}`);

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  describe('GET /games', () => {
    it('lists games sorted by name without a login', async () => {
      await createGame(t.db, 'Zeta Quest');
      await createGame(t.db, 'Alpha Wars');
      const res = await http().get('/games');
      expect(res.status).toBe(200);
      const names = res.body.map((g: { name: string }) => g.name);
      expect(names).toEqual([...names].sort());
      expect(res.body[0]).toEqual({ id: expect.any(String), name: expect.any(String), slug: expect.any(String) });
    });
  });

  describe('GET /offers', () => {
    it('combines game, category, price and state filters', async () => {
      const a = await createGame(t.db);
      const b = await createGame(t.db);
      const hit = await offer({ gameId: a.id, category: 'skin', priceCents: 1500 });
      await offer({
        gameId: a.id,
        category: 'skin',
        priceCents: 1500,
        opensAt: new Date(now().getTime() - 2 * HOUR),
        endsAt: new Date(now().getTime() - HOUR),
      });
      await offer({ gameId: b.id, category: 'skin', priceCents: 1500 });
      await offer({ gameId: a.id, category: 'bundle', priceCents: 1500 });
      await offer({ gameId: a.id, category: 'skin', priceCents: 2500 });

      const res = await list({ gameIds: a.id, category: 'skin', priceMin: '10', priceMax: '20', state: 'live' });
      expect(res.status).toBe(200);
      expect(ids(res)).toEqual([hit.id]);
      expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 24 });
      expect(res.body.items[0]).toMatchObject({
        id: hit.id,
        gameId: a.id,
        gameName: expect.any(String),
        category: 'skin',
        priceCents: 1500,
        stockType: 'pooled',
        stockTotal: 5,
        available: 5,
        state: 'live',
        paused: false,
        perPlayerLimit: 5,
        opensAt: expect.stringMatching(/Z$/),
        endsAt: expect.stringMatching(/Z$/),
      });
    });

    it('matches q case-insensitively in the title', async () => {
      const g = await createGame(t.db);
      const dragon = await offer({ gameId: g.id, title: 'Red DRAGON Pack' });
      await offer({ gameId: g.id, title: 'Phoenix Pack' });
      expect(ids(await list({ gameIds: g.id, q: 'dragon' }))).toEqual([dragon.id]);
    });

    it('treats %, _ and \\ in q as literal characters', async () => {
      const g = await createGame(t.db);
      const bonus = await offer({ gameId: g.id, title: '100% Bonus' });
      await offer({ gameId: g.id, title: '1000 Gems' });
      const odd = await offer({ gameId: g.id, title: '10_0 Odd' });
      expect(ids(await list({ gameIds: g.id, q: '100%' }))).toEqual([bonus.id]);
      expect(ids(await list({ gameIds: g.id, q: '0_0' }))).toEqual([odd.id]);
      const slash = await offer({ gameId: g.id, title: 'a\\b Pack' });
      await offer({ gameId: g.id, title: 'ab Pack' });
      expect(ids(await list({ gameIds: g.id, q: 'a\\b' }))).toEqual([slash.id]);
    });

    it('reads priceMin in major units: 9.99 matches 999 cents, not 998', async () => {
      const g = await createGame(t.db);
      const at = await offer({ gameId: g.id, priceCents: 999 });
      await offer({ gameId: g.id, priceCents: 998 });
      expect(ids(await list({ gameIds: g.id, priceMin: '9.99' }))).toEqual([at.id]);
    });

    it('includes drops opening exactly at opensFrom and exactly at opensTo, whatever the offset', async () => {
      const g = await createGame(t.db);
      const from = new Date(Math.floor(now().getTime() / 1000) * 1000 + 24 * HOUR);
      const to = new Date(from.getTime() + HOUR);
      const first = await offer({ gameId: g.id, opensAt: from, endsAt: new Date(from.getTime() + 48 * HOUR) });
      const second = await offer({ gameId: g.id, opensAt: to, endsAt: new Date(to.getTime() + 48 * HOUR) });

      const both = await list({ gameIds: g.id, opensFrom: plus2(from), opensTo: plus2(to) });
      expect(both.status).toBe(200);
      expect(ids(both).sort()).toEqual([first.id, second.id].sort());
      const later = await list({ gameIds: g.id, opensFrom: plus2(new Date(from.getTime() + 1)) });
      expect(ids(later)).toEqual([second.id]);
    });

    it('pages stably with equal sort keys and reports total past the end', async () => {
      const g = await createGame(t.db);
      const opensAt = new Date(now().getTime() - HOUR);
      for (let i = 0; i < 3; i++) await offer({ gameId: g.id, priceCents: 700, opensAt });
      for (const sort of ['opens_at', 'price', '-price']) {
        const p1 = await list({ gameIds: g.id, pageSize: '2', page: '1', sort });
        const p2 = await list({ gameIds: g.id, pageSize: '2', page: '2', sort });
        expect(ids(p1)).toHaveLength(2);
        expect(ids(p2)).toHaveLength(1);
        expect(ids(p1)).not.toContain(ids(p2)[0]);
        expect(p1.body.total).toBe(3);
        expect(p2.body.total).toBe(3);
      }
      const past = await list({ gameIds: g.id, page: '9' });
      expect(past.status).toBe(200);
      expect(past.body).toMatchObject({ items: [], total: 3, page: 9 });
    });

    it('sorts by price both ways', async () => {
      const g = await createGame(t.db);
      const cheap = await offer({ gameId: g.id, priceCents: 100 });
      const dear = await offer({ gameId: g.id, priceCents: 900 });
      expect(ids(await list({ gameIds: g.id, sort: 'price' }))).toEqual([cheap.id, dear.id]);
      expect(ids(await list({ gameIds: g.id, sort: '-price' }))).toEqual([dear.id, cheap.id]);
    });

    it('rejects a malformed or unknown query parameter with 400 VALIDATION', async () => {
      const bad: Record<string, string>[] = [{ priceMin: '99999999999' }, { priceMin: '9.999' }, { foo: '1' }, { opensFrom: '2026-12-07' }, { pageSize: '101' }];
      for (const q of bad) {
        const res = await list(q);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION');
      }
    });

    it('takes extreme years in the opens range as plain bounds, never a 500', async () => {
      const queries: Record<string, string>[] = [
        { opensFrom: '0000-01-01T00:00:00Z' },
        { opensTo: '9999-12-31T23:59:59.999Z' },
        { opensFrom: '0001-01-01T00:00:00Z', opensTo: '9999-12-31T23:59:59Z' },
      ];
      for (const q of queries) {
        const res = await list(q);
        expect(res.status, JSON.stringify(q)).toBe(200);
      }
    });
  });

  describe('derived state', () => {
    it('is upcoming before opens_at', async () => {
      const opensAt = new Date(now().getTime() + HOUR);
      const { id } = await offer({ opensAt, endsAt: new Date(opensAt.getTime() + HOUR) });
      expect((await detail(id)).body.state).toBe('upcoming');
    });

    it('is sold_out when every unit is held, and live again once the holds lapse', async () => {
      const { id } = await offer({ stockTotal: 3 });
      const p = await createPlayer(t);
      expect((await reserve(p.cookie, { offerId: id, qty: 3 })).status).toBe(201);
      expect((await detail(id)).body).toMatchObject({ state: 'sold_out', available: 0 });

      t.clock.advance(TTL_MS);
      expect((await detail(id)).body).toMatchObject({ state: 'live', available: 3 });
    });

    it('is ended rather than sold_out once ends_at has passed', async () => {
      const { id } = await offer({ stockTotal: 2 });
      const p = await createPlayer(t);
      expect((await reserve(p.cookie, { offerId: id, qty: 2 })).status).toBe(201);
      await t.db.execute(sql`update offers set ends_at = ${now()} where id = ${id}`);
      expect((await detail(id)).body).toMatchObject({ state: 'ended', available: 0 });
    });

    it('shows a paused live drop as live with paused true', async () => {
      const { id } = await offer({ pausedAt: now() });
      expect((await detail(id)).body).toMatchObject({ state: 'live', paused: true });
    });
  });

  describe('GET /offers/:id', () => {
    it('adds description and reservation TTL', async () => {
      const { id } = await offer({ description: 'Shiny.', reservationTtlSeconds: 420 });
      const res = await detail(id);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id, description: 'Shiny.', reservationTtlSeconds: 420, state: 'live' });
    });

    it('answers 404 NOT_FOUND for an unknown id and 400 VALIDATION for a malformed one', async () => {
      const missing = await detail(randomUUID());
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
      const bad = await detail('abc');
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe('VALIDATION');
    });
  });

  describe('GET /offers/:id/units', () => {
    const units = (id: string, cookie?: string) => {
      const r = http().get(`/offers/${id}/units`);
      return cookie ? r.set('cookie', cookie) : r;
    };
    const states = (res: { body: { serial: number; state: string }[] }) => res.body.map((c) => c.state);

    it('shows the viewer their own holds and everyone else as reserved_by_others', async () => {
      const { id } = await offer({ stockType: 'numbered', stockTotal: 5 });
      const a = await createPlayer(t);
      const b = await createPlayer(t);
      expect((await reserve(a.cookie, { offerId: id, serials: [2] })).status).toBe(201);
      expect((await reserve(b.cookie, { offerId: id, serials: [3] })).status).toBe(201);

      const mine = await units(id, a.cookie);
      expect(mine.status).toBe(200);
      expect(mine.body.map((c: { serial: number }) => c.serial)).toEqual([1, 2, 3, 4, 5]);
      expect(states(mine)).toEqual(['free', 'reserved_by_me', 'reserved_by_others', 'free', 'free']);

      for (const cookie of [undefined, 'dv_session=garbage']) {
        const anon = await units(id, cookie);
        expect(anon.status).toBe(200);
        expect(states(anon)).toEqual(['free', 'reserved_by_others', 'reserved_by_others', 'free', 'free']);
      }
    });

    it('shows a gift hold as reserved_by_me to the buyer who made it, not to the recipient', async () => {
      const { id } = await offer({ stockType: 'numbered', stockTotal: 2 });
      const buyer = await createPlayer(t);
      const recipient = await createPlayer(t);
      expect((await reserve(buyer.cookie, { offerId: id, serials: [1], giftEmail: recipient.email })).status).toBe(201);
      expect(states(await units(id, buyer.cookie))).toEqual(['reserved_by_me', 'free']);
      expect(states(await units(id, recipient.cookie))).toEqual(['reserved_by_others', 'free']);
    });

    it('shows a lapsed hold as free, even to its former holder', async () => {
      const { id } = await offer({ stockType: 'numbered', stockTotal: 2 });
      const c = await createPlayer(t);
      expect((await reserve(c.cookie, { offerId: id, serials: [1] })).status).toBe(201);
      t.clock.advance(TTL_MS);
      expect(states(await units(id, c.cookie))).toEqual(['free', 'free']);
    });

    it('shows sold units as sold', async () => {
      const { id } = await offer({ stockType: 'numbered', stockTotal: 2 });
      const p = await createPlayer(t);
      const r = await reserve(p.cookie, { offerId: id, serials: [2] });
      expect(r.status).toBe(201);
      // No checkout yet (Task 9): mark the unit sold the way sellHeld will.
      const [order] = (
        await t.db.execute<{ id: string }>(sql`
          insert into orders (reservation_id, offer_id, buyer_id, holder_id, qty, status, created_at)
          values (${r.body.reservationId}, ${id}, ${p.id}, ${p.id}, 1, 'confirmed', ${now()}) returning id`)
      ).rows;
      await t.db.execute(
        sql`update units set status = 'sold', order_id = ${order!.id} where reservation_id = ${r.body.reservationId}`,
      );
      expect(states(await units(id, p.cookie))).toEqual(['free', 'sold']);
    });

    it('refuses a pooled offer with 400 and an unknown one with 404', async () => {
      const { id } = await offer({ stockType: 'pooled' });
      const pooled = await units(id);
      expect(pooled.status).toBe(400);
      expect(pooled.body.error.code).toBe('VALIDATION');
      const missing = await units(randomUUID());
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('GET /offers/:id/my-limit', () => {
    const myLimit = (id: string, cookie?: string) => {
      const r = http().get(`/offers/${id}/my-limit`);
      return cookie ? r.set('cookie', cookie) : r;
    };

    it('is 0 used for a fresh player', async () => {
      const { id } = await offer({ perPlayerLimit: 3 });
      const p = await createPlayer(t);
      const res = await myLimit(id, p.cookie);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ limit: 3, used: 0, remaining: 3 });
    });

    it('counts held and sold units, not lapsed holds', async () => {
      const { id } = await offer({ perPlayerLimit: 3 });
      const p = await createPlayer(t);
      expect((await reserve(p.cookie, { offerId: id, qty: 2 })).status).toBe(201);
      expect((await myLimit(id, p.cookie)).body).toEqual({ limit: 3, used: 2, remaining: 1 });

      t.clock.advance(TTL_MS);
      expect((await myLimit(id, p.cookie)).body).toEqual({ limit: 3, used: 0, remaining: 3 });
    });

    it('keeps counting sold units after the hold would have lapsed', async () => {
      const { offerId, buyer } = await confirmedPurchase(t, { offer: { perPlayerLimit: 3 }, qty: 1 });
      t.clock.advance(TTL_MS);
      expect((await myLimit(offerId, buyer.cookie)).body).toEqual({ limit: 3, used: 1, remaining: 2 });
    });

    it('counts a gift against the recipient', async () => {
      const { id } = await offer({ perPlayerLimit: 3 });
      const buyer = await createPlayer(t);
      const recipient = await createPlayer(t);
      expect((await reserve(buyer.cookie, { offerId: id, qty: 1, giftEmail: recipient.email })).status).toBe(201);
      expect((await myLimit(id, recipient.cookie)).body).toMatchObject({ used: 1 });
      expect((await myLimit(id, buyer.cookie)).body).toMatchObject({ used: 0 });
    });

    it('clamps remaining at 0 when the limit was lowered', async () => {
      const { id } = await offer({ perPlayerLimit: 3 });
      const p = await createPlayer(t);
      expect((await reserve(p.cookie, { offerId: id, qty: 2 })).status).toBe(201);
      await t.db.execute(sql`update offers set per_player_limit = 1 where id = ${id}`);
      expect((await myLimit(id, p.cookie)).body).toEqual({ limit: 1, used: 2, remaining: 0 });
    });

    it('needs a login', async () => {
      const { id } = await offer();
      const res = await myLimit(id);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('404s an unknown offer and 400s a malformed id', async () => {
      const p = await createPlayer(t);
      const missing = await myLimit(randomUUID(), p.cookie);
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
      expect((await myLimit('nope', p.cookie)).status).toBe(400);
    });
  });
});
