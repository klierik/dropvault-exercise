import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { AdminOffersController } from './admin-offers.controller.js';
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';

@Module({
  imports: [CatalogModule, InventoryModule],
  controllers: [AdminOffersController],
  providers: [AdminService, AdminRepository],
})
export class AdminModule {}
