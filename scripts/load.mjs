#!/usr/bin/env node
// Load test against the running compose stack: N seeded load players hit POST /reservations at the same
// moment, then the script prints status counts, latency percentiles and the drop's stock.
// Needs the stack up and seeded, with CLOCK_MODE=controllable (compose default) for /__test/sessions.
//
//   node scripts/load.mjs                         300 players on a new pooled drop of 100 units, limit 1
//   node scripts/load.mjs --players 600 --units 50 --limit 2 --qty 1
//   node scripts/load.mjs --offer <offerId>       hit an existing live drop instead of creating one
//   node scripts/load.mjs --pay                   also checkout and confirm each hold by signed webhook
//
// Env: API_URL (default http://localhost:3000), MOCK_URL (http://localhost:4000), MOCK_API_KEY.
import { parseArgs } from 'node:util';

const API_URL = process.env.API_URL ?? 'http://localhost:3000';
const MOCK_URL = process.env.MOCK_URL ?? 'http://localhost:4000';
const MOCK_API_KEY = process.env.MOCK_API_KEY ?? 'dev-only-change-me';
const MAX_PLAYERS = 600; // seeded load-001..600; MintSessionsRequest caps count at 600

const { values: opts } = parseArgs({
  options: {
    players: { type: 'string', default: '300' },
    units: { type: 'string', default: '100' },
    limit: { type: 'string', default: '1' },
    qty: { type: 'string', default: '1' },
    offer: { type: 'string' },
    pay: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
if (opts.help) {
  console.log('usage: node scripts/load.mjs [--players N] [--units N] [--limit N] [--qty N] [--offer ID] [--pay]');
  process.exit(0);
}
const players = Number(opts.players);
const units = Number(opts.units);
const limit = Number(opts.limit);
const qty = Number(opts.qty);
for (const [name, v] of Object.entries({ players, units, limit, qty })) {
  if (!Number.isInteger(v) || v < 1) fail(`--${name} must be a positive integer`);
}
if (players > MAX_PLAYERS) fail(`--players max is ${MAX_PLAYERS} (seeded load-001..${MAX_PLAYERS})`);

function fail(msg) {
  console.error(`load: ${msg}`);
  process.exit(1);
}

async function call(method, path, cookie, body) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    fail(`backend not reachable at ${API_URL} (docker compose up -d --build --wait)`);
  }
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, res };
}

async function must(method, path, cookie, body, expected) {
  const r = await call(method, path, cookie, body);
  if (r.status === 404 && path.startsWith('/__test')) fail('test API not available: backend needs CLOCK_MODE=controllable');
  if (r.status !== expected) fail(`${method} ${path} → ${r.status}: ${JSON.stringify(r.body)}`);
  return r;
}

async function adminSession() {
  const r = await call('POST', '/auth/login', undefined, { email: 'admin@dropvault.test', password: 'dropvault' });
  if (r.status !== 200) fail(`admin login → ${r.status}: is the stack seeded? (see README)`);
  const cookie = r.res.headers.getSetCookie().find((c) => c.startsWith('dv_session='));
  if (!cookie) fail('admin login set no dv_session cookie');
  return cookie.split(';')[0];
}

async function createDrop(admin) {
  const { body: games } = await must('GET', '/games', admin, undefined, 200);
  if (games.length === 0) fail('no games: is the stack seeded? (see README)');
  const { body: clock } = await must('GET', '/__test/clock', admin, undefined, 200);
  const now = new Date(clock.now).getTime();
  const { body } = await must(
    'POST',
    '/admin/offers',
    admin,
    {
      gameId: games[0].id,
      title: `load ${units} units ${Math.random().toString(36).slice(2, 8)}`,
      category: 'bundle',
      priceCents: 499,
      stockType: 'pooled',
      stockTotal: units,
      perPlayerLimit: limit,
      opensAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 24 * 3600_000).toISOString(),
    },
    201,
  );
  return body.id;
}

async function payAndConfirm(cookie, reservationId) {
  const { body } = await must('POST', `/reservations/${reservationId}/checkout`, cookie, undefined, 201);
  const paymentId = new URL(body.payUrl).pathname.split('/').pop();
  const res = await fetch(`${MOCK_URL}/payments/${paymentId}/deliver`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': MOCK_API_KEY },
    body: JSON.stringify({ type: 'payment.succeeded', times: 1 }),
  });
  if (res.status !== 202) throw new Error(`mock deliver → ${res.status}`);
}

function pct(sorted, p) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

const admin = await adminSession();
const offerId = opts.offer ?? (await createDrop(admin));
const { body: minted } = await must('POST', '/__test/sessions', admin, { count: players }, 200);
if (minted.sessions.length < players) fail(`got ${minted.sessions.length} load players, need ${players}: run the seed`);

console.log(`load: ${players} players → POST /reservations (qty ${qty}) on offer ${offerId}${opts.pay ? ', then pay' : ''}`);
const started = performance.now();
const results = await Promise.all(
  minted.sessions.map(async ({ cookie }) => {
    const t = performance.now();
    const r = await call('POST', '/reservations', cookie, { offerId, qty });
    const ms = performance.now() - t;
    let payError = null;
    if (opts.pay && r.status === 201) {
      payError = await payAndConfirm(cookie, r.body.reservationId).then(() => null, (e) => e.message);
    }
    return { status: r.status, code: r.body?.error?.code, ms, payError };
  }),
);
const wallMs = performance.now() - started;

const counts = {};
for (const r of results) {
  const key = r.code ? `${r.status} ${r.code}` : String(r.status);
  counts[key] = (counts[key] ?? 0) + 1;
}
const ms = results.map((r) => r.ms).sort((a, b) => a - b);
console.log('statuses:', counts);
console.log(
  `reserve latency: p50 ${pct(ms, 0.5).toFixed(0)} ms, p95 ${pct(ms, 0.95).toFixed(0)} ms, ` +
    `p99 ${pct(ms, 0.99).toFixed(0)} ms, max ${ms.at(-1).toFixed(0)} ms; wall ${wallMs.toFixed(0)} ms`,
);
const payErrors = results.filter((r) => r.payError);
if (payErrors.length > 0) console.log(`pay errors: ${payErrors.length} (first: ${payErrors[0].payError})`);

const { body: stock } = await must('GET', `/admin/offers/${offerId}/stock`, admin, undefined, 200);
console.log('stock:', stock);
if (opts.pay) console.log('webhooks settle asynchronously: re-check stock or /admin/orders in a few seconds');
