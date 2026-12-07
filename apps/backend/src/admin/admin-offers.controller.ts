import { CreateOfferRequest, type OfferDetail, type OfferSummary, type StockView } from '@dropvault/contracts';
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../auth/roles.decorator.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AdminService } from './admin.service.js';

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
  stock(@Param('id', new ZodPipe(z.uuid())) id: string): Promise<StockView> {
    return this.admin.stock(id);
  }
}
