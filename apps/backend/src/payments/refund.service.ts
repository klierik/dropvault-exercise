import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Db, withTx } from '../db/db.module.js';
import { PAYMENT_PROVIDER, type PaymentProviderClient } from './payment-provider.client.js';

/** Thrown to roll back one refund's transaction when the provider call failed. */
class ProviderRefundFailed extends Error {}

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProviderClient,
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
          const { rows } = await tx.execute<{ id: string; provider_payment_id: string }>(sql`
            select id, provider_payment_id from payments where status = 'refund_pending'
            order by created_at limit 1 for update skip locked`);
          const p = rows[0];
          if (!p) return false;
          try {
            await this.provider.refund(p.provider_payment_id);
          } catch (e) {
            this.logger.warn(`refund of ${p.provider_payment_id} failed, left refund_pending: ${(e as Error).message}`);
            throw new ProviderRefundFailed();
          }
          await tx.execute(sql`update payments set status = 'refunded' where id = ${p.id} and status = 'refund_pending'`);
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
