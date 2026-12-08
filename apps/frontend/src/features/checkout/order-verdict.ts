import type { OrderView } from '@dropvault/contracts';

/** A failed payment whose hold has lapsed on the server clock: nothing left to retry, whatever the sweeper did yet. */
export function failedAndLapsed(order: OrderView, now: number): boolean {
  return latestPaymentFailed(order) && order.reservationExpiresAt !== undefined && Date.parse(order.reservationExpiresAt) <= now;
}

/**
 * The provider said `failed` but the hold still lasts: the order stays `awaiting_payment` on purpose (the player may
 * retry), so the verdict is in the payments. A newer `pending` payment (a retry) means waiting again.
 */
export function latestPaymentFailed(order: OrderView): boolean {
  const payments = order.payments ?? [];
  return payments.length > 0 && payments.every((p) => p.status !== 'pending') && payments.at(-1)!.status === 'failed';
}
