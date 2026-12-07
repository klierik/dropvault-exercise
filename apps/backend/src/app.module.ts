import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ClockModule } from './clock/clock.js';
import { ErrorFilter } from './common/error.filter.js';
import { ServerNowMiddleware } from './common/server-now.middleware.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [ClockModule, DbModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: ErrorFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ServerNowMiddleware).forRoutes('*path');
  }
}
