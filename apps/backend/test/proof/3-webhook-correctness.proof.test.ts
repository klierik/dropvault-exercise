import type { ReserveResponse } from '@dropvault/contracts';
import { expect, it } from 'vitest';
import {
  adminSession,
  checkout,
  createDrop,
  deliver,
  loadSessions,
  orderDetail,
  orders,
  paymentIdOf,
  proof,
  reserve,
  stock,
  WEBHOOK_HINT,
  waitFor,
} from './proof-client.js';

it('proof 3: succeeded ×3 then a late failed → exactly one confirmed order, stock sold once', async () => {
  const admin = await adminSession();
  let offerId: string | undefined;
  await proof('3', admin, () => offerId, async () => {
    const [player] = await loadSessions(admin, 1);
    offerId = (await createDrop(admin, { stockType: 'pooled', stockTotal: 5, perPlayerLimit: 2 })).id;
    const id = offerId;

    const r = await reserve(player!, { offerId: id, qty: 2 });
    expect(r.status).toBe(201);
    const { orderId, payUrl } = await checkout(player!, (r.body as ReserveResponse).reservationId);
    const paymentId = paymentIdOf(payUrl);

    // The mock queues deliveries per payment in request order: three duplicates, then failed after succeeded.
    await deliver(paymentId, 'succeeded', 3);
    await deliver(paymentId, 'failed');

    const detail = await waitFor(
      () => orderDetail(admin, orderId),
      (d) => d.webhookEvents.length >= 4,
      30_000,
      'four webhook events recorded',
      WEBHOOK_HINT,
    );
    expect(detail.status).toBe('confirmed');
    expect(detail.payments).toHaveLength(1);
    expect(detail.payments[0]!.status).toBe('succeeded');
    expect(detail.webhookEvents.map((e) => [e.type, e.outcome])).toEqual([
      ['payment.succeeded', 'applied'],
      ['payment.succeeded', 'duplicate'],
      ['payment.succeeded', 'duplicate'],
      ['payment.failed', 'ignored_terminal'],
    ]);
    expect((await orders(admin, id)).filter((o) => o.status === 'confirmed')).toHaveLength(1);
    expect(await stock(admin, id)).toMatchObject({ stockTotal: 5, sold: 2, reserved: 0, available: 3 });
  });
});
