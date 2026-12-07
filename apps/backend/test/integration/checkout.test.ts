import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer, createPlayer } from '../helpers/factories.js';

const TTL_MS = 420_000;

describe('POST /reservations/:id/checkout', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const checkout = (cookie: string, id: string) => http().post(`/reservations/${id}/checkout`).set('cookie', cookie);
  const count = async (q: ReturnType<typeof sql>) => Number((await t.db.execute<{ n: string }>(q)).rows[0]!.n);

  /** A live pooled offer (price 499) and a player holding `qty` units of it. */
  async function held(qty = 2) {
    const offer = await createOffer(t.db, t.clock.now(), { stockTotal: 5, priceCents: 499 });
    const buyer = await createPlayer(t);
    const res = await http().post('/reservations').set('cookie', buyer.cookie).send({ offerId: offer.id, qty });
    expect(res.status).toBe(201);
    return { offerId: offer.id, buyer, reservationId: res.body.reservationId as string };
  }

  beforeAll(async () => {
    t = await bootTestApp();
  });
  beforeEach(() => {
    t.provider.payments = [];
    t.provider.failCreates = 0;
  });
  afterAll(() => t?.close());

  it('10 parallel checkouts on one reservation → 1 provider payment, all get the same payUrl and orderId', async () => {
    const { buyer, reservationId } = await held(2);

    const results = await Promise.all(Array.from({ length: 10 }, () => checkout(buyer.cookie, reservationId)));

    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect(t.provider.payments).toHaveLength(1);
    const [first] = results;
    for (const r of results) expect(r.body).toEqual(first!.body);
    const { orderId, payUrl } = first!.body as { orderId: string; payUrl: string };
    expect(payUrl).toBe(t.provider.payments[0]!.payUrl);
    expect(t.provider.payments[0]).toMatchObject({
      orderId,
      amountCents: 998,
      returnUrl: `${env.FRONTEND_URL}/orders/${orderId}/return`,
      webhookUrl: `${env.PUBLIC_API_URL}/webhooks/payment`,
    });
    expect(await count(sql`select count(*) as n from orders where reservation_id = ${reservationId} and status = 'awaiting_payment'`)).toBe(1);
    expect(
      await count(sql`select count(*) as n from payments where order_id = ${orderId} and status = 'pending' and amount_cents = 998`),
    ).toBe(1);
  });

  it('another player → 404 RESERVATION_NOT_FOUND, nothing created', async () => {
    const { reservationId } = await held();
    const other = await createPlayer(t);

    const res = await checkout(other.cookie, reservationId);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RESERVATION_NOT_FOUND');
    expect(t.provider.payments).toHaveLength(0);
    expect(await count(sql`select count(*) as n from orders where reservation_id = ${reservationId}`)).toBe(0);
  });

  it('unknown or malformed id → 404 RESERVATION_NOT_FOUND', async () => {
    const p = await createPlayer(t);
    expect((await checkout(p.cookie, randomUUID())).body.error.code).toBe('RESERVATION_NOT_FOUND');
    expect((await checkout(p.cookie, 'not-a-uuid')).status).toBe(404);
  });

  it('anonymous → 401', async () => {
    const { reservationId } = await held();
    expect((await http().post(`/reservations/${reservationId}/checkout`)).status).toBe(401);
  });

  it('after the reservation lapsed → 409 RESERVATION_EXPIRED, no payment at the provider, no order', async () => {
    const { buyer, reservationId } = await held();
    t.clock.advance(TTL_MS);

    const res = await checkout(buyer.cookie, reservationId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('RESERVATION_EXPIRED');
    expect(t.provider.payments).toHaveLength(0);
    expect(await count(sql`select count(*) as n from orders where reservation_id = ${reservationId}`)).toBe(0);
  });

  it('provider down → 500 INTERNAL and no rows; a retry once it is back creates exactly one payment', async () => {
    const { buyer, reservationId } = await held();
    t.provider.failCreates = 1;

    const down = await checkout(buyer.cookie, reservationId);
    expect(down.status).toBe(500);
    expect(down.body.error.code).toBe('INTERNAL');
    expect(await count(sql`select count(*) as n from orders where reservation_id = ${reservationId}`)).toBe(0);

    const ok = await checkout(buyer.cookie, reservationId);
    expect(ok.status).toBe(201);
    expect(t.provider.payments).toHaveLength(1);
    expect(await count(sql`select count(*) as n from payments where order_id = ${ok.body.orderId}`)).toBe(1);
  });

  it('after the payment failed → a new payment for the same order', async () => {
    const { buyer, reservationId } = await held();
    const first = await checkout(buyer.cookie, reservationId);
    await t.db.execute(sql`update payments set status = 'failed' where order_id = ${first.body.orderId}`);

    const second = await checkout(buyer.cookie, reservationId);
    expect(second.status).toBe(201);
    expect(second.body.orderId).toBe(first.body.orderId);
    expect(second.body.payUrl).not.toBe(first.body.payUrl);
    expect(t.provider.payments).toHaveLength(2);
  });

  it('order already confirmed → 409 ALREADY_PAID, no new payment', async () => {
    const { buyer, reservationId } = await held();
    const first = await checkout(buyer.cookie, reservationId);
    await t.db.execute(sql`update orders set status = 'confirmed' where id = ${first.body.orderId}`);

    const res = await checkout(buyer.cookie, reservationId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_PAID');
    expect(t.provider.payments).toHaveLength(1);
  });
});
