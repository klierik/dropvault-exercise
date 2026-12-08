import type { MintedSessions, TestClockView } from '@dropvault/contracts';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createPlayer } from '../helpers/factories.js';
import { paidReservation } from '../helpers/webhook.js';

const TTL_MS = 420_000;
const MIN = 60_000;

describe('test-only API', () => {
  describe('not registered (default boot, CLOCK_MODE=system)', () => {
    let t: TestApp;
    beforeAll(async () => {
      t = await bootTestApp();
    });
    afterAll(() => t?.close());

    it('GET /__test/clock → 404 even for an admin', async () => {
      const admin = await createPlayer(t, `admin-${randomUUID()}@dropvault.test`, 'admin');
      const res = await request(t.app.getHttpServer()).get('/__test/clock').set('cookie', admin.cookie);
      expect(res.status).toBe(404);
    });
  });

  describe('registered (testApi: true)', () => {
    let t: TestApp;
    let admin: { cookie: string };
    const http = () => request(t.app.getHttpServer());
    const post = (path: string, body?: object) => http().post(`/__test/${path}`).set('cookie', admin.cookie).send(body);
    const clock = async (): Promise<TestClockView> => {
      const res = await http().get('/__test/clock').set('cookie', admin.cookie);
      expect(res.status).toBe(200);
      return res.body as TestClockView;
    };

    beforeAll(async () => {
      t = await bootTestApp({ testApi: true });
      admin = await createPlayer(t, `admin-${randomUUID()}@dropvault.test`, 'admin');
    });
    afterAll(() => t?.close());

    it('player → 403, anonymous → 401', async () => {
      const player = await createPlayer(t);
      expect((await http().get('/__test/clock').set('cookie', player.cookie)).status).toBe(403);
      expect((await http().post('/__test/clock/advance').set('cookie', player.cookie).send({ ms: 1 })).status).toBe(403);
      expect((await http().get('/__test/clock')).status).toBe(401);
    });

    it('clock: read, advance, reset', async () => {
      t.clock.reset();
      const start = await clock();
      expect(start.offsetMs).toBe(0);

      const advanced = await post('clock/advance', { ms: 60_000 });
      expect(advanced.status).toBe(200);
      expect(advanced.body.offsetMs).toBe(60_000);
      expect(Date.parse(advanced.body.now)).toBeGreaterThanOrEqual(Date.parse(start.now) + 60_000);
      expect(t.clock.offsetMs()).toBe(60_000);

      const reset = await post('clock/reset');
      expect(reset.status).toBe(200);
      expect(reset.body.offsetMs).toBe(0);
    });

    it('bad bodies → 400 VALIDATION, clock unchanged', async () => {
      const before = t.clock.offsetMs();
      for (const body of [{ ms: -1 }, { ms: 1.5 }, {}, { ms: '5' }, { ms: 31 * 24 * 3600 * 1000 }]) {
        const res = await post('clock/advance', body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION');
      }
      for (const body of [{ count: 0 }, { count: 601 }, {}]) {
        const res = await post('sessions', body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION');
      }
      expect(t.clock.offsetMs()).toBe(before);
    });

    it('sweep runs the sweeper now', async () => {
      await post('sweep');
      await paidReservation(t, { qty: 2 });
      t.clock.advance(TTL_MS);

      const res = await post('sweep');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ expiredReservations: 1, releasedUnits: 2, refunded: 0 });
    });

    it('sessions: first N load players by email, cookies that work', async () => {
      for (const n of ['003', '001', '002']) await createPlayer(t, `load-${n}@dropvault.test`);

      const res = await post('sessions', { count: 2 });

      expect(res.status).toBe(200);
      const { sessions } = res.body as MintedSessions;
      expect(sessions.map((s) => s.email)).toEqual(['load-001@dropvault.test', 'load-002@dropvault.test']);
      const me = await http().get('/me').set('cookie', sessions[0]!.cookie);
      expect(me.status).toBe(200);
      expect(me.body.email).toBe('load-001@dropvault.test');
    });

    it('seed: demo drops relative to the controlled clock', async () => {
      t.clock.advance(60 * MIN);

      const res = await post('seed');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ games: 3, offers: 150, users: 606, units: expect.any(Number) });
      const now = t.clock.now();
      const { rows } = await t.db.execute<{ n: number }>(
        sql`select count(*)::int as n from offers where opens_at > ${now} and opens_at <= ${new Date(now.getTime() + 15 * MIN)}`,
      );
      expect(rows[0]!.n).toBe(2);
    }, 30_000);
  });
});
