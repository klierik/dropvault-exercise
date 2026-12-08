import type { GiftView } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/token.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { sha256Hex } from '../common/ids.js';
import { DB, type Db } from '../db/db.module.js';
import { type OrderRow, OrdersRepository } from './orders.repository.js';

/** One answer for "no such token", "not yours" and a malformed token. */
export const giftNotFound = () => new DomainError('NOT_FOUND', 404, 'gift not found');
const giftExpired = () => new DomainError('GIFT_EXPIRED', 410, 'this gift link has expired');

function toView(g: OrderRow): GiftView {
  return {
    orderId: g.id,
    offerTitle: g.offerTitle,
    qty: g.qty,
    serials: g.serials,
    fromDisplayName: g.buyerDisplayName,
    receiptId: g.receiptId!,
    claimedAt: g.claimedAt?.toISOString() ?? null,
    expiresAt: g.claimExpiresAt!.toISOString(),
  };
}

@Injectable()
export class GiftsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly orders: OrdersRepository,
  ) {}

  /** A claimed gift stays readable after expiry (it is a receipt now); an unclaimed expired one is 410. */
  async get(user: AuthUser, token: string): Promise<GiftView> {
    const g = await this.orders.findGiftForRecipient(this.db, sha256Hex(token), user.id);
    if (!g) throw giftNotFound();
    if (!g.claimedAt && this.clock.now().getTime() >= g.claimExpiresAt!.getTime()) throw giftExpired();
    return toView(g);
  }

  /** The UPDATE decides; the read after 0 rows only picks the error. Claiming moves no units: they are already the recipient's. */
  async claim(user: AuthUser, token: string): Promise<GiftView> {
    const hash = sha256Hex(token);
    const claimed = await this.orders.claimGift(this.db, hash, user.id, this.clock.now());
    const g = await this.orders.findGiftForRecipient(this.db, hash, user.id);
    if (!g) throw giftNotFound();
    if (!claimed) {
      if (g.claimedAt) throw new DomainError('GIFT_ALREADY_CLAIMED', 409, 'this gift was already claimed');
      throw giftExpired();
    }
    return toView(g);
  }
}
