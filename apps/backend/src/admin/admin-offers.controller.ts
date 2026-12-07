import { CreateOfferRequest, type OfferDetail, type OfferSummary, type StockView, UpdateOfferRequest } from '@dropvault/contracts';
import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../auth/roles.decorator.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AdminService } from './admin.service.js';

const OfferId = new ZodPipe(z.uuid());

@Roles('admin')
@Controller('admin/offers')
export class AdminOffersController {
  constructor(private readonly admin: AdminService) {}

  @Post()
  create(@Body(new ZodPipe(CreateOfferRequest)) body: CreateOfferRequest): Promise<OfferDetail> {
    return this.admin.create(body);
  }

  @Get()
  list(): Promise<OfferSummary[]> {
    return this.admin.list();
  }

  @Get(':id/stock')
  stock(@Param('id', OfferId) id: string): Promise<StockView> {
    return this.admin.stock(id);
  }

  @Patch(':id')
  update(@Param('id', OfferId) id: string, @Body(new ZodPipe(UpdateOfferRequest)) body: UpdateOfferRequest): Promise<OfferDetail> {
    return this.admin.update(id, body);
  }

  @Post(':id/pause')
  @HttpCode(200)
  pause(@Param('id', OfferId) id: string): Promise<OfferDetail> {
    return this.admin.pause(id);
  }

  @Post(':id/resume')
  @HttpCode(200)
  resume(@Param('id', OfferId) id: string): Promise<OfferDetail> {
    return this.admin.resume(id);
  }
}
