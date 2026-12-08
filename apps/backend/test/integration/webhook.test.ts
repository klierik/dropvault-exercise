import { signWebhook } from '@dropvault/contracts/server';
import { Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../src/config/env.js';
import { sha256Hex } from '../../src/common/ids.js';
import { RefundService } from '../../src/payments/refund.service.js';
import { InventoryRepository } from '../../src/inventory/inventory.repository.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer, createPlayer } from '../helpers/factories.js';
import request from 'supertest';
import { checkoutAgain, paidReservation, postWebhook, webhookBody } from '../helpers/webhook.js';

const TTL_MS = 420_000;

describe('POST /webhooks/payment', () => {
  let t: TestApp;
  const rows = async <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await t.db.execute<T>(q)).rows;
  const one = async <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await rows<T>(q))[0]!;
  const stock = (offerId: string) => t.app.get(InventoryRepository).stockCounts(t.db, offerId, t.clock.now());
  const payment = (pid: string) => one<{ status: string }>(sql`select status from payments where provider_payment_id = ${pid}`);
  const order = (id: string) =>
    one<{ status: string; receipt_id: string | null; confirmed_at: Date | null }>(
      sql`select status, receipt_id, confirmed_at from orders where id = ${id}`,
    );
  const events = (pid: string) =>
    rows<{ outcome: string; event_id: string | null; signature_valid: boolean }>(
      sql`select outcome, event_id, signature_valid from webhook_events
          where provider_payment_id = ${pid} or payload->>'providerPaymentId' = ${pid} order by id`,
    );

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterEach(() => {
    t.provider.failRefunds = 0;
    t.provider.holdRefunds = null;
    vi.restoreAllMocks();
  });
  afterAll(() => t?.close());

  it('succeeded ×3 then failed → applied, duplicate, duplicate, ignored_terminal; one confirmed order', async () => {
    const { offerId, reservationId, orderId, payment: p } = await paidReservation(t, { qty: 2 });

    const outcomes = [];
    for (const type of ['payment.succeeded', 'payment.succeeded', 'payment.succeeded', 'payment.failed'] as const) {
      const res = await postWebhook(t, p, type);
      expect(res.status).toBe(200);
      outcomes.push(res.body.outcome);
    }

    expect(outcomes).toEqual(['applied', 'duplicate', 'duplicate', 'ignored_terminal']);
    const o = await order(orderId);
    expect(o.status).toBe('confirmed');
    expect(o.receipt_id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(o.confirmed_at).not.toBeNull();
    expect((await payment(p.providerPaymentId)).status).toBe('succeeded');
    expect((await one<{ status: string }>(sql`select status from reservations where id = ${reservationId}`)).status).toBe('converted');
    expect(await stock(offerId)).toEqual({ available: 3, reserved: 0, sold: 2 });
    const ev = await events(p.providerPaymentId);
    expect(ev.map((e) => e.outcome)).toEqual(['applied', 'duplicate', 'duplicate', 'ignored_terminal']);
    expect(ev.map((e) => e.event_id !== null)).toEqual([true, false, false, true]);
  });

  it('5 parallel identical succeeded → exactly 1 applied, 4 duplicate', async () => {
    const { offerId, payment: p } = await paidReservation(t, { qty: 2 });
    const body = webhookBody(t, p, 'payment.succeeded');

    const results = await Promise.all(Array.from({ length: 5 }, () => postWebhook(t, p, 'payment.succeeded', { body })));

    expect(results.map((r) => r.status)).toEqual(Array(5).fill(200));
    expect(results.map((r) => r.body.outcome).sort()).toEqual(['applied', 'duplicate', 'duplicate', 'duplicate', 'duplicate']);
    expect((await stock(offerId)).sold).toBe(2);
  });

  it('unsigned or tampered → 401, payment stays pending, rejected rows claim no event id', async () => {
    const { orderId, payment: p } = await paidReservation(t);
    const body = webhookBody(t, p, 'payment.succeeded');

    const unsigned = await postWebhook(t, p, 'payment.succeeded', { signature: null });
    const tampered = await postWebhook(t, p, 'payment.succeeded', {
      body: body.replace(`"amountCents":${p.amountCents}`, '"amountCents":1'),
      signature: signWebhook(env.WEBHOOK_SECRET, body, 1),
    });

    expect(unsigned.status).toBe(401);
    expect(unsigned.body.error.code).toBe('UNAUTHENTICATED');
    expect(tampered.status).toBe(401);
    expect((await payment(p.providerPaymentId)).status).toBe('pending');
    expect((await order(orderId)).status).toBe('awaiting_payment');
    const ev = await events(p.providerPaymentId);
    expect(ev).toEqual([
      { outcome: 'rejected', event_id: null, signature_valid: false },
      { outcome: 'rejected', event_id: null, signature_valid: false },
    ]);

    // The real event still applies: the forged ones did not claim its id.
    expect((await postWebhook(t, p)).body.outcome).toBe('applied');
  });

  it('signed but malformed → 400 VALIDATION; schema failures leave a rejected row, nothing else changes', async () => {
    const { payment: p } = await paidReservation(t);

    const notJson = await postWebhook(t, p, 'payment.succeeded', { body: '{"eventId":' });
    expect(notJson.status).toBe(400);
    expect(notJson.body.error.code).toBe('VALIDATION');

    const noEventId = JSON.parse(webhookBody(t, p, 'payment.succeeded')) as Record<string, unknown>;
    delete noEventId.eventId;
    const bad = await postWebhook(t, p, 'payment.succeeded', { body: JSON.stringify(noEventId) });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION');

    expect(await events(p.providerPaymentId)).toEqual([{ outcome: 'rejected', event_id: null, signature_valid: true }]);
    expect((await payment(p.providerPaymentId)).status).toBe('pending');
  });

  it('signed event that disagrees with the payment row, or an unknown payment → 200 ignored_terminal', async () => {
    const { payment: p } = await paidReservation(t);

    const wrongAmount = await postWebhook(t, { ...p, amountCents: p.amountCents + 1 });
    expect(wrongAmount.status).toBe(200);
    expect(wrongAmount.body.outcome).toBe('ignored_terminal');
    expect((await payment(p.providerPaymentId)).status).toBe('pending');

    const unknown = await postWebhook(t, { ...p, providerPaymentId: 'pay_nobody' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.outcome).toBe('ignored_terminal');
  });

  it('failed then succeeded (on time) → applied, applied; order confirmed', async () => {
    const { orderId, payment: p } = await paidReservation(t);
    expect((await postWebhook(t, p, 'payment.failed')).body.outcome).toBe('applied');
    expect((await payment(p.providerPaymentId)).status).toBe('failed');
    expect((await order(orderId)).status).toBe('awaiting_payment');

    expect((await postWebhook(t, p, 'payment.succeeded')).body.outcome).toBe('applied');
    expect((await order(orderId)).status).toBe('confirmed');
    expect((await payment(p.providerPaymentId)).status).toBe('succeeded');
  });

  it('failed after the reservation lapsed → order failed', async () => {
    const { orderId, payment: p } = await paidReservation(t);
    t.clock.advance(TTL_MS + 1000);

    expect((await postWebhook(t, p, 'payment.failed')).body.outcome).toBe('applied');
    expect((await order(orderId)).status).toBe('failed');
  });

  it('a second payment of a confirmed order succeeds → duplicate_payment_refunded, no extra units', async () => {
    const { offerId, buyer, reservationId, orderId, payment: first } = await paidReservation(t, { qty: 2 });
    await postWebhook(t, first, 'payment.failed');
    const second = await checkoutAgain(t, buyer.cookie, reservationId);
    expect((await postWebhook(t, second)).body.outcome).toBe('applied');

    const res = await postWebhook(t, first, 'payment.succeeded');

    expect(res.body.outcome).toBe('duplicate_payment_refunded');
    expect((await order(orderId)).status).toBe('confirmed');
    expect((await payment(first.providerPaymentId)).status).toBe('refunded');
    expect(t.provider.refunds).toEqual([first.providerPaymentId]);
    expect((await stock(offerId)).sold).toBe(2);
  });

  it('a checkout holding the reservation lock does not deadlock with the confirming webhook', async () => {
    const { reservationId, orderId, payment: p } = await paidReservation(t, { qty: 1 });
    const lockWaiters = async () =>
      Number(
        (await one<{ n: string }>(sql`select count(*) as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`)).n,
      );

    let webhook: Promise<request.Response> | undefined;
    // Same lock order as checkout: the reservation row, then the order row.
    await t.db.transaction(async (tx) => {
      await tx.execute(sql`select id from reservations where id = ${reservationId} for update`);
      webhook = postWebhook(t, p).then((r) => r);
      for (let i = 0; i < 500 && (await lockWaiters()) === 0; i++) await new Promise((r) => setTimeout(r, 10));
      await tx.execute(sql`select id from orders where id = ${orderId} for update`);
    });

    const res = await webhook!;
    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe('applied');
    expect((await order(orderId)).status).toBe('confirmed');
  });

  it('gift confirm → one gift_claims row for the recipient; only the token hash is stored', async () => {
    const log = vi.spyOn(Logger.prototype, 'log');
    const recipient = await createPlayer(t);
    const { orderId, payment: p } = await paidReservation(t, { qty: 1, giftEmail: recipient.email });

    const before = t.clock.now().getTime();
    expect((await postWebhook(t, p)).body.outcome).toBe('applied');
    const after = t.clock.now().getTime();

    const claims = await rows<{ recipient_id: string; token_hash: string; expires_at: Date; used_at: Date | null }>(
      sql`select recipient_id, token_hash, expires_at, used_at from gift_claims where order_id = ${orderId}`,
    );
    expect(claims).toHaveLength(1);
    const claim = claims[0]!;
    expect(claim.recipient_id).toBe(recipient.id);
    expect(claim.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(claim.used_at).toBeNull();
    const expiresAt = new Date(claim.expires_at).getTime();
    expect(expiresAt).toBeGreaterThanOrEqual(before + 72 * 3_600_000);
    expect(expiresAt).toBeLessThanOrEqual(after + 72 * 3_600_000);

    const line = log.mock.calls.map((c) => String(c[0])).find((m) => m.startsWith('GIFT_CLAIM_LINK '));
    const token = line!.split('/gift/')[1]!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(claim.token_hash).not.toBe(token);
    expect(sha256Hex(token)).toBe(claim.token_hash);
  });

  describe('late payment (reservation lapsed before succeeded)', () => {
    const lapse = () => t.clock.advance(TTL_MS + 1000);
    /** Another player reserves (and optionally pays for) units of the same offer. */
    async function rival(offerId: string, body: { qty?: number; serials?: number[] }, pay = false) {
      const b = await createPlayer(t);
      const res = await request(t.app.getHttpServer())
        .post('/reservations')
        .set('cookie', b.cookie)
        .send({ offerId, ...body });
      expect(res.status).toBe(201);
      if (pay) {
        const p = await checkoutAgain(t, b.cookie, res.body.reservationId);
        expect((await postWebhook(t, p)).body.outcome).toBe('applied');
      }
      return res.body.reservationId as string;
    }
    const refundsOf = (pid: string) => t.provider.refunds.filter((r) => r === pid).length;

    it('units untouched → applied, order confirmed', async () => {
      const { offerId, orderId, payment: p } = await paidReservation(t, { qty: 2 });
      lapse();

      expect((await postWebhook(t, p)).body.outcome).toBe('applied');
      expect((await order(orderId)).status).toBe('confirmed');
      expect((await stock(offerId)).sold).toBe(2);
    });

    it('pooled, units taken but stock left → late_fulfilled; the rival keeps its units', async () => {
      const { offerId, orderId, payment: p } = await paidReservation(t, { qty: 2 });
      lapse();
      const rivalRid = await rival(offerId, { qty: 2 });

      expect((await postWebhook(t, p)).body.outcome).toBe('late_fulfilled');

      expect((await order(orderId)).status).toBe('confirmed');
      const sold = await rows<{ n: number }>(sql`select count(*)::int as n from units where order_id = ${orderId} and status = 'sold'`);
      expect(sold[0]!.n).toBe(2);
      const rivals = await rows<{ status: string }>(sql`select status from units where reservation_id = ${rivalRid}`);
      expect(rivals.map((u) => u.status)).toEqual(['reserved', 'reserved']);
      expect(await stock(offerId)).toEqual({ available: 1, reserved: 2, sold: 2 });
    });

    it('last unit sold to someone else → late_refunded, refunded once, sold count unchanged', async () => {
      const { offerId, orderId, payment: p } = await paidReservation(t, { qty: 1, offer: { stockTotal: 1 } });
      lapse();
      await rival(offerId, { qty: 1 }, true);

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');

      expect((await order(orderId)).status).toBe('refunded');
      expect((await payment(p.providerPaymentId)).status).toBe('refunded');
      expect(refundsOf(p.providerPaymentId)).toBe(1);
      expect(await stock(offerId)).toEqual({ available: 0, reserved: 0, sold: 1 });
    });

    it('numbered, serial taken → late_refunded even though other serials are free', async () => {
      const { offerId, orderId, payment: p } = await paidReservation(t, { serials: [3], offer: { stockType: 'numbered' } });
      lapse();
      await rival(offerId, { serials: [3] });

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');
      expect((await order(orderId)).status).toBe('refunded');
      expect((await stock(offerId)).sold).toBe(0);
    });

    it('after ends_at → late_refunded although a unit is free', async () => {
      const endsAt = new Date(t.clock.now().getTime() + TTL_MS + 60_000);
      const { offerId, orderId, payment: p } = await paidReservation(t, { qty: 2, offer: { stockTotal: 3, endsAt } });
      lapse();
      await rival(offerId, { qty: 2 });
      t.clock.advance(120_000);

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');
      expect((await order(orderId)).status).toBe('refunded');
    });

    it('while paused → late_refunded although a unit is free', async () => {
      const { offerId, orderId, payment: p } = await paidReservation(t, { qty: 2, offer: { stockTotal: 3 } });
      lapse();
      await rival(offerId, { qty: 2 });
      await t.db.execute(sql`update offers set paused_at = ${t.clock.now()} where id = ${offerId}`);

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');
      expect((await order(orderId)).status).toBe('refunded');
    });

    it('numbered: a late payment never takes a player past the limit (units untouched, limit used by a newer hold)', async () => {
      const buyer = await createPlayer(t);
      const { offerId, orderId, payment: p } = await paidReservation(t, {
        buyer,
        serials: [1, 2],
        offer: { stockType: 'numbered', stockTotal: 10, perPlayerLimit: 2 },
      });
      lapse();
      await paidReservation(t, { buyer, offerId, serials: [5, 6] }).then(async (r) =>
        expect((await postWebhook(t, r.payment)).body.outcome).toBe('applied'),
      );

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');
      expect((await order(orderId)).status).toBe('refunded');
      const owned = await one<{ n: number }>(
        sql`select count(*)::int as n from units where offer_id = ${offerId} and holder_id = ${buyer.id} and status = 'sold'`,
      );
      expect(owned.n).toBe(2);
    });

    it('pooled: a late payment never takes a player past the limit', async () => {
      const buyer = await createPlayer(t);
      const { id: offerId } = await createOffer(t.db, t.clock.now(), { stockTotal: 10, perPlayerLimit: 2 });
      await rival(offerId, { qty: 2 }); // serials 1–2, so A's first hold is 3–4 and stays tagged after the lapse
      const { payment: p } = await paidReservation(t, { buyer, offerId, qty: 2 });
      lapse();
      const second = await paidReservation(t, { buyer, offerId, qty: 2 });
      expect((await postWebhook(t, second.payment)).body.outcome).toBe('applied');

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');
      expect((await stock(offerId)).sold).toBe(2);
    });

    it('units untouched but the drop is paused → late_refunded (the kill switch stops late sales too)', async () => {
      const { offerId, orderId, payment: p } = await paidReservation(t, { qty: 2 });
      lapse();
      await t.db.execute(sql`update offers set paused_at = ${t.clock.now()} where id = ${offerId}`);

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');
      expect((await order(orderId)).status).toBe('refunded');
      expect((await stock(offerId)).sold).toBe(0);
    });

    it('units untouched but the drop has ended → late_refunded', async () => {
      const endsAt = new Date(t.clock.now().getTime() + TTL_MS + 60_000);
      const { offerId, payment: p } = await paidReservation(t, { qty: 1, offer: { endsAt } });
      t.clock.advance(TTL_MS + 120_000);

      expect((await postWebhook(t, p)).body.outcome).toBe('late_refunded');
      expect((await stock(offerId)).sold).toBe(0);
    });

    it('a refunded order stays refunded: a later successful payment of it is refunded too', async () => {
      const { offerId, buyer, reservationId, orderId, payment: first } = await paidReservation(t, {
        qty: 1,
        offer: { stockTotal: 1 },
      });
      await postWebhook(t, first, 'payment.failed');
      const second = await checkoutAgain(t, buyer.cookie, reservationId);
      lapse();
      await rival(offerId, { qty: 1 });
      expect((await postWebhook(t, first)).body.outcome).toBe('late_refunded');
      lapse(); // the rival's hold lapses too: a unit is free again

      expect((await postWebhook(t, second)).body.outcome).toBe('late_refunded');
      expect((await order(orderId)).status).toBe('refunded');
      expect((await payment(second.providerPaymentId)).status).toBe('refunded');
      expect((await stock(offerId)).sold).toBe(0);
    });

    it('the webhook answers before the provider refund completes; the refund then finishes in the background', async () => {
      const { offerId, payment: p } = await paidReservation(t, { qty: 1, offer: { stockTotal: 1 } });
      lapse();
      await rival(offerId, { qty: 1 }, true);
      let release!: () => void;
      t.provider.holdRefunds = new Promise((r) => (release = r));

      const res = await postWebhook(t, p, 'payment.succeeded', { settle: false });
      expect(res.status).toBe(200);
      expect(res.body.outcome).toBe('late_refunded');
      expect((await payment(p.providerPaymentId)).status).toBe('refund_pending');

      release();
      await t.app.get(RefundService).drain();
      expect((await payment(p.providerPaymentId)).status).toBe('refunded');
      expect(refundsOf(p.providerPaymentId)).toBe(1);
    });

    it('refund provider down → still 200 late_refunded, refund_pending; a later flush refunds exactly once', async () => {
      const { offerId, payment: p } = await paidReservation(t, { qty: 1, offer: { stockTotal: 1 } });
      lapse();
      await rival(offerId, { qty: 1 }, true);
      t.provider.failRefunds = 1;

      const res = await postWebhook(t, p);
      expect(res.status).toBe(200);
      expect(res.body.outcome).toBe('late_refunded');
      expect((await payment(p.providerPaymentId)).status).toBe('refund_pending');

      const refunds = t.app.get(RefundService);
      expect(await refunds.flushPending()).toBe(1);
      expect(await refunds.flushPending()).toBe(0);
      expect((await payment(p.providerPaymentId)).status).toBe('refunded');
      expect(refundsOf(p.providerPaymentId)).toBe(1);
    });
  });
});
