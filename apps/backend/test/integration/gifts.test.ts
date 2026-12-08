import type { GiftView, PurchaseItem } from '@dropvault/contracts';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, signSession } from '../../src/auth/token.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createPlayer } from '../helpers/factories.js';
import { confirmedPurchase } from '../helpers/webhook.js';

const HOUR_MS = 3_600_000;
const TTL_MS = 72 * HOUR_MS;
const RECEIPT = /^[A-Za-z0-9_-]{22}$/;

describe('gifts', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const view = (cookie: string, token: string) => http().get(`/gifts/${token}`).set('cookie', cookie);
  const claim = (cookie: string, token: string) => http().post(`/gifts/${token}/claim`).set('cookie', cookie);

  /** A confirmed gift: buyer, recipient (with cookie), order id and the raw claim token. */
  async function gift(qty = 1) {
    const recipient = await createPlayer(t);
    const { orderId, buyer, offerId, giftToken } = await confirmedPurchase(t, { qty, giftEmail: recipient.email });
    return { recipient, buyer, orderId, offerId, token: giftToken! };
  }

  /** Sessions last 12 h: after a 72 h advance a player needs a cookie signed at the new clock time. */
  const fresh = async (p: { id: string; email: string }) =>
    `${SESSION_COOKIE}=${await signSession({ id: p.id, role: 'player', email: p.email }, t.clock.now())}`;

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  afterAll(() => t?.close());

  describe('GET /gifts/:token', () => {
    it('recipient → the gift, unclaimed, expiring 72 h after confirm', async () => {
      const before = t.clock.now().getTime();
      const { recipient, buyer, orderId, token } = await gift(2);
      const after = t.clock.now().getTime();

      const res = await view(recipient.cookie, token);

      expect(res.status).toBe(200);
      const g = res.body as GiftView;
      expect(g).toMatchObject({ orderId, qty: 2, serials: null, fromDisplayName: buyer.email.split('@')[0], claimedAt: null });
      expect(g.offerTitle).toEqual(expect.any(String));
      expect(g.receiptId).toMatch(RECEIPT);
      const expiresAt = Date.parse(g.expiresAt);
      expect(expiresAt).toBeGreaterThanOrEqual(before + TTL_MS);
      expect(expiresAt).toBeLessThanOrEqual(after + TTL_MS);
    });

    it('buyer, a third player, an unknown or malformed token → 404 NOT_FOUND', async () => {
      const { buyer, token } = await gift();
      const third = await createPlayer(t);
      const unknown = 'A'.repeat(43);

      for (const [cookie, tok] of [
        [buyer.cookie, token],
        [third.cookie, token],
        [third.cookie, unknown],
        [third.cookie, 'x'],
        [third.cookie, 'x'.repeat(500)],
      ] as const) {
        const res = await view(cookie, tok);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
      }
    });

    it('admin → 404 on GET and claim (no admin bypass on player routes), gift stays unclaimed', async () => {
      const { orderId, token } = await gift();
      const admin = await createPlayer(t, undefined, 'admin');

      for (const res of [await view(admin.cookie, token), await claim(admin.cookie, token)]) {
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
      }
      const { rows } = await t.db.execute<{ used_at: Date | null }>(sql`select used_at from gift_claims where order_id = ${orderId}`);
      expect(rows[0]!.used_at).toBeNull();
    });

    it('not logged in → 401', async () => {
      const { token } = await gift();
      expect((await http().get(`/gifts/${token}`)).status).toBe(401);
    });
  });

  describe('POST /gifts/:token/claim', () => {
    const usedAt = async (orderId: string) =>
      (await t.db.execute<{ used_at: Date | null }>(sql`select used_at from gift_claims where order_id = ${orderId}`)).rows[0]!.used_at;

    it('wrong logged-in player → 404, the gift stays unclaimed', async () => {
      const { orderId, token } = await gift();
      const other = await createPlayer(t);

      const res = await claim(other.cookie, token);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
      expect(await usedAt(orderId)).toBeNull();
    });

    it('claim → 200 with claimedAt; second claim → 409 GIFT_ALREADY_CLAIMED; GET still 200', async () => {
      const { recipient, orderId, token } = await gift();

      const first = await claim(recipient.cookie, token);
      expect(first.status).toBe(200);
      expect((first.body as GiftView).orderId).toBe(orderId);
      expect(first.body.claimedAt).not.toBeNull();
      expect(Math.abs(Date.parse(first.body.claimedAt) - t.clock.now().getTime())).toBeLessThan(5_000);

      const second = await claim(recipient.cookie, token);
      expect(second.status).toBe(409);
      expect(second.body.error.code).toBe('GIFT_ALREADY_CLAIMED');

      const after = await view(recipient.cookie, token);
      expect(after.status).toBe(200);
      expect(after.body.claimedAt).toBe(first.body.claimedAt);
    });

    it('10 parallel claims → exactly one 200, nine 409', async () => {
      const { recipient, token } = await gift();

      const res = await Promise.all(Array.from({ length: 10 }, () => claim(recipient.cookie, token)));

      expect(res.filter((r) => r.status === 200)).toHaveLength(1);
      const rest = res.filter((r) => r.status !== 200);
      expect(rest).toHaveLength(9);
      for (const r of rest) expect(r.body.error.code).toBe('GIFT_ALREADY_CLAIMED');
    });

    it('after 72 h + 1 s → GET and claim 410 GIFT_EXPIRED; purchase and units stay the recipient’s', async () => {
      const { recipient: r, orderId, token } = await gift();
      t.clock.advance(TTL_MS + 1000);
      const recipient = { ...r, cookie: await fresh(r) };

      const got = await view(recipient.cookie, token);
      expect(got.status).toBe(410);
      expect(got.body.error.code).toBe('GIFT_EXPIRED');
      const claimed = await claim(recipient.cookie, token);
      expect(claimed.status).toBe(410);
      expect(claimed.body.error.code).toBe('GIFT_EXPIRED');

      const list = (await http().get('/me/purchases').set('cookie', recipient.cookie)).body as PurchaseItem[];
      expect(list.find((p) => p.orderId === orderId)?.receiptId).toMatch(RECEIPT);
      const units = await t.db.execute<{ status: string; holder_id: string }>(
        sql`select status, holder_id from units where order_id = ${orderId}`,
      );
      expect(units.rows).toEqual([{ status: 'sold', holder_id: recipient.id }]);
    });

    it('1 ms before expires_at → 200; exactly at expires_at → 410', async () => {
      // Date frozen so the API sees exactly the instants set here; both gifts share one expires_at.
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
      const early = await gift();
      const late = await gift();
      const { rows } = await t.db.execute<{ expires_at: Date }>(
        sql`select distinct expires_at from gift_claims where order_id in (${early.orderId}, ${late.orderId})`,
      );
      expect(rows).toHaveLength(1);
      const expiresAt = new Date(rows[0]!.expires_at).getTime();

      t.clock.advance(expiresAt - 1 - t.clock.now().getTime());
      expect((await claim(await fresh(early.recipient), early.token)).status).toBe(200);

      t.clock.advance(1);
      const res = await claim(await fresh(late.recipient), late.token);
      expect(res.status).toBe(410);
      expect(res.body.error.code).toBe('GIFT_EXPIRED');
    });

    it('a gift whose order is no longer confirmed → GET and claim 404, nothing claimed', async () => {
      const { recipient, orderId, token } = await gift();
      await t.db.execute(sql`update orders set status = 'refunded' where id = ${orderId}`);

      expect((await view(recipient.cookie, token)).status).toBe(404);
      expect((await claim(recipient.cookie, token)).status).toBe(404);
      expect(await usedAt(orderId)).toBeNull();
    });

    it('claimed, then 72 h + 1 s → GET still 200 (the receipt stays readable)', async () => {
      const { recipient, token } = await gift();
      expect((await claim(recipient.cookie, token)).status).toBe(200);
      t.clock.advance(TTL_MS + 1000);

      const res = await view(await fresh(recipient), token);
      expect(res.status).toBe(200);
      expect(res.body.claimedAt).not.toBeNull();
    });

    it("after claim, the recipient's purchase shows claimedAt", async () => {
      const { recipient, orderId, token } = await gift();
      const claimed = await claim(recipient.cookie, token);

      const list = (await http().get('/me/purchases').set('cookie', recipient.cookie)).body as PurchaseItem[];
      const item = list.find((p) => p.orderId === orderId)!;
      expect(item.gift).toEqual({ direction: 'received', fromDisplayName: expect.any(String), claimedAt: claimed.body.claimedAt });
    });
  });
});
