import type { AdminOrderDetail, AdminOrderPage } from '@dropvault/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer, createPlayer } from '../helpers/factories.js';
import { confirmedPurchase, paidReservation, postWebhook } from '../helpers/webhook.js';

describe('admin order history', () => {
  let t: TestApp;
  let admin: { cookie: string };
  const http = () => request(t.app.getHttpServer());
  const list = async (query: string): Promise<AdminOrderPage> => {
    const res = await http().get(`/admin/orders${query}`).set('cookie', admin.cookie);
    expect(res.status).toBe(200);
    return res.body as AdminOrderPage;
  };
  const detail = async (id: string): Promise<AdminOrderDetail> => {
    const res = await http().get(`/admin/orders/${id}`).set('cookie', admin.cookie);
    expect(res.status).toBe(200);
    return res.body as AdminOrderDetail;
  };

  beforeAll(async () => {
    t = await bootTestApp();
    admin = await createPlayer(t, `admin-${randomUUID()}@dropvault.test`, 'admin');
  });
  afterAll(() => t?.close());

  it('detail lists the 4 webhook events of ×3 succeeded + failed in order', async () => {
    const { orderId, payment } = await paidReservation(t, { qty: 2 });
    for (const type of ['payment.succeeded', 'payment.succeeded', 'payment.succeeded', 'payment.failed'] as const) {
      expect((await postWebhook(t, payment, type)).status).toBe(200);
    }

    const d = await detail(orderId);

    expect(d.status).toBe('confirmed');
    expect(d.paymentStatus).toBe('succeeded');
    expect(d.receiptId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(d.confirmedAt).not.toBeNull();
    expect(d.webhookEvents.map((e) => e.outcome)).toEqual(['applied', 'duplicate', 'duplicate', 'ignored_terminal']);
    expect(d.webhookEvents.map((e) => e.eventId !== null)).toEqual([true, false, false, true]);
    expect(d.webhookEvents.map((e) => e.type)).toEqual(['payment.succeeded', 'payment.succeeded', 'payment.succeeded', 'payment.failed']);
    expect(d.webhookEvents.every((e) => e.signatureValid)).toBe(true);
    expect(d.payments).toHaveLength(1);
    expect(d.payments[0]).toMatchObject({ providerPaymentId: payment.providerPaymentId, status: 'succeeded', amountCents: payment.amountCents });
    expect(d.payments[0]!.settledAt).not.toBeNull();
  });

  it('list filters by offerId and status, newest first', async () => {
    const offerA = (await createOffer(t.db, t.clock.now(), { stockTotal: 10, title: 'Offer A' })).id;
    const offerB = (await createOffer(t.db, t.clock.now(), { stockTotal: 10 })).id;
    const confirmed = await confirmedPurchase(t, { offerId: offerA, qty: 1 });
    t.clock.advance(1000);
    const second = await paidReservation(t, { offerId: offerA, qty: 1 });
    t.clock.advance(1000);
    const third = await paidReservation(t, { offerId: offerA, qty: 1 });
    await paidReservation(t, { offerId: offerB, qty: 1 });

    const all = await list(`?offerId=${offerA}`);
    expect(all.total).toBe(3);
    expect(all.page).toBe(1);
    expect(all.pageSize).toBe(50);
    expect(all.items.map((o) => o.id)).toEqual([third.orderId, second.orderId, confirmed.orderId]);
    expect(all.items.map((o) => o.paymentStatus)).toEqual(['pending', 'pending', 'succeeded']);

    const onlyConfirmed = await list(`?offerId=${offerA}&status=confirmed`);
    expect(onlyConfirmed.total).toBe(1);
    expect(onlyConfirmed.items[0]).toMatchObject({
      id: confirmed.orderId,
      offerId: offerA,
      offerTitle: 'Offer A',
      buyerEmail: confirmed.buyer.email,
      holderEmail: confirmed.buyer.email,
      qty: 1,
      status: 'confirmed',
    });
  });

  it('gift shows buyer and holder emails; numbered shows serials, pooled null', async () => {
    const recipient = await createPlayer(t);
    const gift = await confirmedPurchase(t, { qty: 1, giftEmail: recipient.email });
    const numbered = await paidReservation(t, { offer: { stockType: 'numbered', stockTotal: 10 }, serials: [7, 3] });

    const g = await detail(gift.orderId);
    expect(g.buyerEmail).toBe(gift.buyer.email);
    expect(g.holderEmail).toBe(recipient.email);
    expect(g.serials).toBeNull();
    expect((await detail(numbered.orderId)).serials).toEqual([3, 7]);
  });

  it('page past the end → empty items with the total', async () => {
    const offerId = (await createOffer(t.db, t.clock.now(), { stockTotal: 5 })).id;
    await paidReservation(t, { offerId, qty: 1 });

    const page = await list(`?offerId=${offerId}&page=2`);

    expect(page).toEqual({ items: [], total: 1, page: 2, pageSize: 50 });
  });

  it('bad query → 400 VALIDATION', async () => {
    for (const q of ['?page=0', '?status=bogus', '?offerId=x', '?page=abc', '?extra=1']) {
      const res = await http().get(`/admin/orders${q}`).set('cookie', admin.cookie);
      expect(res.status, q).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    }
  });

  it('malformed or unknown id → 404 NOT_FOUND', async () => {
    for (const id of ['not-a-uuid', randomUUID()]) {
      const res = await http().get(`/admin/orders/${id}`).set('cookie', admin.cookie);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });

  it('player → 403, anonymous → 401 on both routes', async () => {
    const { orderId, buyer } = await paidReservation(t, { qty: 1 });
    for (const path of ['/admin/orders', `/admin/orders/${orderId}`]) {
      expect((await http().get(path).set('cookie', buyer.cookie)).status).toBe(403);
      expect((await http().get(path)).status).toBe(401);
    }
  });
});
