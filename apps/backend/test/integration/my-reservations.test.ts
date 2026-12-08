import type { MyReservation } from '@dropvault/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer, createPlayer, type OfferOverrides } from '../helpers/factories.js';
import { confirmedPurchase, paidReservation } from '../helpers/webhook.js';

const TTL_MS = 420_000;

describe('GET /me/reservations', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const offer = (o: Partial<OfferOverrides> = {}) => createOffer(t.db, t.clock.now(), { stockTotal: 5, priceCents: 499, ...o });
  const reserve = async (cookie: string, body: Record<string, unknown>) => {
    const res = await http().post('/reservations').set('cookie', cookie).send(body);
    expect(res.status).toBe(201);
    return res.body as { reservationId: string; expiresAt: string };
  };
  const mine = async (cookie: string): Promise<MyReservation[]> => {
    const res = await http().get('/me/reservations').set('cookie', cookie);
    expect(res.status).toBe(200);
    return res.body as MyReservation[];
  };

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  it('lists my held reservation with title, qty, unit price and expiry', async () => {
    const a = await createPlayer(t);
    const { id: offerId } = await offer({ title: 'Gem pack' });
    const r = await reserve(a.cookie, { offerId, qty: 2 });

    expect(await mine(a.cookie)).toEqual([
      {
        reservationId: r.reservationId,
        offerId,
        offerTitle: 'Gem pack',
        qty: 2,
        serials: null,
        priceCents: 499,
        expiresAt: r.expiresAt,
        holderIsGift: false,
        orderId: null,
      },
    ]);
  });

  it("excludes another player's reservation", async () => {
    const a = await createPlayer(t);
    const b = await createPlayer(t);
    await reserve(b.cookie, { offerId: (await offer()).id, qty: 1 });

    expect(await mine(a.cookie)).toEqual([]);
  });

  it('excludes a hold that lapsed on the clock (no sweep)', async () => {
    const a = await createPlayer(t);
    await reserve(a.cookie, { offerId: (await offer()).id, qty: 1 });
    t.clock.advance(TTL_MS + 1);

    expect(await mine(a.cookie)).toEqual([]);
  });

  it('excludes a paid (converted) reservation', async () => {
    const { buyer } = await confirmedPurchase(t, { qty: 1 });

    expect(await mine(buyer.cookie)).toEqual([]);
  });

  it('keeps a held reservation with a pending payment', async () => {
    const { buyer, reservationId, orderId } = await paidReservation(t, { qty: 1 });

    const list = await mine(buyer.cookie);
    expect(list.map((r) => [r.reservationId, r.orderId])).toEqual([[reservationId, orderId]]);
  });

  it('lists a gift under the buyer, not the recipient', async () => {
    const a = await createPlayer(t);
    const b = await createPlayer(t);
    await reserve(a.cookie, { offerId: (await offer()).id, qty: 1, giftEmail: b.email });

    const list = await mine(a.cookie);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ holderIsGift: true, giftRecipientEmail: b.email });
    expect(await mine(b.cookie)).toEqual([]);
  });

  it('numbered → serials, pooled → null; newest first', async () => {
    const a = await createPlayer(t);
    await reserve(a.cookie, { offerId: (await offer()).id, qty: 1 });
    t.clock.advance(1_000);
    await reserve(a.cookie, { offerId: (await offer({ stockType: 'numbered', stockTotal: 10 })).id, serials: [7, 3] });

    const list = await mine(a.cookie);
    expect(list.map((r) => r.serials)).toEqual([[3, 7], null]);
  });

  it('no session → 401', async () => {
    expect((await http().get('/me/reservations')).status).toBe(401);
  });
});
