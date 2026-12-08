import type { ReserveResponse } from '@dropvault/contracts';
import { expect, it } from 'vitest';
import {
  adminSession,
  advanceClock,
  checkout,
  createDrop,
  deliver,
  loadSessions,
  orderDetail,
  paymentIdOf,
  proof,
  reserve,
  stock,
  WEBHOOK_HINT,
  waitFor,
} from './proof-client.js';

const TTL_SECONDS = 60;

it('proof 4: a lapsed hold frees its units on the controlled clock; the late payment is refunded', async () => {
  const admin = await adminSession();
  let offerId: string | undefined;
  await proof('4', admin, () => offerId, async () => {
    const [a, b] = await loadSessions(admin, 2);
    offerId = (
      await createDrop(admin, { stockType: 'pooled', stockTotal: 3, perPlayerLimit: 3, reservationTtlSeconds: TTL_SECONDS })
    ).id;
    const id = offerId;

    // A takes every unit and starts paying (checkout is refused once the hold lapses), but never completes in time.
    const held = await reserve(a!, { offerId: id, qty: 3 });
    expect(held.status).toBe(201);
    const { orderId, payUrl } = await checkout(a!, (held.body as ReserveResponse).reservationId);
    expect((await reserve(b!, { offerId: id, qty: 1 })).status).toBe(409);

    // No real waiting: move the server's clock past the hold.
    await advanceClock(admin, TTL_SECONDS * 1000 + 1000);
    const taken = await reserve(b!, { offerId: id, qty: 3 });
    expect(taken.status).toBe(201);

    // A's payment arrives late: the units are B's now, so A is refunded, never oversold.
    await deliver(paymentIdOf(payUrl), 'succeeded');
    const detail = await waitFor(
      () => orderDetail(admin, orderId),
      (d) => d.payments[0]?.status === 'refunded',
      30_000,
      "A's late payment refunded",
      WEBHOOK_HINT,
    );
    expect(detail.status).toBe('refunded');
    expect(detail.webhookEvents.map((e) => e.outcome)).toEqual(['late_refunded']);
    expect(await stock(admin, id)).toMatchObject({ stockTotal: 3, available: 0, reserved: 3, sold: 0 });
  });
});
