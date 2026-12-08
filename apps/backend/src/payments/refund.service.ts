import { type BeforeApplicationShutdown, Inject, Injectable, Logger } from '@nestjs/common';
import { DB, type Db, withTx } from '../db/db.module.js';
import { PAYMENT_PROVIDER, type PaymentProviderClient } from './payment-provider.client.js';
import { PaymentsRepository } from './payments.repository.js';

/** Thrown to roll back one refund's transaction when the provider call failed. */
class ProviderRefundFailed extends Error {}

@Injectable()
export class RefundService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(RefundService.name);
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProviderClient,
    private readonly payments: PaymentsRepository,
  ) {}

  /**
   * Starts a flush in the background and returns at once, so a webhook answers without waiting on the provider.
   * A call while one runs makes that flush go round once more instead of starting a second one.
   */
  kick(): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          await this.flushPending();
        } catch (e) {
          this.logger.error(`background refund flush failed: ${(e as Error).message}`);
        }
      } while (this.again);
      this.running = null;
    })();
  }

  /** Resolves once no background flush is running. */
  async drain(): Promise<void> {
    while (this.running) await this.running;
  }

  /** Shutdown waits for a running flush, so the pool is not closed under it. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.drain();
  }

  /**
   * Refunds every `refund_pending` payment at the provider, then marks it `refunded`. Run in the background after
   * the webhook transaction commits (never inside it; see kick) and by the sweeper. Each payment is row-locked with
   * SKIP LOCKED for the length of its provider call, so concurrent flushes never refund one payment twice. A provider
   * error leaves the payment `refund_pending` for the next flush and stops this one. Returns how many were refunded.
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
