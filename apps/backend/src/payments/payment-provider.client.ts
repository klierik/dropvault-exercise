import { z } from 'zod';

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface CreatePaymentInput {
  orderId: string;
  amountCents: number;
  returnUrl: string;
  webhookUrl: string;
}

export interface CreatedPayment {
  providerPaymentId: string;
  payUrl: string;
}

/** Server-to-server calls to the payment provider (payment-mock). Integration tests swap in an in-memory fake. */
export interface PaymentProviderClient {
  createPayment(i: CreatePaymentInput): Promise<CreatedPayment>;
  /** The provider treats a repeat refund of the same payment as a no-op. */
  refund(providerPaymentId: string): Promise<void>;
}

const Created = z.object({ providerPaymentId: z.string().min(1), payUrl: z.url() });

export class HttpPaymentProvider implements PaymentProviderClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly apiKey: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async createPayment(i: CreatePaymentInput): Promise<CreatedPayment> {
    return Created.parse(await this.post('/payments', i));
  }

  async refund(providerPaymentId: string): Promise<void> {
    await this.post('/refunds', { providerPaymentId });
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`payment provider ${path} → ${res.status}`);
    return res.json();
  }
}
