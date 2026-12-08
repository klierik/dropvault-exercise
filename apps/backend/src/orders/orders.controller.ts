import type { OrderView, PurchaseItem } from '@dropvault/contracts';
import { Controller, Get, Param } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/token.js';
import { orderNotFound, OrdersService } from './orders.service.js';

const Uuid = z.uuid();

// Logged-in players and admins alike; admins get no bypass here (their order views live under /admin).
@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('orders/:id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<OrderView> {
    // A malformed id is "not found" too, so ids cannot be probed by their shape.
    if (!Uuid.safeParse(id).success) throw orderNotFound();
    return this.orders.get(user, id);
  }

  @Get('me/purchases')
  purchases(@CurrentUser() user: AuthUser): Promise<PurchaseItem[]> {
    return this.orders.purchases(user);
  }
}
