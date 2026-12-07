import type { CreateOfferRequest, OfferDetail, OfferSummary, StockView, UpdateOfferRequest } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { CatalogRepository } from '../catalog/catalog.repository.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { env } from '../config/env.js';
import { DB, type Db, withTx } from '../db/db.module.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { AdminRepository } from './admin.repository.js';

const notFound = () => new DomainError('NOT_FOUND', 404, 'offer not found');

@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly admin: AdminRepository,
    private readonly catalog: CatalogRepository,
    private readonly inventory: InventoryRepository,
  ) {}

  /** Offer and its units 1..stockTotal in one transaction: a drop never exists without its stock. */
  async create(req: CreateOfferRequest): Promise<OfferDetail> {
    const now = this.clock.now();
    const id = await withTx(this.db, async (tx) => {
      const ttl = req.reservationTtlSeconds ?? env.RESERVATION_TTL_SECONDS;
      const offer = await this.admin.insertOffer(tx, { ...req, reservationTtlSeconds: ttl }, now);
      if (!offer) throw new DomainError('VALIDATION', 400, 'gameId: unknown game');
      await this.inventory.createUnits(tx, offer.id, req.stockTotal);
      return offer.id;
    });
    return (await this.catalog.getOffer(this.db, id, now))!;
  }

  pause(id: string): Promise<OfferDetail> {
    const now = this.clock.now();
    return this.afterWrite(id, now, this.admin.setPaused(this.db, id, now));
  }

  resume(id: string): Promise<OfferDetail> {
    return this.afterWrite(id, this.clock.now(), this.admin.setPaused(this.db, id, null));
  }

  update(id: string, patch: UpdateOfferRequest): Promise<OfferDetail> {
    return this.afterWrite(id, this.clock.now(), this.admin.update(this.db, id, patch));
  }

  /** The offer as it is after a one-row write; 404 when the write found no offer. */
  private async afterWrite(id: string, now: Date, write: Promise<boolean>): Promise<OfferDetail> {
    if (!(await write)) throw notFound();
    const offer = await this.catalog.getOffer(this.db, id, now);
    if (!offer) throw notFound();
    return offer;
  }

  list(): Promise<OfferSummary[]> {
    return this.catalog.listAll(this.db, this.clock.now());
  }

  /** State and counts read in one repeatable-read snapshot, so they always agree with each other. */
  async stock(id: string): Promise<StockView> {
    const now = this.clock.now();
    return this.db.transaction(
      async (tx) => {
        const offer = await this.catalog.getOffer(tx, id, now);
        if (!offer) throw notFound();
        const c = await this.inventory.stockCounts(tx, id, now);
        return {
          offerId: id,
          stockTotal: offer.stockTotal,
          available: c.available,
          reserved: c.reserved,
          sold: c.sold,
          state: offer.state,
          paused: offer.paused,
          serverNow: now.toISOString(),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
