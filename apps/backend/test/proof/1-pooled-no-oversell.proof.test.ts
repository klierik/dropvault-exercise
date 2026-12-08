import type { ReserveResponse } from '@dropvault/contracts';
import { expect, it } from 'vitest';
import {
  adminSession,
  checkout,
  createDrop,
  deliver,
  loadSessions,
  orders,
  paymentIdOf,
  proof,
  reserve,
  stock,
  WEBHOOK_HINT,
  waitFor,
} from './proof-client.js';

const PLAYERS = 500;
const UNITS = 50;

it(`proof 1: ${PLAYERS} players reserve-and-pay on ${UNITS} pooled units → exactly ${UNITS} confirmed, no oversell`, async () => {
  const admin = await adminSession();
  let offerId: string | undefined;
  await proof('1', admin, () => offerId, async () => {
    const players = await loadSessions(admin, PLAYERS);
    offerId = (await createDrop(admin, { stockType: 'pooled', stockTotal: UNITS, perPlayerLimit: 1 })).id;
    const id = offerId;

    // Every player at once: reserve 1 → checkout → the provider confirms by signed webhook.
    const statuses = await Promise.all(
      players.map(async (cookie) => {
        const r = await reserve(cookie, { offerId: id, qty: 1 });
        if (r.status !== 201) return r.status;
        const { payUrl } = await checkout(cookie, (r.body as ReserveResponse).reservationId);
        await deliver(paymentIdOf(payUrl), 'succeeded');
        return r.status;
      }),
    );
    expect(statuses.filter((s) => s === 201)).toHaveLength(UNITS);
    expect(statuses.filter((s) => s !== 201 && s !== 409)).toEqual([]);

    // Webhooks arrive asynchronously: wait until no order is still awaiting payment.
    const final = await waitFor(
      () => orders(admin, id),
      (list) => list.length === UNITS && list.every((o) => o.status !== 'awaiting_payment'),
      60_000,
      `${UNITS} orders settled`,
      WEBHOOK_HINT,
    );
    expect(final.filter((o) => o.status === 'confirmed')).toHaveLength(UNITS);
    expect(await stock(admin, id)).toMatchObject({ stockTotal: UNITS, available: 0, reserved: 0, sold: UNITS });
  });
});
