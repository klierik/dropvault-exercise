import type { CreatePaymentInput, CreatedPayment, PaymentProviderClient } from '../../src/payments/payment-provider.client.js';

export interface FakePayment extends CreatePaymentInput, CreatedPayment {}

/**
 * In-memory payment provider for integration tests: records calls, never touches the network. Each call yields once
 * first, so parallel callers interleave the way they would over HTTP. Set failCreates / failRefunds to make the next
 * N calls throw, as if the provider were down. Set holdRefunds to a promise to keep every refund call waiting on it.
 */
export class FakePaymentProvider implements PaymentProviderClient {
  payments: FakePayment[] = [];
  refunds: string[] = [];
  failCreates = 0;
  failRefunds = 0;
  holdRefunds: Promise<void> | null = null;
  private seq = 0;

  async createPayment(i: CreatePaymentInput): Promise<CreatedPayment> {
    await new Promise(setImmediate);
    if (this.failCreates > 0) {
      this.failCreates--;
      throw new Error('fake provider: createPayment unavailable');
    }
    const providerPaymentId = `fake_${++this.seq}`;
    const created = { providerPaymentId, payUrl: `http://fake-pay/pay/${providerPaymentId}` };
    this.payments.push({ ...i, ...created });
    return created;
  }

  async refund(providerPaymentId: string): Promise<void> {
    await new Promise(setImmediate);
    if (this.holdRefunds) await this.holdRefunds;
    if (this.failRefunds > 0) {
      this.failRefunds--;
      throw new Error('fake provider: refund unavailable');
    }
    this.refunds.push(providerPaymentId);
  }
}
