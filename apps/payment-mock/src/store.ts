import { randomBytes } from 'node:crypto';

export type PaymentOutcome = 'succeeded' | 'failed';

export interface Payment {
  id: string;
  orderId: string;
  amountCents: number;
  returnUrl: string;
  webhookUrl: string;
  /** Set by the first pay-page click; later clicks change nothing. */
  outcome: PaymentOutcome | null;
  /** A `payment.succeeded` event was scheduled (pay page or /deliver): the mock treats the money as moved. */
  paid: boolean;
  refunded: boolean;
}

export type NewPayment = Pick<Payment, 'orderId' | 'amountCents' | 'returnUrl' | 'webhookUrl'>;

/** In-memory payments; a restart forgets them (it is a mock). */
export class PaymentStore {
  private readonly byId = new Map<string, Payment>();

  create(input: NewPayment): Payment {
    const payment: Payment = { ...input, id: `pay_${randomBytes(16).toString('base64url')}`, outcome: null, paid: false, refunded: false };
    this.byId.set(payment.id, payment);
    return payment;
  }

  get(id: string): Payment | undefined {
    return this.byId.get(id);
  }
}
