import type {
  AdminOrderDetail,
  AdminOrderPage,
  AdminOrderView,
  ApiError,
  CheckoutResponse,
  MintedSessions,
  ReserveRequest,
  ReserveResponse,
  StockView,
  TestClockView,
} from '@dropvault/contracts';

/**
 * HTTP-only client for the proof tests: they run against the running stack (docker compose), never in-process.
 * Uses the admin API, the test-only API (/__test, CLOCK_MODE=controllable) and the mock's /payments/:id/deliver.
 */
export const API_URL = process.env.API_URL ?? 'http://localhost:3000';
export const MOCK_URL = process.env.MOCK_URL ?? 'http://localhost:4000';
const MOCK_API_KEY = process.env.MOCK_API_KEY ?? 'dev-only-change-me';

/** `dv_session=<jwt>`, ready for a Cookie header. */
export type Cookie = string;
export interface HttpResult<T> {
  status: number;
  body: T;
}

async function call<T>(method: string, path: string, cookie?: Cookie, body?: unknown): Promise<HttpResult<T>> {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new Error(`backend not reachable at ${API_URL} (is the stack up? docker compose up -d --build --wait)`, {
      cause: e,
    });
  }
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

/** Same as call, but any status other than `expected` throws with the response body. */
async function must<T>(method: string, path: string, cookie: Cookie | undefined, body: unknown, expected: number) {
  const r = await call<T>(method, path, cookie, body);
  if (r.status === 404 && path.startsWith('/__test')) {
    throw new Error('test API not available: backend must run with CLOCK_MODE=controllable');
  }
  if (r.status !== expected) {
    throw new Error(`${method} ${path} → ${r.status} (expected ${expected}): ${JSON.stringify(r.body)}`);
  }
  return r.body;
}

export async function adminSession(): Promise<Cookie> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@dropvault.test', password: 'dropvault' }),
  }).catch((e: unknown) => {
    throw new Error(`backend not reachable at ${API_URL} (is the stack up? docker compose up -d --build --wait)`, {
      cause: e,
    });
  });
  if (res.status !== 200) throw new Error(`admin login → ${res.status}: is the stack seeded? (see README)`);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('dv_session='));
  if (!cookie) throw new Error('admin login set no dv_session cookie');
  return cookie.split(';')[0]!;
}

export async function serverNow(admin: Cookie): Promise<Date> {
  const view = await must<TestClockView>('GET', '/__test/clock', admin, undefined, 200);
  return new Date(view.now);
}

export async function advanceClock(admin: Cookie, ms: number): Promise<TestClockView> {
  return must<TestClockView>('POST', '/__test/clock/advance', admin, { ms }, 200);
}

export interface DropOptions {
  stockType: 'pooled' | 'numbered';
  stockTotal: number;
  perPlayerLimit: number;
  reservationTtlSeconds?: number;
}

/** A drop of its own for one proof, open since a minute ago on the server's (controlled) clock. */
export async function createDrop(admin: Cookie, opts: DropOptions): Promise<{ id: string }> {
  const games = await must<{ id: string }[]>('GET', '/games', admin, undefined, 200);
  if (games.length === 0) throw new Error('no games: is the stack seeded? (see README)');
  const now = (await serverNow(admin)).getTime();
  return must<{ id: string }>(
    'POST',
    '/admin/offers',
    admin,
    {
      gameId: games[0]!.id,
      title: `proof ${opts.stockType} ${opts.stockTotal} ${Math.random().toString(36).slice(2, 8)}`,
      category: 'bundle',
      priceCents: 499,
      opensAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 24 * 3600_000).toISOString(),
      ...opts,
    },
    201,
  );
}

/** Sessions of the first `n` seeded load-NNN players. */
export async function loadSessions(admin: Cookie, n: number): Promise<Cookie[]> {
  const { sessions } = await must<MintedSessions>('POST', '/__test/sessions', admin, { count: n }, 200);
  if (sessions.length < n) {
    throw new Error(`seeded load players: got ${sessions.length}, need ${n} — run the seed (see README)`);
  }
  return sessions.map((s) => s.cookie);
}

/** Never throws on a refusal: proofs count 201s against 409/429s. */
export function reserve(cookie: Cookie, body: ReserveRequest): Promise<HttpResult<ReserveResponse | ApiError>> {
  return call('POST', '/reservations', cookie, body);
}

