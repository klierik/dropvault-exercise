import type { OrderView, PurchaseItem } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/token.js';
import { DomainError } from '../common/domain-error.js';
import { DB, type Db } from '../db/db.module.js';
import { type OrderRow, OrdersRepository } from './orders.repository.js';

/** One answer for "no such order" and "not yours", so ids cannot be probed. */
export const orderNotFound = () => new DomainError('NOT_FOUND', 404, 'order not found');

/** The holder's receipt, confirmed orders only. */
function receiptFor(o: OrderRow, viewerId: string): { receiptId?: string } {
  return o.holderId === viewerId && o.status === 'confirmed' && o.receiptId ? { receiptId: o.receiptId } : {};
}

@Injectable()
export class OrdersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly orders: OrdersRepository,
  ) {}

  async get(user: AuthUser, id: string): Promise<OrderView> {
    const o = await this.orders.findOrderForViewer(this.db, id, user.id);
    if (!o) throw orderNotFound();
    const isBuyer = o.buyerId === user.id;
    const isGift = o.buyerId !== o.holderId;
    return {
      id: o.id,
      status: o.status,
      offerId: o.offerId,
      offerTitle: o.offerTitle,
      qty: o.qty,
      serials: o.serials,
      createdAt: o.createdAt.toISOString(),
      confirmedAt: o.confirmedAt?.toISOString() ?? null,
      isGift,
      ...(isGift && isBuyer ? { giftRecipientEmail: o.holderEmail } : {}),
      ...(isGift && !isBuyer ? { giftFromDisplayName: o.buyerDisplayName } : {}),
      ...receiptFor(o, user.id),
      ...(isBuyer ? { payments: await this.orders.paymentsOf(this.db, o.id), reservationId: o.reservationId, reservationExpiresAt: o.reservationExpiresAt.toISOString() }
        : {}),
    };
  }

  async purchases(user: AuthUser): Promise<PurchaseItem[]> {
    const rows = await this.orders.purchasesOf(this.db, user.id);
    return rows.map((o) => {
      let gift: PurchaseItem['gift'] = null;
      if (o.buyerId !== o.holderId) {
        gift =
          o.buyerId === user.id
            ? { direction: 'sent', recipientEmail: o.holderEmail }
            : { direction: 'received', fromDisplayName: o.buyerDisplayName, claimedAt: o.claimedAt?.toISOString() ?? null };
      }
      return {
        orderId: o.id,
        offerId: o.offerId,
        offerTitle: o.offerTitle,
        qty: o.qty,
        serials: o.serials,
        status: o.status,
        createdAt: o.createdAt.toISOString(),
        confirmedAt: o.confirmedAt?.toISOString() ?? null,
        ...receiptFor(o, user.id),
        gift,
      };
    });
  }
}
