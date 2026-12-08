import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MeReservationsController, ReservationsController } from './reservations.controller.js';
import { ReservationsRepository } from './reservations.repository.js';
import { ReservationsService } from './reservations.service.js';

@Module({
  imports: [InventoryModule],
  controllers: [ReservationsController, MeReservationsController],
  providers: [ReservationsService, ReservationsRepository],
})
export class ReservationsModule {}