export function checkout(cookie: Cookie, reservationId: string): Promise<CheckoutResponse> {
  return must<CheckoutResponse>('POST', `/reservations/${reservationId}/checkout`, cookie, undefined, 201);
}

/** The provider's payment id is the last path segment of payUrl (`<mock>/pay/<id>`). */
export function paymentIdOf(payUrl: string): string {
  return new URL(payUrl).pathname.split('/').pop()!;
}

/** Asks the mock to send `times` signed webhooks of this type, whatever the payment's recorded outcome. */
export async function deliver(providerPaymentId: string, type: 'succeeded' | 'failed', times = 1): Promise<void> {
  const res = await fetch(`${MOCK_URL}/payments/${providerPaymentId}/deliver`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': MOCK_API_KEY },
    body: JSON.stringify({ type: `payment.${type}`, times }),
  }).catch((e: unknown) => {
    throw new Error(`payment mock not reachable at ${MOCK_URL} (is the stack up? set MOCK_URL)`, { cause: e });
  });
  if (res.status !== 202) throw new Error(`mock deliver → ${res.status}: ${await res.text()}`);
}

export function stock(admin: Cookie, offerId: string): Promise<StockView> {
  return must<StockView>('GET', `/admin/offers/${offerId}/stock`, admin, undefined, 200);
}

/** Every order of one offer, all pages. */
export async function orders(admin: Cookie, offerId: string): Promise<AdminOrderView[]> {
  const all: AdminOrderView[] = [];
  for (let page = 1; ; page++) {
    const p = await must<AdminOrderPage>('GET', `/admin/orders?offerId=${offerId}&page=${page}`, admin, undefined, 200);
    all.push(...p.items);
    if (page * p.pageSize >= p.total) return all;
  }
}

export function orderDetail(admin: Cookie, orderId: string): Promise<AdminOrderDetail> {
  return must<AdminOrderDetail>('GET', `/admin/orders/${orderId}`, admin, undefined, 200);
}

/** Shown when webhooks never settle an order: the usual cause is the mock not reaching the backend. */
export const WEBHOOK_HINT =
  'do webhooks reach the backend? In compose PUBLIC_API_URL must be http://backend:3000 (docker compose logs payment-mock)';

const DUMP_MAX = 400;

/**
 * Polls `fn` every 250 ms until `done`; on timeout throws with `label`, the optional `hint` and the last value
 * (cut to DUMP_MAX characters).
 */
export async function waitFor<T>(
  fn: () => Promise<T>,
  done: (t: T) => boolean,
  timeoutMs: number,
  label: string,
  hint?: string,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(timeoutMessage(timeoutMs, label, value, hint));
    await new Promise((r) => setTimeout(r, 250));
  }
}

export function timeoutMessage(timeoutMs: number, label: string, last: unknown, hint?: string): string {
  const dump = JSON.stringify(last) ?? String(last);
  const cut = dump.length > DUMP_MAX ? `${dump.slice(0, DUMP_MAX)}… (${dump.length} chars)` : dump;
  return `timed out after ${timeoutMs} ms waiting for ${label}${hint ? ` — ${hint}` : ''}; last value: ${cut}`;
}

export function countConfirmed(list: AdminOrderView[]): number {
  return list.filter((o) => o.status === 'confirmed').length;
}

/** One line per proof, printed whether it passed or not; the verify-dropvault skill reads these. */
export function proofLine(n: string, ok: boolean, s: StockView | null, confirmed: number | null): void {
  const nums = s
    ? `stock_total=${s.stockTotal} available=${s.available} reserved=${s.reserved} sold=${s.sold}`
    : 'stock_total=? available=? reserved=? sold=?';
  console.log(`PROOF ${n} ${ok ? 'PASS' : 'FAIL'} ${nums} confirmed=${confirmed ?? '?'}`);
}

/**
 * Runs one proof body; prints its PROOF line in all cases (stock and confirmed read fresh at the end, so a
 * failed assertion still reports real numbers), and rethrows a failure.
 */
export async function proof(n: string, admin: Cookie, offerId: () => string | undefined, body: () => Promise<void>) {
  let ok = false;
  try {
    await body();
    ok = true;
  } finally {
    const id = offerId();
    const s = id ? await stock(admin, id).catch(() => null) : null;
    const c = id ? await orders(admin, id).then(countConfirmed).catch(() => null) : null;
    proofLine(n, ok, s, c);
  }
}
