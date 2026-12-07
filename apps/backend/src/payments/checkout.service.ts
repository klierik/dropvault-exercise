import type { CheckoutResponse } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/token.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { env } from '../config/env.js';
import { DB, type Db, withTx } from '../db/db.module.js';
import { PAYMENT_PROVIDER, type PaymentProviderClient } from './payment-provider.client.js';
import { PaymentsRepository } from './payments.repository.js';

@Injectable()
export class CheckoutService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProviderClient,
    private readonly payments: PaymentsRepository,
  ) {}

  /**
   * One transaction under the reservation row lock (design spec §7.1): the order is created on first call, a pending
   * payment is reused, and the provider is called inside the lock so two parallel calls cannot both create one. A
   * provider error rolls the order back. After a failed payment the next call creates a new one.
   */
  async checkout(user: AuthUser, reservationId: string): Promise<CheckoutResponse> {
    const now = this.clock.now();
    return withTx(this.db, async (tx) => {
      const r = await this.payments.lockReservationForBuyer(tx, reservationId, user.id);
      if (!r) throw new DomainError('RESERVATION_NOT_FOUND', 404, 'reservation not found');
      if (r.orderStatus === 'confirmed' || r.status === 'converted') {
        throw new DomainError('ALREADY_PAID', 409, 'this reservation is already paid');
      }
      if (r.expiresAt.getTime() <= now.getTime()) {
        throw new DomainError('RESERVATION_EXPIRED', 409, 'reservation expired');
      }

      const orderId = await this.payments.upsertOrder(tx, r, now);
      const pending = await this.payments.pendingPayment(tx, orderId);
      if (pending) return { orderId, payUrl: pending.payUrl };

      const amountCents = r.priceCents * r.qty;
      const created = await this.provider.createPayment({
        orderId,
        amountCents,
        returnUrl: `${env.FRONTEND_URL}/orders/${orderId}/return`,
        webhookUrl: `${env.PUBLIC_API_URL}/webhooks/payment`,
      });
      await this.payments.insertPayment(tx, { orderId, ...created, amountCents, now });
      return { orderId, payUrl: created.payUrl };
    });
  }
}
