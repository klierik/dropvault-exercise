import { type WebhookPayload, type WebhookType, webhookEventId } from '@dropvault/contracts';
import { signWebhook } from '@dropvault/contracts/server';
import type { Payment } from './store.js';

/** Waits between tries of one delivery: 5 tries in all. */
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000] as const;
const REQUEST_TIMEOUT_MS = 10_000;

export interface DelivererDeps {
  secret: string;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  log: (message: string) => void;
}

export interface DeliveryOptions {
  times: number;
  delayMs: number;
}

export class Deliverer {
  constructor(private readonly deps: DelivererDeps) {}

  /** After `delayMs`, sends the event `times` times, one after another, each with its own retries. */
  async deliver(payment: Payment, type: WebhookType, { times, delayMs }: DeliveryOptions): Promise<void> {
    if (delayMs > 0) await this.deps.sleep(delayMs);
    const payload: WebhookPayload = {
      eventId: webhookEventId(payment.id, type),
      type,
      providerPaymentId: payment.id,
      orderId: payment.orderId,
      amountCents: payment.amountCents,
      occurredAt: this.deps.now().toISOString(),
    };
    // Serialised once: the bytes signed are the bytes sent.
    const body = JSON.stringify(payload);
    for (let i = 0; i < times; i++) await this.sendWithRetry(payment.webhookUrl, body, payload.eventId);
  }

  private async sendWithRetry(url: string, body: string, eventId: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const status = await this.send(url, body);
      if (status !== null && status >= 200 && status < 300) return;
      const wait = RETRY_DELAYS_MS[attempt];
      if (wait === undefined) {
        this.deps.log(`webhook ${eventId} to ${url} gave up after ${attempt + 1} tries (last: ${status ?? 'network error'})`);
        return;
      }
      await this.deps.sleep(wait);
    }
  }

  /** HTTP status, or null on a network error or timeout. Signed at send time, so each retry has a fresh `t`. */
  private async send(url: string, body: string): Promise<number | null> {
    const t = Math.floor(this.deps.now().getTime() / 1000);
    try {
      const res = await this.deps.fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-signature': signWebhook(this.deps.secret, body, t) },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await res.body?.cancel();
      return res.status;
    } catch {
      return null;
    }
  }
}
