import type { OrderView, PurchaseItem } from '@dropvault/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer, createPlayer } from '../helpers/factories.js';
import { checkoutAgain, confirmedPurchase, paidReservation, postWebhook } from '../helpers/webhook.js';

const TTL_MS = 420_000;
const RECEIPT = /^[A-Za-z0-9_-]{22}$/;

describe('orders and my purchases', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const getOrder = (cookie: string, id: string) => http().get(`/orders/${id}`).set('cookie', cookie);
  const purchases = async (cookie: string): Promise<PurchaseItem[]> => {
    const res = await http().get('/me/purchases').set('cookie', cookie);
    expect(res.status).toBe(200);
    return res.body as PurchaseItem[];
  };

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  describe('GET /orders/:id', () => {
    it("another player's order → 404 NOT_FOUND, same body as an unknown id", async () => {
      const { orderId } = await confirmedPurchase(t);
      const b = await createPlayer(t);

      const theirs = await getOrder(b.cookie, orderId);
      const unknown = await getOrder(b.cookie, randomUUID());

      expect(theirs.status).toBe(404);
      expect(theirs.body.error.code).toBe('NOT_FOUND');
      expect(theirs.body).toEqual(unknown.body);
    });

    it('malformed id → 404 NOT_FOUND', async () => {
      const a = await createPlayer(t);
      for (const id of ['not-a-uuid', 'x'.repeat(500)]) {
        const res = await getOrder(a.cookie, id);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
      }
    });

    it("admin → 404 for a player's order (no admin bypass on player routes)", async () => {
      const { orderId } = await confirmedPurchase(t);
      const admin = await createPlayer(t, `admin-${randomUUID()}@dropvault.test`, 'admin');

      expect((await getOrder(admin.cookie, orderId)).status).toBe(404);
    });

    it('own confirmed order → receipt, payments, no gift fields', async () => {
      const { orderId, offerId, buyer } = await confirmedPurchase(t, { qty: 2 });

      const res = await getOrder(buyer.cookie, orderId);

      expect(res.status).toBe(200);
      const o = res.body as OrderView;
      expect(o).toMatchObject({ id: orderId, offerId, status: 'confirmed', qty: 2, isGift: false, serials: null });
      expect(o.receiptId).toMatch(RECEIPT);
      expect(o.confirmedAt).not.toBeNull();
      expect(o.payments).toEqual([{ status: 'succeeded', createdAt: expect.any(String) }]);
      expect(o).not.toHaveProperty('giftRecipientEmail');
      expect(o).not.toHaveProperty('giftFromDisplayName');
    });

    it('numbered order → the sold serials', async () => {
      const { orderId, buyer } = await confirmedPurchase(t, { offer: { stockType: 'numbered', stockTotal: 10 }, serials: [7, 3] });

      expect((await getOrder(buyer.cookie, orderId)).body.serials).toEqual([3, 7]);
    });

    it('gift: buyer sees recipient email and payments, no receipt; recipient sees receipt and sender, no payments', async () => {
      const recipient = await createPlayer(t);
      const { orderId, buyer } = await confirmedPurchase(t, { qty: 1, giftEmail: recipient.email });

      const asBuyer = (await getOrder(buyer.cookie, orderId)).body as OrderView;
      expect(asBuyer).toMatchObject({ isGift: true, giftRecipientEmail: recipient.email });
      expect(asBuyer.payments).toHaveLength(1);
      expect(asBuyer).not.toHaveProperty('receiptId');
      expect(asBuyer).not.toHaveProperty('giftFromDisplayName');

      const res = await getOrder(recipient.cookie, orderId);
      expect(res.status).toBe(200);
      const asRecipient = res.body as OrderView;
      expect(asRecipient).toMatchObject({ isGift: true, giftFromDisplayName: buyer.email.split('@')[0] });
      expect(asRecipient.receiptId).toMatch(RECEIPT);
      expect(asRecipient).not.toHaveProperty('payments');
      expect(asRecipient).not.toHaveProperty('giftRecipientEmail');
    });

    it('buyer sees reservationId and its expiry; gift recipient does not', async () => {
      const recipient = await createPlayer(t);
      const { orderId, buyer, reservationId } = await confirmedPurchase(t, { qty: 1, giftEmail: recipient.email });

      const asBuyer = (await getOrder(buyer.cookie, orderId)).body as OrderView;
      expect(asBuyer.reservationId).toBe(reservationId);
      const held = await http().get(`/reservations/${reservationId}`).set('cookie', buyer.cookie);
      expect(asBuyer.reservationExpiresAt).toBe(held.body.expiresAt);
      const asRecipient = (await getOrder(recipient.cookie, orderId)).body;
      expect(asRecipient).not.toHaveProperty('reservationId');
      expect(asRecipient).not.toHaveProperty('reservationExpiresAt');
    });

    it('recipient → 404 while the gift is still awaiting payment; buyer sees it', async () => {
      const recipient = await createPlayer(t);
      const { orderId, buyer } = await paidReservation(t, { qty: 1, giftEmail: recipient.email });

      expect((await getOrder(recipient.cookie, orderId)).status).toBe(404);
      const asBuyer = await getOrder(buyer.cookie, orderId);
      expect(asBuyer.status).toBe(200);
      expect(asBuyer.body.status).toBe('awaiting_payment');
      expect(asBuyer.body.payments).toEqual([{ status: 'pending', createdAt: expect.any(String) }]);
    });
  });

  describe('GET /me/purchases', () => {
    it("lists only the viewer's confirmed orders, never another player's, never awaiting payment", async () => {
      const a = await createPlayer(t);
      const b = await createPlayer(t);
      const mine = await confirmedPurchase(t, { buyer: a, qty: 1 });
      await confirmedPurchase(t, { buyer: b, qty: 1 });
      await confirmedPurchase(t, { buyer: b, qty: 1 });
      const pending = await paidReservation(t, { buyer: a, qty: 1 });

      const list = await purchases(a.cookie);

      expect(list.map((p) => p.orderId)).toEqual([mine.orderId]);
      expect(list.map((p) => p.orderId)).not.toContain(pending.orderId);
      expect(list[0]).toMatchObject({ status: 'confirmed', qty: 1, gift: null });
      expect(list[0]!.receiptId).toMatch(RECEIPT);
    });

    it("gift: in the recipient's list right after confirm with receipt; in the buyer's as sent without receipt", async () => {
      const recipient = await createPlayer(t);
      const { orderId, buyer } = await confirmedPurchase(t, { qty: 1, giftEmail: recipient.email });

      const got = await purchases(recipient.cookie);
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({
        orderId,
        status: 'confirmed',
        gift: { direction: 'received', fromDisplayName: buyer.email.split('@')[0], claimedAt: null },
      });
      expect(got[0]!.receiptId).toMatch(RECEIPT);

      const sent = await purchases(buyer.cookie);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ orderId, status: 'confirmed', gift: { direction: 'sent', recipientEmail: recipient.email } });
      expect(sent[0]).not.toHaveProperty('receiptId');
    });

    it("refunded gift → absent from the recipient's list, in the buyer's as refunded", async () => {
      const recipient = await createPlayer(t);
      const { offerId, orderId, buyer, payment } = await paidReservation(t, {
        qty: 1,
        giftEmail: recipient.email,
        offer: { stockTotal: 1 },
      });
      t.clock.advance(TTL_MS + 1000);
      const rival = await createPlayer(t);
      const r = await http().post('/reservations').set('cookie', rival.cookie).send({ offerId, qty: 1 });
      expect(r.status).toBe(201);
      expect((await postWebhook(t, await checkoutAgain(t, rival.cookie, r.body.reservationId))).body.outcome).toBe('applied');
      expect((await postWebhook(t, payment)).body.outcome).toBe('late_refunded');

      expect(await purchases(recipient.cookie)).toEqual([]);
      const sent = await purchases(buyer.cookie);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ orderId, status: 'refunded', gift: { direction: 'sent' } });
      expect((await getOrder(recipient.cookie, orderId)).status).toBe(404);
    });

    it("admin → only the admin's own purchases, never players'", async () => {
      await confirmedPurchase(t, { qty: 1 });
      const admin = await createPlayer(t, `admin-${randomUUID()}@dropvault.test`, 'admin');
      expect(await purchases(admin.cookie)).toEqual([]);

      const own = await confirmedPurchase(t, { buyer: admin, qty: 1 });
      expect((await purchases(admin.cookie)).map((p) => p.orderId)).toEqual([own.orderId]);
    });

    it('receipt ids of 100 confirmed orders are unique 22-char base64url', async () => {
      const ids: string[] = [];
      for (let batch = 0; batch < 10; batch++) {
        const done = await Promise.all(
          Array.from({ length: 10 }, async () => {
            const offer = await createOffer(t.db, t.clock.now());
            const { orderId, buyer } = await confirmedPurchase(t, { offerId: offer.id, qty: 1 });
            return (await getOrder(buyer.cookie, orderId)).body.receiptId as string;
          }),
        );
        ids.push(...done);
      }

      expect(ids).toHaveLength(100);
      for (const id of ids) expect(id).toMatch(RECEIPT);
      expect(new Set(ids).size).toBe(100);
    });
  });
});
