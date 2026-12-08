import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';

describe('error body', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  it('unknown route → 404 NOT_FOUND in the uniform shape, with X-Server-Now', async () => {
    const res = await request(t.app.getHttpServer()).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
    expect(res.headers['x-server-now']).toBeDefined();
  });

  it('GET /favicon.ico → 200 SVG without a session', async () => {
    const res = await request(t.app.getHttpServer()).get('/favicon.ico');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^image\/svg\+xml/);
  });

  it('malformed JSON → 400 VALIDATION', async () => {
    const res = await request(t.app.getHttpServer())
      .post('/health')
      .set('content-type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'VALIDATION', message: expect.any(String) } });
  });
});
