import type { MyReservation, ReservationView, ReserveRequest, ReserveResponse } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/token.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { InflightLimiter } from '../common/inflight-limiter.js';
import { DB, type Db, withTx } from '../db/db.module.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { ReservationsRepository } from './reservations.repository.js';

/** Same message for "no such recipient" and "recipient at limit": a buyer must not probe accounts or purchases. */
const GIFT_REFUSED = 'Gift not possible: the recipient is unavailable or already holds the maximum for this drop';

/**
 * Reserve requests one user may have in flight at once. Same-holder requests queue on one advisory lock, each
 * holding a pool connection while it waits; without a cap one player firing 100 requests would occupy the pool.
 */
export const RESERVE_MAX_INFLIGHT_PER_USER = 3;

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

  private readonly inflight = new InflightLimiter(RESERVE_MAX_INFLIGHT_PER_USER);

  /** Checked before any database work, so a refused request never takes a pool connection. */
  async reserve(user: AuthUser, req: ReserveRequest): Promise<ReserveResponse> {
    if (!this.inflight.tryAcquire(user.id)) {
      throw new DomainError('TOO_MANY_REQUESTS', 429, 'too many reservation requests at once, retry shortly');
    }
    try {
      return await this.reserveAdmitted(user, req);
    } finally {
      this.inflight.release(user.id);
    }
  }

  private async reserveAdmitted(user: AuthUser, req: ReserveRequest): Promise<ReserveResponse> {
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

    let holderId: string | null = user.id;
    if (isGift) holderId = (await this.reservations.findUserByEmail(this.db, req.giftEmail!))?.id ?? null;

    // An unknown recipient skips the transaction (there is no one to hold units) and goes straight to the same
    // diagnose as a refused known one, so the answer never depends on whether the account exists.
    if (holderId !== null) {
      const numbered = offer.stockType === 'numbered';
      const recordSerials = numbered && serials === null;
      const reserved = await this.tryReserve({ buyerId: user.id, holderId, offerId: req.offerId, qty, serials, now, recordSerials });
      if (reserved) {
        return {
          reservationId: reserved.id,
          offerId: req.offerId,
          holderIsGift: isGift,
          serials: numbered ? reserved.serials : null,
          qty,
          expiresAt: reserved.expiresAt.toISOString(),
        };
      }
    }

    const code = await this.inventory.diagnose(this.db, {
      offerId: req.offerId,
      holderId,
      qty,
      serials,
      now,
      gift: isGift,
    });
    if (code === 'NOT_FOUND') throw new DomainError('NOT_FOUND', 404, 'offer not found');
    if (code === 'LIMIT_REACHED' && isGift) throw new DomainError('GIFT_NOT_ALLOWED', 409, GIFT_REFUSED);
    throw new DomainError(code, 409);
  }

  /**
   * One transaction: holder lock, then the 'held' row (units.reservation_id is an immediate FK to it), then the
   * find-and-reserve statement. Null when too few units were reserved; the throw rolls everything back.
   */
  private async tryReserve(p: {
    buyerId: string;
    holderId: string;
    offerId: string;
    qty: number;
    serials: number[] | null;
    now: Date;
    /** Numbered "any available": store the serials the statement chose. */
    recordSerials: boolean;
  }): Promise<{ id: string; serials: number[]; expiresAt: Date } | null> {
    try {
      return await withTx(this.db, async (tx) => {
        await this.inventory.lockHolder(tx, p.holderId, p.offerId);
        const held = await this.reservations.insertHeld(tx, p);
        if (!held) throw new ShortReserve();
        const got = await this.inventory.reserveUnits(tx, { ...p, reservationId: held.id, reservedUntil: held.expiresAt });
        if (got.length < p.qty) throw new ShortReserve();
        if (p.recordSerials) await this.reservations.setSerials(tx, held.id, got);
        return { id: held.id, serials: got, expiresAt: held.expiresAt };
      });
    } catch (e) {
      if (e instanceof ShortReserve) return null;
      throw e;
    }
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

  async mine(user: AuthUser): Promise<MyReservation[]> {
    const rows = await this.reservations.listHeldForBuyer(this.db, user.id, this.clock.now());
    return rows.map((r) => {
      const holderIsGift = r.holderId !== user.id;
      return {
        reservationId: r.id,
        offerId: r.offerId,
        offerTitle: r.offerTitle,
        qty: r.qty,
        serials: r.serials,
        priceCents: r.priceCents,
        expiresAt: r.expiresAt.toISOString(),
        holderIsGift,
        ...(holderIsGift ? { giftRecipientEmail: r.holderEmail } : {}),
        orderId: r.orderId,
      };
    });
  }
}
