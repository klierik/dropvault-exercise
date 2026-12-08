import { type WebhookType, webhookEventId } from '@dropvault/contracts';
import { signWebhook } from '@dropvault/contracts/server';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { expect, vi } from 'vitest';
import { env } from '../../src/config/env.js';
import { RefundService } from '../../src/payments/refund.service.js';
import type { TestApp } from './app.js';
import { createOffer, createPlayer, type OfferOverrides } from './factories.js';

export interface PaymentRef {
  providerPaymentId: string;
  orderId: string;
  amountCents: number;
}

/** A provider webhook body exactly as payment-mock builds it. */
export function webhookBody(t: TestApp, p: PaymentRef, type: WebhookType): string {
  return JSON.stringify({
    eventId: webhookEventId(p.providerPaymentId, type),
    type,
    providerPaymentId: p.providerPaymentId,
    orderId: p.orderId,
    amountCents: p.amountCents,
    occurredAt: t.clock.now().toISOString(),
  });
}

/**
 * POSTs a webhook signed with WEBHOOK_SECRET over the exact bytes sent. `body` overrides the payload (still signed
 * unless `signature` is given); `signature: null` sends no X-Signature header. Refunds run in the background after the
 * response; unless `settle: false`, this waits for them too, so a test can assert on them right away.
 */
export async function postWebhook(
  t: TestApp,
  p: PaymentRef,
  type: WebhookType = 'payment.succeeded',
  opts: { body?: string; signature?: string | null; settle?: boolean } = {},
): Promise<request.Response> {
  const body = opts.body ?? webhookBody(t, p, type);
  const signature =
    opts.signature === undefined ? signWebhook(env.WEBHOOK_SECRET, body, Math.floor(t.clock.now().getTime() / 1000)) : opts.signature;
  const req = request(t.app.getHttpServer()).post('/webhooks/payment').set('content-type', 'application/json');
  if (signature !== null) req.set('x-signature', signature);
  const res = await req.send(body);
  if (opts.settle !== false) await t.app.get(RefundService).drain();
  return res;
}

/** Reserve + checkout over HTTP; the payment is the provider's latest one. */
export async function paidReservation(
  t: TestApp,
  o: { offer?: Partial<OfferOverrides>; offerId?: string; qty?: number; serials?: number[]; giftEmail?: string; buyer?: { id: string; email: string; cookie: string } } = {},
) {
  const http = () => request(t.app.getHttpServer());
  const offerId = o.offerId ?? (await createOffer(t.db, t.clock.now(), { stockTotal: 5, priceCents: 499, ...o.offer })).id;
  const buyer = o.buyer ?? (await createPlayer(t));
  const body = o.serials ? { offerId, serials: o.serials } : { offerId, qty: o.qty ?? 2 };
  const reserved = await http()
    .post('/reservations')
    .set('cookie', buyer.cookie)
    .send(o.giftEmail ? { ...body, giftEmail: o.giftEmail } : body);
  expect(reserved.status).toBe(201);
  const reservationId = reserved.body.reservationId as string;
  const payment = await checkoutAgain(t, buyer.cookie, reservationId);
  return { offerId, buyer, reservationId, orderId: payment.orderId, payment };
}

/** Checkout over HTTP and return the provider payment it created or reused. */
export async function checkoutAgain(t: TestApp, cookie: string, reservationId: string): Promise<PaymentRef> {
  const res = await request(t.app.getHttpServer()).post(`/reservations/${reservationId}/checkout`).set('cookie', cookie);
  expect(res.status).toBe(201);
  const p = t.provider.payments.find((x) => x.payUrl === res.body.payUrl)!;
  return { providerPaymentId: p.providerPaymentId, orderId: p.orderId, amountCents: p.amountCents };
}

/**
 * Reserve, checkout and a signed `succeeded` webhook (outcome `applied`): a confirmed order. For a gift, `giftToken`
 * is the raw claim token, read from the GIFT_CLAIM_LINK log line (the only place it exists); otherwise null.
 */
export async function confirmedPurchase(t: TestApp, o: Parameters<typeof paidReservation>[1] = {}) {
  const paid = await paidReservation(t, o);
  // Spy only for gifts: parallel non-gift purchases must not stack spies on the shared Logger prototype.
  const log = o.giftEmail ? vi.spyOn(Logger.prototype, 'log') : null;
  try {
    const res = await postWebhook(t, paid.payment);
    expect(res.body.outcome).toBe('applied');
    const line = log?.mock.calls.map((c) => String(c[0])).find((m) => m.startsWith('GIFT_CLAIM_LINK '));
    return { ...paid, giftToken: line ? line.split('/gift/')[1]! : null };
  } finally {
    log?.mockRestore();
  }
}
