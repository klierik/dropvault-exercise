import type { AdminOrderDetail, AdminOrderListQuery, AdminOrderPage } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { DomainError } from '../common/domain-error.js';
import { AdminOrdersRepository } from './admin-orders.repository.js';

export const adminOrderNotFound = () => new DomainError('NOT_FOUND', 404, 'order not found');

@Injectable()
export class AdminOrdersService {
  constructor(private readonly orders: AdminOrdersRepository) {}

  list(q: AdminOrderListQuery): Promise<AdminOrderPage> {
    return this.orders.list(q);
  }

  async get(id: string): Promise<AdminOrderDetail> {
    const order = await this.orders.detail(id);
    if (!order) throw adminOrderNotFound();
    return order;
  }
}
