import { type Game, type OfferDetail, OfferListQuery, type OfferPage, type UnitCell } from '@dropvault/contracts';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { OptionalUser } from '../auth/current-user.decorator.js';
import { Public } from '../auth/roles.decorator.js';
import type { AuthUser } from '../auth/token.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CatalogService } from './catalog.service.js';

const OfferId = new ZodPipe(z.uuid());

@Public() // spec §5.1: anonymous visitors browse the catalog; a valid cookie only adds reserved_by_me
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('games')
  games(): Promise<Game[]> {
    return this.catalog.games();
  }

  @Get('offers')
  offers(@Query(new ZodPipe(OfferListQuery)) q: OfferListQuery): Promise<OfferPage> {
    return this.catalog.offers(q);
  }

  @Get('offers/:id')
  offer(@Param('id', OfferId) id: string): Promise<OfferDetail> {
    return this.catalog.offer(id);
  }

  @Get('offers/:id/units')
  units(@Param('id', OfferId) id: string, @OptionalUser() user: AuthUser | null): Promise<UnitCell[]> {
    return this.catalog.units(id, user?.id ?? null);
  }
}
