import 'reflect-metadata';
import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { AppModule } from '../../src/app.module.js';
import { CLOCK, ControllableClock } from '../../src/clock/clock.js';
import { env } from '../../src/config/env.js';
import { createDb, type Db, PG_POOL, POOL_MAX } from '../../src/db/db.module.js';
import { runMigrations } from '../../src/db/migrate.js';
import { truncateAll } from '../../src/db/truncate.js';
import { PAYMENT_PROVIDER } from '../../src/payments/payment-provider.client.js';
import { TestApiModule } from '../../src/test-api/test-api.module.js';
import { FakePaymentProvider } from './fake-provider.js';

export interface TestApp {
  app: INestApplication;
  clock: ControllableClock;
  db: Db;
  /** Stands in for payment-mock in every integration test: no network. */
  provider: FakePaymentProvider;
  close(): Promise<void>;
}

let migrated: Promise<void> | undefined;

export interface BootOptions {
  /** Test-only controllers (e.g. a stub admin route), so fakes never ship in AppModule. */
  extraControllers?: Type[];
  /** Mount the test-only API (/__test/*), as a CLOCK_MODE=controllable process does. */
  testApi?: boolean;
}

/** Nest app on the test database with a ControllableClock; every call starts from empty tables. */
export async function bootTestApp(opts: BootOptions = {}): Promise<TestApp> {
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL_TEST, max: POOL_MAX });
  try {
    const db = createDb(pool);
    migrated ??= runMigrations(db);
    await migrated;
    await truncateAll(db);

    const clock = new ControllableClock();
    const provider = new FakePaymentProvider();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule, ...(opts.testApi ? [TestApiModule] : [])], controllers: opts.extraControllers ?? [] })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .overrideProvider(PG_POOL)
      .useValue(pool)
      .overrideProvider(PAYMENT_PROVIDER)
      .useValue(provider)
      .compile();
    const app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();

    // Closing the app ends the pool (DbModule shutdown hook).
    return { app, clock, db, provider, close: () => app.close() };
  } catch (e) {
    // Without this an open pool keeps the Vitest worker alive and hides the real failure.
    await pool.end();
    throw e;
  }
}
