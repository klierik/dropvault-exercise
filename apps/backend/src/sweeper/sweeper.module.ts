import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { SweeperRepository } from './sweeper.repository.js';
import { SweeperService } from './sweeper.service.js';

@Module({
  imports: [InventoryModule, PaymentsModule],
  providers: [SweeperService, SweeperRepository],
  exports: [SweeperService],
})
export class SweeperModule {}
