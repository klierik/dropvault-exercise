import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createGame, createPlayer } from '../helpers/factories.js';

const MIN = 60_000;
const HOUR = 3_600_000;

describe('admin offers', () => {
  let t: TestApp;
  let admin: { id: string; cookie: string };
  let player: { id: string; cookie: string };
  let gameId: string;
  const http = () => request(t.app.getHttpServer());
  const at = (ms: number) => new Date(t.clock.now().getTime() + ms).toISOString();
  const body = (o: object = {}) => ({
    gameId,
    title: `Drop ${randomUUID().slice(0, 8)}`,
    category: 'skin',
    priceCents: 999,
    stockType: 'pooled',
    stockTotal: 10,
    opensAt: at(-MIN),
    endsAt: at(HOUR),
    perPlayerLimit: 5,
    ...o,
  });
  const create = (o: object = {}) => http().post('/admin/offers').set('cookie', admin.cookie).send(body(o));
  const stock = (id: string) => http().get(`/admin/offers/${id}/stock`).set('cookie', admin.cookie);
  const reserve = (cookie: string, b: object) => http().post('/reservations').set('cookie', cookie).send(b);

  beforeAll(async () => {
    t = await bootTestApp();
    admin = await createPlayer(t, 'admin-offers@dropvault.test', 'admin');
    player = await createPlayer(t);
    gameId = (await createGame(t.db)).id;
  });
  afterAll(() => t?.close());

  describe('POST /admin/offers', () => {
    it('creates a numbered drop with serials 1..300, all free', async () => {
      const res = await create({ stockType: 'numbered', stockTotal: 300 });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        stockType: 'numbered',
        stockTotal: 300,
        available: 300,
        state: 'live',
        paused: false,
        reservationTtlSeconds: 420,
        description: '',
      });
      const { rows } = await t.db.execute<{ serials: number[]; statuses: string[] }>(sql`
        select array_agg(serial order by serial) as serials, array_agg(distinct status::text) as statuses
        from units where offer_id = ${res.body.id}`);
      expect(rows[0]!.serials).toEqual(Array.from({ length: 300 }, (_, i) => i + 1));
      expect(rows[0]!.statuses).toEqual(['free']);
    });

    it('keeps a TTL override and derives upcoming from the clock', async () => {
      const res = await create({ reservationTtlSeconds: 90, opensAt: at(HOUR), endsAt: at(2 * HOUR) });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ reservationTtlSeconds: 90, state: 'upcoming', available: 10 });
    });

    it('refuses an unknown game without creating anything', async () => {
      const title = `Orphan ${randomUUID()}`;
      const res = await create({ gameId: randomUUID(), title });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
      const { rows } = await t.db.execute(sql`select 1 from offers where title = ${title}`);
      expect(rows).toHaveLength(0);
    });

    it.each([
      ['a NUL byte in the title', { title: 'a\u0000b' }],
      ['a NUL byte in the description', { description: 'a\u0000b' }],
      ['year 0000', { opensAt: '0000-01-01T00:00:00Z' }],
      ['year 9999', { endsAt: '9999-12-31T23:59:59.999Z' }],
    ])('refuses %s with 400, not 500', async (_, o) => {
      const res = await create(o);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    });

    it('refuses a window that does not end after it opens', async () => {
      const res = await create({ opensAt: at(HOUR), endsAt: at(HOUR) });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    });
  });

  describe('GET /admin/offers', () => {
    it('lists every drop, newest opensAt first', async () => {
      const early = (await create({ opensAt: at(-2 * HOUR) })).body.id as string;
      const late = (await create({ opensAt: at(30 * MIN) })).body.id as string;
      const res = await http().get('/admin/offers').set('cookie', admin.cookie);
      expect(res.status).toBe(200);
      const ids = res.body.map((o: { id: string }) => o.id);
      expect(ids).toContain(early);
      expect(ids.indexOf(late)).toBeLessThan(ids.indexOf(early));
      const opens = res.body.map((o: { opensAt: string }) => o.opensAt);
      expect(opens).toEqual([...opens].sort().reverse());
    });
  });

  describe('GET /admin/offers/:id/stock', () => {
    it('counts a hold as reserved until it lapses', async () => {
      const id = (await create()).body.id as string;
      expect((await reserve(player.cookie, { offerId: id, qty: 2 })).status).toBe(201);

      const before = t.clock.now().getTime();
      const res = await stock(id);
      const after = t.clock.now().getTime();
      expect(res.status).toBe(200);
      const serverNow = new Date(res.body.serverNow).getTime();
      expect(serverNow).toBeGreaterThanOrEqual(before);
      expect(serverNow).toBeLessThanOrEqual(after);
      expect(res.body).toEqual({
        offerId: id,
        stockTotal: 10,
        available: 8,
        reserved: 2,
        sold: 0,
        state: 'live',
        paused: false,
        serverNow: res.body.serverNow,
      });

      t.clock.advance(420_000);
      expect((await stock(id)).body).toMatchObject({ available: 10, reserved: 0, sold: 0 });
    });

    it('answers 404 for an unknown drop and 400 for a malformed id', async () => {
      const missing = await stock(randomUUID());
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
      expect((await stock('abc')).status).toBe(400);
    });
  });

  describe('pause / resume (kill switch)', () => {
    const pause = (id: string) => http().post(`/admin/offers/${id}/pause`).set('cookie', admin.cookie);
    const resume = (id: string) => http().post(`/admin/offers/${id}/resume`).set('cookie', admin.cookie);
    const pausedAt = async (id: string) => {
      const { rows } = await t.db.execute<{ paused_at: string | null }>(sql`select paused_at from offers where id = ${id}`);
      const v = rows[0]!.paused_at;
      return v === null ? null : new Date(v);
    };

    it('stamps paused_at from the clock and keeps the first stamp on a second pause', async () => {
      const id = (await create()).body.id as string;
      const before = t.clock.now().getTime();
      const res = await pause(id);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id, paused: true, state: 'live' });
      const first = (await pausedAt(id))!.getTime();
      expect(first).toBeGreaterThanOrEqual(before);
      expect(first).toBeLessThanOrEqual(t.clock.now().getTime());

      t.clock.advance(1000);
      expect((await pause(id)).status).toBe(200);
      expect((await pausedAt(id))!.getTime()).toBe(first);
    });

    it('refuses reserves while paused and accepts them after resume', async () => {
      const id = (await create()).body.id as string;
      await pause(id);
      const refused = await reserve(player.cookie, { offerId: id, qty: 1 });
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('PAUSED');

      const res = await resume(id);
      expect(res.status).toBe(200);
      expect(res.body.paused).toBe(false);
      expect(await pausedAt(id)).toBeNull();
      expect((await reserve(player.cookie, { offerId: id, qty: 1 })).status).toBe(201);
    });

    it('KPI time-to-halt: no reserve started after pause returned succeeds', async () => {
      const id = (await create({ stockTotal: 100, perPlayerLimit: 1 })).body.id as string;
      const players = await Promise.all(Array.from({ length: 50 }, () => createPlayer(t)));
      expect((await pause(id)).status).toBe(200);

      const results = await Promise.all(players.map((p) => reserve(p.cookie, { offerId: id, qty: 1 })));
      expect(results.filter((r) => r.status === 201)).toHaveLength(0);
      expect(results.every((r) => r.status === 409 && r.body.error.code === 'PAUSED')).toBe(true);
      expect((await stock(id)).body).toMatchObject({ available: 100, reserved: 0, sold: 0, paused: true });
    });

    it('leaves existing holds in place when paused', async () => {
      const id = (await create()).body.id as string;
      const held = await reserve(player.cookie, { offerId: id, qty: 1 });
      expect(held.status).toBe(201);
      await pause(id);
      expect((await stock(id)).body).toMatchObject({ reserved: 1, available: 9, paused: true });
      const r = await http().get(`/reservations/${held.body.reservationId}`).set('cookie', player.cookie);
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('held');
    });

    it('treats resume of an unpaused drop as a no-op and keeps an upcoming drop upcoming', async () => {
      const live = (await create()).body.id as string;
      const res = await resume(live);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ paused: false, state: 'live' });

      const upcoming = (await create({ opensAt: at(HOUR), endsAt: at(2 * HOUR) })).body.id as string;
      await pause(upcoming);
      expect((await resume(upcoming)).body).toMatchObject({ paused: false, state: 'upcoming' });
    });

    it('answers 404 for an unknown drop', async () => {
      for (const call of [pause, resume]) {
        const res = await call(randomUUID());
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
      }
    });
  });

  describe('PATCH /admin/offers/:id', () => {
    const patch = (id: string, b: object) => http().patch(`/admin/offers/${id}`).set('cookie', admin.cookie).send(b);

    it('lowering the limit keeps held units and refuses the holder more', async () => {
      const id = (await create({ perPlayerLimit: 3 })).body.id as string;
      const holder = await createPlayer(t);
      expect((await reserve(holder.cookie, { offerId: id, qty: 2 })).status).toBe(201);

      const res = await patch(id, { perPlayerLimit: 1 });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ perPlayerLimit: 1, reservationTtlSeconds: 420 });
      expect((await stock(id)).body.reserved).toBe(2);

      const more = await reserve(holder.cookie, { offerId: id, qty: 1 });
      expect(more.status).toBe(409);
      expect(more.body.error.code).toBe('LIMIT_REACHED');
      const other = await createPlayer(t);
      expect((await reserve(other.cookie, { offerId: id, qty: 1 })).status).toBe(201);
    });

    it('a new TTL applies to new holds only', async () => {
      const id = (await create()).body.id as string;
      const first = await reserve(player.cookie, { offerId: id, qty: 1 });
      const expiresAt = first.body.expiresAt as string;

      const res = await patch(id, { reservationTtlSeconds: 60 });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ reservationTtlSeconds: 60, perPlayerLimit: 5 });

      const kept = await http().get(`/reservations/${first.body.reservationId}`).set('cookie', player.cookie);
      expect(kept.body.expiresAt).toBe(expiresAt);

      const other = await createPlayer(t);
      const before = t.clock.now().getTime();
      const second = await reserve(other.cookie, { offerId: id, qty: 1 });
      const ttl = new Date(second.body.expiresAt).getTime() - before;
      expect(ttl).toBeGreaterThanOrEqual(60_000);
      expect(ttl).toBeLessThan(61_000);
    });

    it('refuses an empty body and answers 404 for an unknown drop', async () => {
      const id = (await create()).body.id as string;
      const empty = await patch(id, {});
      expect(empty.status).toBe(400);
      expect(empty.body.error.code).toBe('VALIDATION');
      const missing = await patch(randomUUID(), { perPlayerLimit: 2 });
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('authorization', () => {
    const id = randomUUID();
    const ROUTES: [string, string][] = [
      ['get', '/admin/offers'],
      ['post', '/admin/offers'],
      ['get', `/admin/offers/${id}/stock`],
      ['patch', `/admin/offers/${id}`],
      ['post', `/admin/offers/${id}/pause`],
      ['post', `/admin/offers/${id}/resume`],
    ];

    it.each(ROUTES)('%s %s → 403 for a player, 401 without a session', async (method, path) => {
      const call = () => (http() as unknown as Record<string, (p: string) => request.Test>)[method]!(path);
      const asPlayer = await call().set('cookie', player.cookie).send({});
      expect(asPlayer.status).toBe(403);
      expect(asPlayer.body.error.code).toBe('FORBIDDEN');
      const anonymous = await call().send({});
      expect(anonymous.status).toBe(401);
      expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');
    });
  });
});
