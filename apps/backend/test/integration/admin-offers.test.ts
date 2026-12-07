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

  describe('authorization', () => {
    const id = randomUUID();
    const ROUTES: [string, string][] = [
      ['get', '/admin/offers'],
      ['post', '/admin/offers'],
      ['get', `/admin/offers/${id}/stock`],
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
