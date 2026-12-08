import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { env } from './config/env.js';
import { DB, type Db } from './db/db.module.js';
import { runMigrations } from './db/migrate.js';
import { SweeperService } from './sweeper/sweeper.service.js';

async function bootstrap(): Promise<void> {
  // rawBody: webhook signatures are verified over the exact bytes received.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableShutdownHooks();
  await runMigrations(app.get<Db>(DB));
  await app.listen(env.PORT);
  // Started here, not in the module: integration tests boot the app without it and call runOnce themselves.
  app.get(SweeperService).start(env.SWEEP_INTERVAL_MS);
  new Logger('Bootstrap').log(`listening on :${env.PORT} (clock: ${env.CLOCK_MODE})`);
}

void bootstrap();
