import { Module } from '@nestjs/common';
import { InventoryRepository } from './inventory.repository.js';

@Module({
  providers: [InventoryRepository],
  exports: [InventoryRepository],
})
export class InventoryModule {}
