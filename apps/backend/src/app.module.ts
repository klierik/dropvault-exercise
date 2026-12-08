import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ClockModule } from './clock/clock.js';
import { ErrorFilter } from './common/error.filter.js';
import { ServerNowMiddleware } from './common/server-now.middleware.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health.controller.js';
import { OrdersModule } from './orders/orders.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';
import { SweeperModule } from './sweeper/sweeper.module.js';

@Module({
  imports: [ClockModule, DbModule, AuthModule, CatalogModule, ReservationsModule, PaymentsModule, OrdersModule, AdminModule, SweeperModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: ErrorFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ServerNowMiddleware).forRoutes('*path');
  }
}
