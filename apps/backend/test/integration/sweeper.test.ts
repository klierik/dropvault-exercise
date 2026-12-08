import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SweeperRepository } from '../../src/sweeper/sweeper.repository.js';
import { SweeperService } from '../../src/sweeper/sweeper.service.js';
import { bootTestApp, type TestApp } from '../helpers/app.js';
import { createOffer } from '../helpers/factories.js';
import { confirmedPurchase, paidReservation, postWebhook } from '../helpers/webhook.js';

const TTL_MS = 420_000;
const ZERO = { expiredReservations: 0, releasedUnits: 0, refunded: 0 };

describe('sweeper', () => {
  let t: TestApp;
  let sweeper: SweeperService;

  const one = async <T>(q: ReturnType<typeof sql>): Promise<T> => (await t.db.execute(q)).rows[0] as T;
  const units = async (offerId: string) =>
    (
      await t.db.execute<{ serial: number; status: string; holder_id: string | null; reservation_id: string | null; reserved_until: Date | null; order_id: string | null }>(
        sql`select serial, status, holder_id, reservation_id, reserved_until, order_id from units where offer_id = ${offerId} order by serial`,
      )
    ).rows;
  const status = async (table: 'orders' | 'reservations', id: string) =>
    (await one<{ status: string }>(sql`select status from ${sql.raw(table)} where id = ${id}`)).status;

  beforeAll(async () => {
    t = await bootTestApp();
    sweeper = t.app.get(SweeperService);
  });
  afterEach(() => {
    t.provider.failRefunds = 0;
    t.provider.holdRefunds = null;
    vi.restoreAllMocks();
  });
  afterAll(() => t?.close());

  it('after the TTL frees held units, expires reservation and order, leaves sold units', async () => {
    const offerId = (await createOffer(t.db, t.clock.now(), { stockTotal: 5 })).id;
    const sold = await confirmedPurchase(t, { offerId, qty: 2 });
    const unpaid = await paidReservation(t, { offerId, qty: 2 });
    const before = (await units(offerId)).filter((u) => u.status === 'sold');
    await sweeper.runOnce(); // drain whatever earlier tests left
    t.clock.advance(TTL_MS);

    expect(await sweeper.runOnce()).toEqual({ expiredReservations: 1, releasedUnits: 2, refunded: 0 });

    expect(await status('orders', unpaid.orderId)).toBe('expired');
    expect(await status('reservations', unpaid.reservationId)).toBe('expired');
    expect(await status('orders', sold.orderId)).toBe('confirmed');
    expect(await status('reservations', sold.reservationId)).toBe('converted');
    const after = await units(offerId);
    expect(after.filter((u) => u.status === 'sold')).toEqual(before);
    expect(after.filter((u) => u.status !== 'sold')).toHaveLength(3);
    for (const u of after.filter((x) => x.status !== 'sold')) {
      expect(u).toMatchObject({ status: 'free', holder_id: null, reservation_id: null, reserved_until: null, order_id: null });
    }
  });

  it('a reservation without checkout → expired', async () => {
    await sweeper.runOnce();
    const { reservationId } = await paidReservation(t, { qty: 1 });
    await t.db.execute(sql`delete from payments where order_id in (select id from orders where reservation_id = ${reservationId})`);
    await t.db.execute(sql`delete from orders where reservation_id = ${reservationId}`);
    t.clock.advance(TTL_MS);

    expect(await sweeper.runOnce()).toEqual({ expiredReservations: 1, releasedUnits: 1, refunded: 0 });
    expect(await status('reservations', reservationId)).toBe('expired');
  });

  it('a hold 1 s before its expiry is untouched; a second run finds nothing', async () => {
    await sweeper.runOnce();
    const { reservationId, orderId } = await paidReservation(t, { qty: 1 });
    // ControllableClock is wall time + offset, so a margin of real milliseconds would already be spent.
    t.clock.advance(TTL_MS - 1000);

    expect(await sweeper.runOnce()).toEqual(ZERO);
    expect(await status('reservations', reservationId)).toBe('held');
    expect(await status('orders', orderId)).toBe('awaiting_payment');

    t.clock.advance(1000);
    expect((await sweeper.runOnce()).expiredReservations).toBe(1);
    expect(await sweeper.runOnce()).toEqual(ZERO);
  });

  it('skips a reservation another transaction holds locked (a confirming webhook)', async () => {
    await sweeper.runOnce();
    const { reservationId, offerId } = await paidReservation(t, { qty: 2 });
    t.clock.advance(TTL_MS);

    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = t.db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from reservations where id = ${reservationId} for update`);
      locked();
      await released;
    });
    await isLocked;

    try {
      expect(await sweeper.runOnce()).toEqual(ZERO);
      expect((await units(offerId)).filter((u) => u.status === 'reserved')).toHaveLength(2);
    } finally {
      release();
      await holder;
    }
    expect(await sweeper.runOnce()).toEqual({ expiredReservations: 1, releasedUnits: 2, refunded: 0 });
  });

  it('a late succeeded webhook after the sweep still confirms the expired order', async () => {
    await sweeper.runOnce();
    const { offerId, orderId, payment } = await paidReservation(t, { qty: 2, offer: { stockTotal: 5 } });
    t.clock.advance(TTL_MS);
    await sweeper.runOnce();
    expect(await status('orders', orderId)).toBe('expired');

    const res = await postWebhook(t, payment);

    expect(res.status).toBe(200);
    // The sweep untagged its units, so even the same serials count as re-reserved.
    expect(res.body.outcome).toBe('late_fulfilled');
    expect(await status('orders', orderId)).toBe('confirmed');
    expect((await units(offerId)).filter((u) => u.status === 'sold')).toHaveLength(2);
  });

  it('retries a refund the provider refused earlier', async () => {
    await sweeper.runOnce();
    const { offerId, payment } = await paidReservation(t, { qty: 1 });
    t.clock.advance(TTL_MS);
    await t.db.execute(sql`update offers set paused_at = ${t.clock.now()} where id = ${offerId}`);
    t.provider.failRefunds = 1;
    const res = await postWebhook(t, payment);
    expect(res.body.outcome).toBe('late_refunded');
    expect((await one<{ status: string }>(sql`select status from payments where provider_payment_id = ${payment.providerPaymentId}`)).status).toBe(
      'refund_pending',
    );

    expect(await sweeper.runOnce()).toEqual({ expiredReservations: 1, releasedUnits: 1, refunded: 1 });
    expect((await one<{ status: string }>(sql`select status from payments where provider_payment_id = ${payment.providerPaymentId}`)).status).toBe(
      'refunded',
    );
    expect(t.provider.refunds).toContain(payment.providerPaymentId);
  });

  it('works through lapsed holds in batches until none are left', async () => {
    await sweeper.runOnce();
    const offerId = (await createOffer(t.db, t.clock.now(), { stockTotal: 10, perPlayerLimit: 10 })).id;
    for (let i = 0; i < 3; i++) await paidReservation(t, { offerId, qty: 1 });
    t.clock.advance(TTL_MS);
    const lock = vi.spyOn(SweeperRepository.prototype, 'lockLapsed');

    expect(await sweeper.runOnce({ batchSize: 2 })).toEqual({ expiredReservations: 3, releasedUnits: 3, refunded: 0 });
    expect(lock).toHaveBeenCalledTimes(2);
    expect(lock.mock.calls.every((c) => c[2] === 2)).toBe(true);
  });

  it('runs one sweep at a time: a second waits for the first to finish', async () => {
    await sweeper.runOnce();
    const { offerId, payment } = await paidReservation(t, { qty: 1 });
    t.clock.advance(TTL_MS);
    await t.db.execute(sql`update offers set paused_at = ${t.clock.now()} where id = ${offerId}`);
    t.provider.failRefunds = 1;
    expect((await postWebhook(t, payment)).body.outcome).toBe('late_refunded');

    let release!: () => void;
    t.provider.holdRefunds = new Promise<void>((r) => (release = r));
    const first = sweeper.runOnce();
    await new Promise((r) => setTimeout(r, 100)); // first is now waiting on the provider's refund
    let secondDone = false;
    const second = sweeper.runOnce().then((r) => {
      secondDone = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 100));

    expect(secondDone).toBe(false);
    release();
    expect(await first).toEqual({ expiredReservations: 1, releasedUnits: 1, refunded: 1 });
    expect(await second).toEqual(ZERO);
  });
});
