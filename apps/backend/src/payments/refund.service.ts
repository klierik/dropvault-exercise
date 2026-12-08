import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB, type Db, withTx } from '../db/db.module.js';
import { PAYMENT_PROVIDER, type PaymentProviderClient } from './payment-provider.client.js';
import { PaymentsRepository } from './payments.repository.js';

/** Thrown to roll back one refund's transaction when the provider call failed. */
class ProviderRefundFailed extends Error {}

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProviderClient,
    private readonly payments: PaymentsRepository,
  ) {}

  /**
   * Refunds every `refund_pending` payment at the provider, then marks it `refunded`. Called after the webhook
   * transaction commits (never inside it) and by the sweeper. Each payment is row-locked with SKIP LOCKED for the
   * length of its provider call, so concurrent flushes never refund one payment twice. A provider error leaves the
   * payment `refund_pending` for the next flush and stops this one. Returns how many were refunded.
   */
  async flushPending(): Promise<number> {
    let refunded = 0;
    for (;;) {
      try {
        const done = await withTx(this.db, async (tx) => {
          const p = await this.payments.takeRefundPending(tx);
          if (!p) return false;
          try {
            await this.provider.refund(p.providerPaymentId);
          } catch (e) {
            this.logger.warn(`refund of ${p.providerPaymentId} failed, left refund_pending: ${(e as Error).message}`);
            throw new ProviderRefundFailed();
          }
          await this.payments.markRefunded(tx, p.id);
          return true;
        });
        if (!done) return refunded;
        refunded++;
      } catch (e) {
        if (e instanceof ProviderRefundFailed) return refunded;
        throw e;
      }
    }
  }
}
