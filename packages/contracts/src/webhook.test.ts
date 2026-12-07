import { describe, expect, it } from 'vitest';
import { WebhookPayload, webhookEventId } from './webhook.js';

const valid = {
  eventId: 'p1:payment.succeeded',
  type: 'payment.succeeded',
  providerPaymentId: 'p1',
  orderId: '00000000-0000-4000-8000-000000000001',
  amountCents: 499,
  occurredAt: '2026-12-07T10:00:00.000Z',
};

describe('webhook payload', () => {
  it('builds a stable event id from payment and type', () => {
    expect(webhookEventId('p1', 'payment.succeeded')).toBe('p1:payment.succeeded');
  });

  it('accepts a valid payload', () => {
    expect(WebhookPayload.parse(valid)).toEqual(valid);
  });

  it('rejects an unknown type and a non-positive amount', () => {
    expect(WebhookPayload.safeParse({ ...valid, type: 'payment.refunded' }).success).toBe(false);
    expect(WebhookPayload.safeParse({ ...valid, amountCents: 0 }).success).toBe(false);
  });
});
