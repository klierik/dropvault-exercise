import type { Game, OfferDetail, OfferListQuery, OfferPage, UnitCell } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { DB, type Db } from '../db/db.module.js';
import { CatalogRepository } from './catalog.repository.js';

@Injectable()
export class CatalogService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly repo: CatalogRepository,
  ) {}

  games(): Promise<Game[]> {
    return this.repo.listGames(this.db);
  }

  offers(q: OfferListQuery): Promise<OfferPage> {
    return this.repo.listOffers(this.db, q, this.clock.now());
  }

  async offer(id: string): Promise<OfferDetail> {
    const offer = await this.repo.getOffer(this.db, id, this.clock.now());
    if (!offer) throw new DomainError('NOT_FOUND', 404, 'offer not found');
    return offer;
  }

  async units(id: string, viewerId: string | null): Promise<UnitCell[]> {
    const now = this.clock.now();
    const offer = await this.repo.getOffer(this.db, id, now);
    if (!offer) throw new DomainError('NOT_FOUND', 404, 'offer not found');
    if (offer.stockType !== 'numbered') throw new DomainError('VALIDATION', 400, 'only numbered offers have a serial grid');
    return this.repo.units(this.db, id, viewerId, now);
  }
}
