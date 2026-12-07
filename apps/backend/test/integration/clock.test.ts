import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';

describe('clock over HTTP', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  it('GET /health reports the controlled clock', async () => {
    t.clock.advance(420_000);
    const expected = t.clock.now().getTime();

    const res = await request(t.app.getHttpServer()).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    // serverNow follows the controlled clock (7 minutes ahead), give or take request latency.
    expect(Math.abs(Date.parse(res.body.serverNow) - expected)).toBeLessThan(1_000);
    expect(Date.parse(res.body.serverNow) - Date.now()).toBeGreaterThan(400_000);
    expect(res.headers['x-server-now']).toBeDefined();
  });
});
