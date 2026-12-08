import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './client';
import { serverClock } from './server-clock';

function respond(status: number, body: string | null, headers: Record<string, string> = {}): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status, headers })));
}
const json = { 'Content-Type': 'application/json' };

describe('api()', () => {
  beforeEach(() => vi.spyOn(serverClock, 'sync'));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('calls /api<path> with the session cookie and returns the JSON body', async () => {
    respond(200, '{"id":"u1"}', json);
    await expect(api('/me')).resolves.toEqual({ id: 'u1' });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('/api/me');
    expect(init?.credentials).toBe('include');
  });

  it('sends a string body as JSON', async () => {
    respond(200, '{}', json);
    await api('/auth/login', { method: 'POST', body: '{"a":1}' });
    const init = vi.mocked(fetch).mock.calls[0]![1]!;
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
  });

  it('returns undefined for 204', async () => {
    respond(204, null);
    await expect(api('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('syncs the server clock from X-Server-Now on success', async () => {
    respond(200, '{}', { ...json, 'X-Server-Now': '2026-01-01T00:07:00.000Z' });
    await api('/me');
    expect(serverClock.sync).toHaveBeenCalledWith('2026-01-01T00:07:00.000Z', expect.any(Number));
  });

  it('syncs the server clock on an error response too', async () => {
    respond(409, '{"error":{"code":"SOLD_OUT","message":"x"}}', { ...json, 'X-Server-Now': '2026-01-01T00:08:00.000Z' });
    await expect(api('/reservations')).rejects.toBeInstanceOf(ApiError);
    expect(serverClock.sync).toHaveBeenCalledWith('2026-01-01T00:08:00.000Z', expect.any(Number));
  });

  it('throws ApiError with the code and message from the error body', async () => {
    respond(409, '{"error":{"code":"SOLD_OUT","message":"x"}}', json);
    await expect(api('/reservations')).rejects.toMatchObject({ status: 409, code: 'SOLD_OUT', message: 'x' });
  });

  it('maps a non-JSON error (nginx 502 page) to INTERNAL with the HTTP status', async () => {
    respond(502, '<html>Bad Gateway</html>', { 'Content-Type': 'text/html' });
    await expect(api('/offers')).rejects.toMatchObject({ status: 502, code: 'INTERNAL' });
  });
});
