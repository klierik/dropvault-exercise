import { verifyWebhookSignature } from '@dropvault/contracts/server';
import { WebhookPayload } from '@dropvault/contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MockEnv } from '../src/env.js';
import { buildServer } from '../src/server.js';

const env: MockEnv = {
  PORT: 0,
  WEBHOOK_SECRET: 'test-secret',
  PAYMENT_MOCK_API_KEY: 'test-key',
  PUBLIC_URL: 'http://mock.test',
  SLOW_DELAY_MS: 30_000,
};
const key = { 'x-api-key': env.PAYMENT_MOCK_API_KEY };

interface Received {
  header: string | undefined;
  rawBody: string;
}

// A local webhook receiver: records every delivery and answers with the next queued status (200 when empty).
let receiver: FastifyInstance;
let receiverUrl: string;
let received: Received[];
let statuses: number[];

beforeAll(async () => {
  receiver = Fastify();
  receiver.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
  receiver.post('/webhooks/payment', async (req, reply) => {
    received.push({ header: req.headers['x-signature'] as string | undefined, rawBody: req.body as string });
    return reply.code(statuses.shift() ?? 200).send({ ok: true });
  });
  receiverUrl = `${await receiver.listen({ port: 0, host: '127.0.0.1' })}/webhooks/payment`;
});
afterAll(() => receiver.close());

let mock: ReturnType<typeof buildServer>;
let sleeps: number[];
let nowSeconds: number;

beforeEach(() => {
  received = [];
  statuses = [];
  sleeps = [];
  nowSeconds = 1_700_000_000;
  mock = buildServer({
    env,
    sleep: async (ms) => {
      sleeps.push(ms);
      nowSeconds += Math.ceil(ms / 1000);
    },
    now: () => new Date(nowSeconds * 1000),
  });
});
afterEach(async () => {
  // A test that failed early can leave a delivery in flight; let it land before the next test's receiver reset.
  await mock.idle();
  await mock.app.close();
});

async function createPayment(): Promise<{ providerPaymentId: string; payUrl: string }> {
  const res = await mock.app.inject({
    method: 'POST',
    url: '/payments',
    headers: key,
    payload: { orderId: 'order-1', amountCents: 499, returnUrl: 'http://shop.test/orders/order-1/return', webhookUrl: receiverUrl },
  });
  expect(res.statusCode).toBe(201);
  return res.json();
}

const click = (id: string, action: string) =>
  mock.app.inject({
    method: 'POST',
    url: `/pay/${id}/${action}`,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: '',
  });

const deliver = (id: string, body: unknown) =>
  mock.app.inject({ method: 'POST', url: `/payments/${id}/deliver`, headers: key, payload: body as object });

const payloads = () => received.map((r) => WebhookPayload.parse(JSON.parse(r.rawBody)));

describe('api key', () => {
  it.each([
    ['POST', '/payments'],
    ['POST', '/payments/pay_x/deliver'],
    ['POST', '/refunds'],
  ] as const)('%s %s without or with a wrong key → 401', async (method, url) => {
    for (const headers of [{}, { 'x-api-key': 'wrong' }]) {
      const res = await mock.app.inject({ method, url, headers, payload: {} });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } });
    }
  });
});

