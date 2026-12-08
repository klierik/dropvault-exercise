import { type AdminOrderDetail, AdminOrderListQuery, type AdminOrderPage } from '@dropvault/contracts';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../auth/roles.decorator.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { adminOrderNotFound, AdminOrdersService } from './admin-orders.service.js';

const Uuid = z.uuid();

@Roles('admin')
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  @Get()
  list(@Query(new ZodPipe(AdminOrderListQuery)) q: AdminOrderListQuery): Promise<AdminOrderPage> {
    return this.orders.list(q);
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<AdminOrderDetail> {
    // A malformed id is "not found", the same as an unknown one.
    if (!Uuid.safeParse(id).success) throw adminOrderNotFound();
    return this.orders.get(id);
  }
}
