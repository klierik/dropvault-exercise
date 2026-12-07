import { z } from 'zod';
import { WEBHOOK_TYPES, type WebhookType } from './enums.js';

/**
 * Body the payment provider POSTs to the backend. `eventId` is stable per (payment, type), so a redelivery of the same
 * event carries the same id and the backend's unique `webhook_events.event_id` makes it a no-op.
 */
export const WebhookPayload = z.strictObject({
  eventId: z.string().min(1).max(200),
  type: z.enum(WEBHOOK_TYPES),
  providerPaymentId: z.string().min(1).max(100),
  orderId: z.string().min(1).max(100),
  amountCents: z.int().min(1),
  occurredAt: z.iso.datetime({ offset: true }),
});
export type WebhookPayload = z.infer<typeof WebhookPayload>;

export function webhookEventId(providerPaymentId: string, type: WebhookType): string {
  return `${providerPaymentId}:${type}`;
}
