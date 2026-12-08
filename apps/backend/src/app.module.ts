import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ClockModule } from './clock/clock.js';
import { env } from './config/env.js';
import { ErrorFilter } from './common/error.filter.js';
import { ServerNowMiddleware } from './common/server-now.middleware.js';
import { DbModule } from './db/db.module.js';
import { FaviconController } from './favicon.controller.js';
import { HealthController } from './health.controller.js';
import { OrdersModule } from './orders/orders.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';
import { SweeperModule } from './sweeper/sweeper.module.js';
import { TestApiModule } from './test-api/test-api.module.js';

@Module({
  imports: [
    ClockModule,
    DbModule,
    AuthModule,
    CatalogModule,
    ReservationsModule,
    PaymentsModule,
    OrdersModule,
    AdminModule,
    SweeperModule,
    // Test harness (design spec §8): only in a controllable-clock process, never in a production config.
    ...(env.CLOCK_MODE === 'controllable' ? [TestApiModule] : []),
  ],
  controllers: [HealthController, FaviconController],
  providers: [{ provide: APP_FILTER, useClass: ErrorFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ServerNowMiddleware).forRoutes('*path');
  }
}
