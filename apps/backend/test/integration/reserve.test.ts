import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InventoryRepository } from '../../src/inventory/inventory.repository.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer, createPlayer, type OfferOverrides } from '../helpers/factories.js';

const TTL_MS = 420_000;

describe('POST /reservations', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const offer = (o: Partial<OfferOverrides> = {}) => createOffer(t.db, t.clock.now(), o);
  const reserve = (cookie: string, body: object) => http().post('/reservations').set('cookie', cookie).send(body);
  const stock = (offerId: string) => t.app.get(InventoryRepository).stockCounts(t.db, offerId, t.clock.now());
  const count = async (q: ReturnType<typeof sql>) => Number((await t.db.execute<{ n: string }>(q)).rows[0]!.n);
  const unit = async (offerId: string, serial: number) =>
    (
      await t.db.execute<{ status: string; holder_id: string | null }>(
        sql`select status, holder_id from units where offer_id = ${offerId} and serial = ${serial}`,
      )
    ).rows[0]!;

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  it('reserves 3 of 5 pooled units', async () => {
    const { id } = await offer({ stockTotal: 5 });
    const p = await createPlayer(t);
    const before = t.clock.now().getTime();
    const res = await reserve(p.cookie, { offerId: id, qty: 3 });
    const after = t.clock.now().getTime();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ offerId: id, holderIsGift: false, serials: null, qty: 3 });
    const expiresAt = new Date(res.body.expiresAt).getTime();
    expect(expiresAt).toBeGreaterThanOrEqual(before + TTL_MS);
    expect(expiresAt).toBeLessThanOrEqual(after + TTL_MS);
    expect(await stock(id)).toEqual({ available: 2, reserved: 3, sold: 0 });
    expect(await count(sql`select count(*) as n from reservations where offer_id = ${id} and status = 'held'`)).toBe(1);
  });

  it('is all-or-nothing: 3 requested, 2 available → INSUFFICIENT_STOCK, nothing changes', async () => {
    const { id } = await offer({ stockTotal: 5 });
    const other = await createPlayer(t);
    expect((await reserve(other.cookie, { offerId: id, qty: 3 })).status).toBe(201);
    const p = await createPlayer(t);

    const res = await reserve(p.cookie, { offerId: id, qty: 3 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await stock(id)).toEqual({ available: 2, reserved: 3, sold: 0 });
    expect(await count(sql`select count(*) as n from reservations where offer_id = ${id}`)).toBe(1);
  });

  it('answers SOLD_OUT when nothing is available', async () => {
    const { id } = await offer({ stockTotal: 2 });
    const other = await createPlayer(t);
    await reserve(other.cookie, { offerId: id, qty: 2 });
    const res = await reserve((await createPlayer(t)).cookie, { offerId: id, qty: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SOLD_OUT');
  });

  it('answers SERIAL_TAKEN and keeps the free serial free', async () => {
    const { id } = await offer({ stockType: 'numbered', stockTotal: 10 });
    const other = await createPlayer(t);
    expect((await reserve(other.cookie, { offerId: id, serials: [8] })).status).toBe(201);

    const res = await reserve((await createPlayer(t)).cookie, { offerId: id, serials: [7, 8] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SERIAL_TAKEN');
    expect((await unit(id, 7)).status).toBe('free');
  });

  it('answers NOT_OPEN, ENDED and PAUSED with 409', async () => {
    const now = t.clock.now();
    const p = await createPlayer(t);
    const early = await offer({ opensAt: new Date(now.getTime() + 60_000), endsAt: new Date(now.getTime() + 3_600_000) });
    const ended = await offer({ opensAt: new Date(now.getTime() - 3_600_000), endsAt: now });
    const paused = await offer({ pausedAt: now });

    for (const [o, code] of [
      [early, 'NOT_OPEN'],
      [ended, 'ENDED'],
      [paused, 'PAUSED'],
    ] as const) {
      const res = await reserve(p.cookie, { offerId: o.id, qty: 1 });
      expect(res.status, code).toBe(409);
      expect(res.body.error.code).toBe(code);
    }
  });

  it('reads the per-player limit from the offer on every request', async () => {
    const { id } = await offer({ stockTotal: 10, perPlayerLimit: 2 });
    const p = await createPlayer(t);
    expect((await reserve(p.cookie, { offerId: id, qty: 2 })).status).toBe(201);
    const third = await reserve(p.cookie, { offerId: id, qty: 1 });
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('LIMIT_REACHED');

    await t.db.execute(sql`update offers set per_player_limit = 3 where id = ${id}`);
    expect((await reserve(p.cookie, { offerId: id, qty: 1 })).status).toBe(201);
  });

  it('gives lapsed units to another player without a sweeper run', async () => {
    const { id } = await offer({ stockTotal: 3 });
    const a = await createPlayer(t);
    const b = await createPlayer(t);
    expect((await reserve(a.cookie, { offerId: id, qty: 3 })).status).toBe(201);
    t.clock.advance(TTL_MS);

    expect((await reserve(b.cookie, { offerId: id, qty: 3 })).status).toBe(201);
    expect((await unit(id, 1)).holder_id).toBe(b.id);
  });

  it('lets a player reserve again once their own hold lapsed (lapsed holds do not count toward the limit)', async () => {
    const { id } = await offer({ stockTotal: 5, perPlayerLimit: 1 });
    const a = await createPlayer(t);
    expect((await reserve(a.cookie, { offerId: id, qty: 1 })).status).toBe(201);
    t.clock.advance(TTL_MS);
    expect((await reserve(a.cookie, { offerId: id, qty: 1 })).status).toBe(201);
  });

  it('counts gifts against the recipient and hides why a gift is refused', async () => {
    const { id } = await offer({ stockTotal: 10, perPlayerLimit: 2 });
    const buyer = await createPlayer(t);
    const full = await createPlayer(t);
    expect((await reserve(full.cookie, { offerId: id, qty: 2 })).status).toBe(201);

    const atLimit = await reserve(buyer.cookie, { offerId: id, qty: 1, giftEmail: full.email });
    expect(atLimit.status).toBe(409);
    expect(atLimit.body.error.code).toBe('GIFT_NOT_ALLOWED');
    expect(atLimit.body.error.message).toBe(
      'Gift not possible: the recipient is unavailable or already holds the maximum for this drop',
    );
    const unknown = await reserve(buyer.cookie, { offerId: id, qty: 1, giftEmail: 'nobody@dropvault.test' });
    expect(unknown.status).toBe(409);
    expect(unknown.body).toEqual(atLimit.body);

    const recipient = await createPlayer(t);
    const gift = await reserve(buyer.cookie, { offerId: id, qty: 1, giftEmail: recipient.email });
    expect(gift.status).toBe(201);
    expect(gift.body.holderIsGift).toBe(true);
    expect(
      await count(sql`select count(*) as n from units where offer_id = ${id} and holder_id = ${recipient.id}`),
    ).toBe(1);
    // The buyer's own quota is untouched.
    expect((await reserve(buyer.cookie, { offerId: id, qty: 2 })).status).toBe(201);
  });

  it('refuses a gift the same way whether the recipient exists or not (no account or purchase probing)', async () => {
    const now = t.clock.now();
    const buyer = await createPlayer(t);
    const atLimit = await createPlayer(t);
    const gift = (offerId: string, giftEmail: string, qty = 1) => reserve(buyer.cookie, { offerId, qty, giftEmail });
    const same = async (offerId: string, qty: number, code: string) => {
      const known = await gift(offerId, atLimit.email, qty);
      const unknown = await gift(offerId, 'nobody@dropvault.test', qty);
      expect(known.status, code).toBe(409);
      expect(known.body.error.code).toBe(code);
      expect(unknown.body).toEqual(known.body);
    };

    // Ended drop: the drop's state is the answer, not who the recipient is.
    const ended = await offer({ opensAt: new Date(now.getTime() - 3_600_000), endsAt: now });
    await same(ended.id, 1, 'ENDED');

    // Sold out, recipient at limit 2: SOLD_OUT for every qty, so qty cannot count the recipient's units.
    const soldOut = await offer({ stockTotal: 2, perPlayerLimit: 2 });
    expect((await reserve(atLimit.cookie, { offerId: soldOut.id, qty: 2 })).status).toBe(201);
    for (const qty of [1, 2, 3]) await same(soldOut.id, qty, 'SOLD_OUT');

    // Too little stock left for the request: INSUFFICIENT_STOCK for both.
    const low = await offer({ stockTotal: 3, perPlayerLimit: 2 });
    expect((await reserve(atLimit.cookie, { offerId: low.id, qty: 2 })).status).toBe(201);
    await same(low.id, 2, 'INSUFFICIENT_STOCK');
  });

  it('lets an admin reserve', async () => {
    const { id } = await offer();
    const admin = await createPlayer(t, undefined, 'admin');
    expect((await reserve(admin.cookie, { offerId: id, qty: 1 })).status).toBe(201);
  });

  it('rejects malformed serials and qty with 400 VALIDATION and reserves nothing', async () => {
    const numbered = await offer({ stockType: 'numbered', stockTotal: 10 });
    const pooled = await offer({ stockTotal: 10 });
    const p = await createPlayer(t);
    for (const body of [
      { offerId: numbered.id, serials: [0] },
      { offerId: numbered.id, serials: [11] },
      { offerId: numbered.id, serials: [3, 3] },
      { offerId: numbered.id, qty: 0 },
      { offerId: pooled.id, serials: [1] },
    ]) {
      const res = await reserve(p.cookie, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    }
    expect(await count(sql`select count(*) as n from units where holder_id = ${p.id}`)).toBe(0);
  });

  it('refuses a gift to yourself, in any letter case', async () => {
    const { id } = await offer();
    const p = await createPlayer(t);
    for (const giftEmail of [p.email, p.email.toUpperCase()]) {
      const res = await reserve(p.cookie, { offerId: id, qty: 1, giftEmail });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
      expect(res.body.error.message).toContain('use a normal purchase');
    }
    expect(await count(sql`select count(*) as n from units where holder_id = ${p.id}`)).toBe(0);
  });

  it('tells a malformed offerId (400) from an unknown one (404)', async () => {
    const p = await createPlayer(t);
    expect((await reserve(p.cookie, { offerId: 'abc', qty: 1 })).status).toBe(400);
    const res = await reserve(p.cookie, { offerId: randomUUID(), qty: 1 });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('picks the lowest available serials for a numbered qty request', async () => {
    const { id } = await offer({ stockType: 'numbered', stockTotal: 10 });
    const other = await createPlayer(t);
    await reserve(other.cookie, { offerId: id, serials: [1, 2] });
    const p = await createPlayer(t);

    const res = await reserve(p.cookie, { offerId: id, qty: 2 });
    expect(res.status).toBe(201);
    expect(res.body.serials).toEqual([3, 4]);
    expect((await reserve(p.cookie, { offerId: id, qty: 1, serials: [5] })).status).toBe(400);
  });

  it('needs a session', async () => {
    const { id } = await offer();
    expect((await http().post('/reservations').send({ offerId: id, qty: 1 })).status).toBe(401);
  });
});

describe('GET /reservations/:id', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t?.close());

  it('shows the buyer their reservation, hides it from others, and derives expired', async () => {
    const { id } = await createOffer(t.db, t.clock.now(), { title: 'Gem pack', priceCents: 999 });
    const owner = await createPlayer(t);
    const other = await createPlayer(t);
    const created = await http().post('/reservations').set('cookie', owner.cookie).send({ offerId: id, qty: 2 });
    expect(created.status).toBe(201);
    const path = `/reservations/${created.body.reservationId}`;

    const mine = await http().get(path).set('cookie', owner.cookie);
    expect(mine.status).toBe(200);
    expect(mine.body).toEqual({
      ...created.body,
      status: 'held',
      offerTitle: 'Gem pack',
      priceCents: 999,
      orderId: null,
    });

    const theirs = await http().get(path).set('cookie', other.cookie);
    expect(theirs.status).toBe(404);
    expect(theirs.body.error.code).toBe('RESERVATION_NOT_FOUND');
    const malformed = await http().get('/reservations/abc').set('cookie', owner.cookie);
    expect(malformed.status).toBe(404);
    expect(malformed.body.error.code).toBe('RESERVATION_NOT_FOUND');

    t.clock.advance(TTL_MS);
    expect((await http().get(path).set('cookie', owner.cookie)).body.status).toBe('expired');
  });
});
