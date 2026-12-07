import type { ReservationView, ReserveRequest, ReserveResponse } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/token.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { DB, type Db, withTx } from '../db/db.module.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { ReservationsRepository } from './reservations.repository.js';

/** Same message for "no such recipient" and "recipient at limit": a buyer must not probe accounts or purchases. */
const GIFT_REFUSED = 'Gift cannot be sent to this recipient';

/** Thrown inside the transaction to roll it back when too few units were reserved. */
class ShortReserve extends Error {}

@Injectable()
export class ReservationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly inventory: InventoryRepository,
    private readonly reservations: ReservationsRepository,
  ) {}

  async reserve(user: AuthUser, req: ReserveRequest): Promise<ReserveResponse> {
    const now = this.clock.now();
    const isGift = req.giftEmail !== undefined;
    if (isGift && req.giftEmail!.toLowerCase() === user.email.toLowerCase()) {
      throw new DomainError('VALIDATION', 400, 'giftEmail is your own email: use a normal purchase');
    }

    const offer = await this.reservations.offerForValidation(this.db, req.offerId);
    if (!offer) throw new DomainError('NOT_FOUND', 404, 'offer not found');
    const serials = req.serials ?? null;
    if (serials !== null) {
      if (offer.stockType === 'pooled') throw new DomainError('VALIDATION', 400, 'serials: this offer is not numbered');
      if (serials.some((s) => s > offer.stockTotal)) {
        throw new DomainError('VALIDATION', 400, `serials: must be between 1 and ${offer.stockTotal}`);
      }
    }
    const qty = serials?.length ?? req.qty!;

    let holderId = user.id;
    if (isGift) {
      const recipient = await this.reservations.findUserByEmail(this.db, req.giftEmail!);
      if (!recipient) throw new DomainError('GIFT_NOT_ALLOWED', 409, GIFT_REFUSED);
      holderId = recipient.id;
    }

    try {
      return await withTx(this.db, async (tx) => {
        await this.inventory.lockHolder(tx, holderId, req.offerId);
        const held = await this.reservations.insertHeld(tx, {
          offerId: req.offerId,
          buyerId: user.id,
          holderId,
          qty,
          serials,
          now,
        });
        if (!held) throw new ShortReserve();
        const got = await this.inventory.reserveUnits(tx, {
          offerId: req.offerId,
          holderId,
          reservationId: held.id,
          qty,
          serials,
          now,
          reservedUntil: held.expiresAt,
        });
        if (got.length < qty) throw new ShortReserve();
        const numbered = offer.stockType === 'numbered';
        if (numbered && serials === null) await this.reservations.setSerials(tx, held.id, got);
        return {
          reservationId: held.id,
          offerId: req.offerId,
          holderIsGift: isGift,
          serials: numbered ? got : null,
          qty,
          expiresAt: held.expiresAt.toISOString(),
        };
      });
    } catch (e) {
      if (!(e instanceof ShortReserve)) throw e;
    }

    const code = await this.inventory.diagnose(this.db, { offerId: req.offerId, holderId, qty, serials, now });
    if (code === 'NOT_FOUND') throw new DomainError('NOT_FOUND', 404, 'offer not found');
    if (code === 'LIMIT_REACHED' && isGift) throw new DomainError('GIFT_NOT_ALLOWED', 409, GIFT_REFUSED);
    throw new DomainError(code, 409);
  }

  async get(user: AuthUser, id: string): Promise<ReservationView> {
    const r = await this.reservations.findForBuyer(this.db, id, user.id);
    if (!r) throw new DomainError('RESERVATION_NOT_FOUND', 404, 'reservation not found');
    const lapsed = r.status === 'held' && r.expiresAt.getTime() <= this.clock.now().getTime();
    return {
      reservationId: r.id,
      offerId: r.offerId,
      holderIsGift: r.holderId !== r.buyerId,
      serials: r.stockType === 'numbered' ? r.serials : null,
      qty: r.qty,
      expiresAt: r.expiresAt.toISOString(),
      status: lapsed ? 'expired' : r.status,
      offerTitle: r.offerTitle,
      priceCents: r.priceCents,
      orderId: r.orderId,
    };
  }
}
