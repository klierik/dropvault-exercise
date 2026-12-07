import { Controller, Get } from '@nestjs/common';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AuthUser, SESSION_TTL_SECONDS } from '../../src/auth/token.js';
import { OptionalUser } from '../../src/auth/current-user.decorator.js';
import { Public, Roles } from '../../src/auth/roles.decorator.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createPlayer } from '../helpers/factories.js';
import { insertUser, loginAs } from '../helpers/login.js';

// Stand-in for the real admin route (Task 7): proves @Roles('admin') is enforced by the API.
@Controller('admin/offers')
@Roles('admin')
class StubAdminController {
  @Get()
  list(): unknown[] {
    return [];
  }
}

// A public route that reports the optional viewer, standing in for the catalog's unit grid.
@Controller('__whoami')
class WhoAmIController {
  @Public() // test probe: must answer without a session
  @Get()
  who(@OptionalUser() user: AuthUser | null): { id: string | null } {
    return { id: user?.id ?? null };
  }
}

const unauthenticated = { error: { code: 'UNAUTHENTICATED', message: expect.any(String) } };

describe('auth', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await bootTestApp({ extraControllers: [StubAdminController] });
    await insertUser(t.db, { email: 'admin@dropvault.test', role: 'admin' });
    await insertUser(t.db, { email: 'player1@dropvault.test', role: 'player', displayName: 'Player One' });
  });
  afterAll(() => t?.close());

  it('login sets dv_session cookie and /me returns role', async () => {
    const res = await http().post('/auth/login').send({ email: 'player1@dropvault.test', password: 'dropvault' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: expect.any(String),
      email: 'player1@dropvault.test',
      role: 'player',
      displayName: 'Player One',
    });
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('dv_session='));
    expect(cookie).toMatch(/^dv_session=[^;]+;/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/;\s*Secure/i);

    const me = await http().get('/me').set('cookie', cookie!.split(';')[0]!);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ email: 'player1@dropvault.test', role: 'player' });
  });

  it('wrong password → 401 UNAUTHENTICATED, no cookie', async () => {
    const res = await http().post('/auth/login').send({ email: 'player1@dropvault.test', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('unknown email → same 401 body as wrong password', async () => {
    const wrong = await http().post('/auth/login').send({ email: 'player1@dropvault.test', password: 'wrong' });
    const unknown = await http().post('/auth/login').send({ email: 'ghost@dropvault.test', password: 'wrong' });
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('invalid login body → 400 VALIDATION', async () => {
    for (const body of [{ email: 'x' }, { email: 'not-an-email', password: 'p' }]) {
      const res = await http().post('/auth/login').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    }
  });

  it('no cookie on /me → 401 UNAUTHENTICATED', async () => {
    const res = await http().get('/me');
    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });

  it('garbage cookie or token signed with another secret → 401', async () => {
    const foreign = await new SignJWT({ role: 'admin', email: 'admin@dropvault.test' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('00000000-0000-0000-0000-000000000000')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('other'));
    for (const value of ['garbage', foreign]) {
      const res = await http().get('/me').set('cookie', `dv_session=${value}`);
      expect(res.status).toBe(401);
      expect(res.body).toEqual(unauthenticated);
    }
  });

  it('token expires on the injected clock', async () => {
    const cookie = await loginAs(t.app, 'player1@dropvault.test');
    expect((await http().get('/me').set('cookie', cookie)).status).toBe(200);
    t.clock.advance((43_200 + 1) * 1000);
    const res = await http().get('/me').set('cookie', cookie);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });

  it('real token with a payload edited to role admin → 401', async () => {
    const cookie = await loginAs(t.app, 'player1@dropvault.test');
    const [header, payload, signature] = cookie.slice('dv_session='.length).split('.');
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString()) as Record<string, unknown>;
    const forged = Buffer.from(JSON.stringify({ ...claims, role: 'admin' })).toString('base64url');
    const res = await http().get('/admin/offers').set('cookie', `dv_session=${header}.${forged}.${signature}`);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });

  it('player on GET /admin/offers → 403 FORBIDDEN; admin → 200', async () => {
    const player = await loginAs(t.app, 'player1@dropvault.test');
    const res = await http().get('/admin/offers').set('cookie', player);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });

    const admin = await loginAs(t.app, 'admin@dropvault.test');
    const ok = await http().get('/admin/offers').set('cookie', admin);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual([]);
  });

  it('logout clears the cookie', async () => {
    const res = await http().post('/auth/logout');
    expect(res.status).toBe(204);
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('dv_session='));
    expect(cookie).toMatch(/^dv_session=;.*Max-Age=0/i);
  });

  it('public routes need no cookie; unknown route stays 404', async () => {
    expect((await http().get('/health')).status).toBe(200);
    const res = await http().get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('optional viewer on public routes', () => {
  let t: TestApp;
  const who = (cookie?: string) => {
    const r = request(t.app.getHttpServer()).get('/__whoami');
    return cookie ? r.set('cookie', cookie) : r;
  };

  beforeAll(async () => {
    t = await bootTestApp({ extraControllers: [WhoAmIController] });
  });
  afterAll(() => t?.close());

  it('is null without a cookie', async () => {
    const res = await who();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: null });
  });

  it('is the session user with a valid cookie', async () => {
    const p = await createPlayer(t);
    expect((await who(p.cookie)).body).toEqual({ id: p.id });
  });

  it('is null, not 401, with a garbage cookie', async () => {
    const res = await who('dv_session=garbage');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: null });
  });

  it('is null, not 401, with an expired cookie', async () => {
    const p = await createPlayer(t);
    t.clock.advance((SESSION_TTL_SECONDS + 1) * 1000);
    const res = await who(p.cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: null });
  });
});
