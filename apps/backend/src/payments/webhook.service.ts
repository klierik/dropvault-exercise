import { WebhookPayload, type WebhookOutcome } from '@dropvault/contracts';
import { verifyWebhookSignature } from '@dropvault/contracts/server';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { newGiftToken, newReceiptId, sha256Hex } from '../common/ids.js';
import { env } from '../config/env.js';
import { DB, type Db, type Tx, withTx } from '../db/db.module.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { RefundService } from './refund.service.js';
import { type LockedOrder, WebhookRepository } from './webhook.repository.js';

const HOUR_MS = 3_600_000;

/** Thrown inside the late-path savepoint to roll back every unit it touched. */
class CannotFulfil extends Error {}

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: WebhookRepository,
    private readonly inventory: InventoryRepository,
    private readonly refunds: RefundService,
  ) {}

  /**
   * Design spec §7.2–§7.3. Unsigned or tampered → 401 and a 'rejected' row that claims no event id, so a forgery
   * cannot pre-empt the real event. Signed but malformed → 400, same kind of row. Otherwise one transaction: the
   * unique event id makes a redelivery a 'duplicate', and each payment transition is one conditional UPDATE, so
   * every payment and every order gets exactly one outcome. Refunds are sent to the provider after commit.
   */
  async handle(rawBody: Buffer, signature?: string): Promise<{ outcome: WebhookOutcome }> {
    const now = this.clock.now();
    const text = rawBody.toString('utf8');
    const parsed = parseJson(text);
    const claimedType = typeof (parsed as { type?: unknown })?.type === 'string' ? (parsed as { type: string }).type : 'unknown';
    const reject = (signatureValid: boolean) =>
      this.events.insertEvent(this.db, {
        eventId: null,
        providerPaymentId: null,
        type: claimedType.slice(0, 100),
        payload: parsed ?? { raw: text.slice(0, 10_000) },
        signatureValid,
        outcome: 'rejected',
        receivedAt: now,
      });

    if (!verifyWebhookSignature(env.WEBHOOK_SECRET, rawBody, signature)) {
      await reject(false);
      throw new DomainError('UNAUTHENTICATED', 401, 'invalid webhook signature');
    }
    const payload = WebhookPayload.safeParse(parsed);
    if (!payload.success) {
      await reject(true);
      throw new DomainError('VALIDATION', 400, 'webhook body does not match the payload schema');
    }
    const e = payload.data;

    const outcome = await withTx(this.db, async (tx) => {
      const row = { providerPaymentId: e.providerPaymentId, type: e.type, payload: e, signatureValid: true, receivedAt: now };
      const eventRowId = await this.events.insertEvent(tx, { ...row, eventId: e.eventId, outcome: 'applied' });
      if (eventRowId === null) {
        await this.events.insertEvent(tx, { ...row, eventId: null, outcome: 'duplicate' });
        return 'duplicate' as const;
      }
      const result = await this.process(tx, e, now);
      await this.events.setOutcome(tx, eventRowId, result);
      return result;
    });

    if (outcome === 'duplicate_payment_refunded' || outcome === 'late_refunded') await this.refunds.flushPending();
    return { outcome };
  }

  private async process(tx: Tx, e: WebhookPayload, now: Date): Promise<WebhookOutcome> {
    const payment = await this.events.findPayment(tx, e.providerPaymentId);
    if (!payment || payment.orderId !== e.orderId || payment.amountCents !== e.amountCents) {
      this.logger.warn(`signed webhook ${e.eventId} does not match a known payment (order/amount); ignored`);
      return 'ignored_terminal';
    }

    if (e.type === 'payment.failed') {
      if (!(await this.events.failPayment(tx, payment.id, now))) return 'ignored_terminal';
      await this.events.failOrderIfLapsed(tx, payment.orderId, now);
      return 'applied';
    }

    if (!(await this.events.succeedPayment(tx, payment.id, now))) return 'ignored_terminal';
    const order = await this.events.lockOrder(tx, payment.orderId);
    if (order.status === 'confirmed') {
      // Another payment of this order already confirmed it: this money goes back, no units move.
      await this.events.markRefundPending(tx, payment.id);
      return 'duplicate_payment_refunded';
    }

    const fulfilled = await this.fulfil(tx, order, now);
    if (fulfilled === null) {
      await this.events.refundOrder(tx, order.id);
      await this.events.markRefundPending(tx, payment.id);
      return 'late_refunded';
    }
    await this.confirm(tx, order, now);
    return fulfilled;
  }

  /**
   * Sells the order's units inside a savepoint. All still ours → 'applied'. Otherwise the late path; when it cannot
   * deliver every unit the savepoint is rolled back (no unit changes) and the result is null (refund).
   */
  private async fulfil(tx: Tx, order: LockedOrder, now: Date): Promise<'applied' | 'late_fulfilled' | null> {
    try {
      return await tx.transaction(async (sp) => {
        const sold = await this.inventory.sellHeld(sp, { reservationId: order.reservationId, orderId: order.id });
        if (sold.length === order.qty) return 'applied' as const;
        await this.fulfilLate(sp, order, order.qty - sold.length, now);
        return 'late_fulfilled' as const;
      });
    } catch (err) {
      if (err instanceof CannotFulfil) return null;
      throw err;
    }
  }

  /**
   * Units lost after the reservation lapsed (design spec §7.3). Throws CannotFulfil to refund when the drop has ended
   * or is paused, when it is numbered (a serial is never substituted), or when the reserve statement cannot find
   * `missing` units for the same holder under the same per-player limit. Pooled: reserve the missing count under a
   * fresh reservation id (holder lock first, as in every reserve) and sell it in the same savepoint.
   */
  private async fulfilLate(sp: Tx, order: LockedOrder, missing: number, now: Date): Promise<void> {
    if (now.getTime() >= order.endsAt.getTime() || order.paused || order.stockType === 'numbered') throw new CannotFulfil();
    await this.inventory.lockHolder(sp, order.holderId, order.offerId);
    const reservationId = await this.events.insertLateReservation(sp, { ...order, qty: missing, now });
    const got = await this.inventory.reserveUnits(sp, {
      offerId: order.offerId,
      holderId: order.holderId,
      reservationId,
      qty: missing,
      serials: null,
      now,
      reservedUntil: now,
    });
    if (got.length < missing) throw new CannotFulfil();
    const sold = await this.inventory.sellHeld(sp, { reservationId, orderId: order.id });
    if (sold.length < missing) throw new CannotFulfil();
  }

  private async confirm(tx: Tx, order: LockedOrder, now: Date): Promise<void> {
    await this.events.confirmOrder(tx, { orderId: order.id, reservationId: order.reservationId, receiptId: newReceiptId(), now });
    if (order.holderId === order.buyerId) return;
    const token = newGiftToken();
    await this.events.insertGiftClaim(tx, {
      orderId: order.id,
      recipientId: order.holderId,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(now.getTime() + env.GIFT_CLAIM_TTL_HOURS * HOUR_MS),
    });
    // Delivery of the claim link is a log line (design spec §9); only its hash is stored.
    this.logger.log(`GIFT_CLAIM_LINK ${env.FRONTEND_URL}/gift/${token}`);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
