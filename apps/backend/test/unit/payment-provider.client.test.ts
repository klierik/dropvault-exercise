import { describe, expect, it, vi } from 'vitest';
import { HttpPaymentProvider } from '../../src/payments/payment-provider.client.js';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('HttpPaymentProvider', () => {
  const input = { orderId: 'o-1', amountCents: 998, returnUrl: 'http://f/r', webhookUrl: 'http://b/webhooks/payment' };

  it('creates a payment with the API key and returns its id and pay URL', async () => {
    const fetchFn = vi.fn(async () => json(201, { providerPaymentId: 'pay_1', payUrl: 'http://m/pay/pay_1' }));
    const client = new HttpPaymentProvider('http://mock:4000', 'k3y', fetchFn as unknown as typeof fetch);

    await expect(client.createPayment(input)).resolves.toEqual({ providerPaymentId: 'pay_1', payUrl: 'http://m/pay/pay_1' });
    const [url, init] = fetchFn.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('http://mock:4000/payments');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('x-api-key')).toBe('k3y');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual(input);
  });

  it('rejects when the provider answers non-2xx', async () => {
    const client = new HttpPaymentProvider('http://mock:4000', 'k', (async () => json(500, {})) as unknown as typeof fetch);
    await expect(client.createPayment(input)).rejects.toThrow('/payments → 500');
  });

  it('rejects a 2xx answer without a payment id', async () => {
    const client = new HttpPaymentProvider('http://mock:4000', 'k', (async () => json(201, {})) as unknown as typeof fetch);
    await expect(client.createPayment(input)).rejects.toThrow();
  });

  it('refunds by provider payment id', async () => {
    const fetchFn = vi.fn(async () => json(200, { status: 'refunded' }));
    const client = new HttpPaymentProvider('http://mock:4000/', 'k', fetchFn as unknown as typeof fetch);

    await client.refund('pay_1');
    const [url, init] = fetchFn.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('http://mock:4000/refunds');
    expect(JSON.parse(init.body as string)).toEqual({ providerPaymentId: 'pay_1' });
  });

  it('rejects a failed refund', async () => {
    const client = new HttpPaymentProvider('http://mock:4000', 'k', (async () => json(409, {})) as unknown as typeof fetch);
    await expect(client.refund('pay_1')).rejects.toThrow('/refunds → 409');
  });
});