describe('pay page', () => {
  it('creates a payment with a pay URL on the public base', async () => {
    const { providerPaymentId, payUrl } = await createPayment();
    expect(payUrl).toBe(`${env.PUBLIC_URL}/pay/${providerPaymentId}`);
  });

  it('renders three buttons', async () => {
    const { providerPaymentId: id } = await createPayment();
    const res = await mock.app.inject({ method: 'GET', url: `/pay/${id}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    for (const action of ['succeed', 'fail', 'slow']) {
      expect(res.body).toContain(`action="/pay/${id}/${action}"`);
    }
    expect(res.body.match(/<form/g)).toHaveLength(3);
  });

  it('succeed redirects to returnUrl and delivers one signed succeeded webhook', async () => {
    const { providerPaymentId: id } = await createPayment();
    const res = await click(id, 'succeed');
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('http://shop.test/orders/order-1/return');
    await mock.idle();

    expect(received).toHaveLength(1);
    const [event] = payloads();
    expect(event).toMatchObject({
      eventId: `${id}:payment.succeeded`,
      type: 'payment.succeeded',
      providerPaymentId: id,
      orderId: 'order-1',
      amountCents: 499,
    });
    expect(verifyWebhookSignature(env.WEBHOOK_SECRET, received[0]!.rawBody, received[0]!.header)).toBe(true);
  });

  it('decides once: a later click redirects but delivers nothing more', async () => {
    const { providerPaymentId: id } = await createPayment();
    await click(id, 'succeed');
    await mock.idle();
    const res = await click(id, 'fail');
    expect(res.statusCode).toBe(303);
    await mock.idle();
    expect(payloads().map((p) => p.type)).toEqual(['payment.succeeded']);
  });

  it.each(['constructor', 'toString', '__proto__', 'refund'])(
    'an unknown action %j → 404 and leaves the payment undecided',
    async (action) => {
      const { providerPaymentId: id } = await createPayment();
      expect((await click(id, action)).statusCode).toBe(404);
      await mock.idle();
      expect(received).toHaveLength(0);
      await click(id, 'succeed');
      await mock.idle();
      expect(payloads().map((p) => p.type)).toEqual(['payment.succeeded']);
    },
  );

  it('fail delivers a failed webhook', async () => {
    const { providerPaymentId: id } = await createPayment();
    await click(id, 'fail');
    await mock.idle();
    expect(payloads().map((p) => p.type)).toEqual(['payment.failed']);
  });

  it('slow delivers succeeded after SLOW_DELAY_MS', async () => {
    const { providerPaymentId: id } = await createPayment();
    await click(id, 'slow');
    await mock.idle();
    expect(sleeps).toContain(env.SLOW_DELAY_MS);
    expect(payloads().map((p) => p.type)).toEqual(['payment.succeeded']);
  });
});

describe('delivery control', () => {
  it('sends times deliveries with one eventId, in call order', async () => {
    const { providerPaymentId: id } = await createPayment();
    expect((await deliver(id, { type: 'payment.succeeded', times: 3 })).statusCode).toBe(202);
    await mock.idle();
    expect((await deliver(id, { type: 'payment.failed' })).statusCode).toBe(202);
    await mock.idle();

    const events = payloads();
    expect(events.map((p) => p.eventId)).toEqual([
      `${id}:payment.succeeded`,
      `${id}:payment.succeeded`,
      `${id}:payment.succeeded`,
      `${id}:payment.failed`,
    ]);
  });

  it('keeps call order across separate calls without waiting in between', async () => {
    const { providerPaymentId: id } = await createPayment();
    // The receiver answers the first succeeded slowly; a later call must still not overtake it.
    statuses = [500];
    await deliver(id, { type: 'payment.succeeded', times: 3 });
    await deliver(id, { type: 'payment.failed' });
    await mock.idle();
    expect(payloads().map((p) => p.type)).toEqual([
      'payment.succeeded',
      'payment.succeeded',
      'payment.succeeded',
      'payment.succeeded',
      'payment.failed',
    ]);
  });

  it('queues a pay-page delivery and a later control call in order', async () => {
    const { providerPaymentId: id } = await createPayment();
    await click(id, 'slow');
    await deliver(id, { type: 'payment.failed' });
    await mock.idle();
    expect(payloads().map((p) => p.type)).toEqual(['payment.succeeded', 'payment.failed']);
  });

  it('waits delayMs before sending', async () => {
    const { providerPaymentId: id } = await createPayment();
    await deliver(id, { type: 'payment.succeeded', delayMs: 120_000 });
    await mock.idle();
    expect(sleeps[0]).toBe(120_000);
    expect(received).toHaveLength(1);
  });

  it('retries a failing receiver with backoff and re-signs each try', async () => {
    const { providerPaymentId: id } = await createPayment();
    statuses = [500, 503];
    await deliver(id, { type: 'payment.succeeded' });
    await mock.idle();
    expect(received).toHaveLength(3);
    expect(sleeps).toEqual([1000, 2000]);
    const ts = received.map((r) => r.header?.split(',')[0]);
    expect(new Set(ts).size).toBe(3);
    for (const r of received) expect(verifyWebhookSignature(env.WEBHOOK_SECRET, r.rawBody, r.header)).toBe(true);
  });

  it('gives up after 5 tries', async () => {
    const { providerPaymentId: id } = await createPayment();
    statuses = [500, 500, 500, 500, 500, 500, 500];
    await deliver(id, { type: 'payment.succeeded' });
    await mock.idle();
    expect(received).toHaveLength(5);
    expect(sleeps).toEqual([1000, 2000, 4000, 8000]);
  });

  it('retries when the receiver is unreachable', async () => {
    const res = await mock.app.inject({
      method: 'POST',
      url: '/payments',
      headers: key,
      payload: { orderId: 'o', amountCents: 1, returnUrl: 'http://shop.test/r', webhookUrl: 'http://127.0.0.1:1/none' },
    });
    await deliver(res.json().providerPaymentId, { type: 'payment.failed' });
    await mock.idle();
    expect(sleeps).toEqual([1000, 2000, 4000, 8000]);
  });

  it.each([
    { type: 'payment.succeeded', times: 0 },
    { type: 'payment.succeeded', times: 11 },
    { type: 'payment.succeeded', delayMs: -1 },
    { type: 'payment.succeeded', delayMs: 600_001 },
    { type: 'payment.refunded' },
    {},
  ])('rejects body %j with 400 VALIDATION', async (body) => {
    const { providerPaymentId: id } = await createPayment();
    const res = await deliver(id, body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION');
    await mock.idle();
    expect(received).toHaveLength(0);
  });
});

describe('transport errors', () => {
  it('a non-JSON content type → 415 UNSUPPORTED_MEDIA_TYPE', async () => {
    const res = await mock.app.inject({
      method: 'POST',
      url: '/payments',
      headers: { ...key, 'content-type': 'application/xml' },
      payload: '<payment/>',
    });
    expect(res.statusCode).toBe(415);
    expect(res.json().error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('a body over the limit → 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await mock.app.inject({
      method: 'POST',
      url: '/payments',
      headers: { ...key, 'content-type': 'application/json' },
      payload: JSON.stringify({ orderId: 'x'.repeat(2 * 1024 * 1024) }),
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('malformed JSON → 400 VALIDATION', async () => {
    const res = await mock.app.inject({
      method: 'POST',
      url: '/payments',
      headers: { ...key, 'content-type': 'application/json' },
      payload: '{"orderId":',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION');
  });
});

it('GET /health → 200 without a key', async () => {
  const res = await mock.app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ ok: true });
});

describe('create validation', () => {
  it.each([
    {},
    { orderId: 'o', amountCents: 0, returnUrl: 'http://a.test', webhookUrl: 'http://b.test' },
    { orderId: 'o', amountCents: 1, returnUrl: 'not a url', webhookUrl: 'http://b.test' },
    { orderId: 'o', amountCents: 1, returnUrl: 'javascript:alert(1)', webhookUrl: 'http://b.test' },
  ])('rejects %j with 400', async (payload) => {
    const res = await mock.app.inject({ method: 'POST', url: '/payments', headers: key, payload });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION');
  });
});

describe('refunds', () => {
  const refund = (providerPaymentId: string) =>
    mock.app.inject({ method: 'POST', url: '/refunds', headers: key, payload: { providerPaymentId } });

  it('refuses a payment that was never paid: 409 NOT_PAID', async () => {
    const { providerPaymentId: id } = await createPayment();
    const res = await refund(id);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('NOT_PAID');
    await click(id, 'fail');
    expect((await refund(id)).statusCode).toBe(409);
  });

  it.each([
    ['a pay-page succeed', (id: string) => click(id, 'succeed')],
    ['a pay-page slow', (id: string) => click(id, 'slow')],
    ['a delivered succeeded event', (id: string) => deliver(id, { type: 'payment.succeeded' })],
  ])('accepts a payment paid through %s', async (_label, pay) => {
    const { providerPaymentId: id } = await createPayment();
    await pay(id);
    expect((await refund(id)).json()).toEqual({ refunded: true, alreadyRefunded: false });
  });

  it('is idempotent per providerPaymentId', async () => {
    const { providerPaymentId } = await createPayment();
    await click(providerPaymentId, 'succeed');
    const first = await mock.app.inject({ method: 'POST', url: '/refunds', headers: key, payload: { providerPaymentId } });
    const second = await mock.app.inject({ method: 'POST', url: '/refunds', headers: key, payload: { providerPaymentId } });
    expect(first.json()).toEqual({ refunded: true, alreadyRefunded: false });
    expect(second.json()).toEqual({ refunded: true, alreadyRefunded: true });
  });
});

describe('unknown payment', () => {
  it.each([
    ['GET', '/pay/pay_unknown', undefined],
    ['POST', '/pay/pay_unknown/succeed', ''],
    ['POST', '/payments/pay_unknown/deliver', { type: 'payment.succeeded' }],
  ] as const)('%s %s → 404', async (method, url, payload) => {
    const headers =
      payload === '' ? { 'content-type': 'application/x-www-form-urlencoded' } : payload === undefined ? {} : key;
    const res = await mock.app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload }) });
    expect(res.statusCode).toBe(404);
    await mock.idle();
    expect(received).toHaveLength(0);
  });

  it('refund of an unknown payment → 404', async () => {
    const res = await mock.app.inject({
      method: 'POST',
      url: '/refunds',
      headers: key,
      payload: { providerPaymentId: 'pay_unknown' },
    });
    expect(res.statusCode).toBe(404);
  });
});

