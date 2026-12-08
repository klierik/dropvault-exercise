import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { AdminOffersController } from './admin-offers.controller.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersRepository } from './admin-orders.repository.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';

@Module({
  imports: [CatalogModule, InventoryModule],
  controllers: [AdminOffersController, AdminOrdersController],
  providers: [AdminService, AdminRepository, AdminOrdersService, AdminOrdersRepository],
})
export class AdminModule {}
