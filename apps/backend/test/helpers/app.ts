import 'reflect-metadata';
import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getTableName, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { AppModule } from '../../src/app.module.js';
import { CLOCK, ControllableClock } from '../../src/clock/clock.js';
import { env } from '../../src/config/env.js';
import { createDb, type Db, PG_POOL } from '../../src/db/db.module.js';
import { runMigrations } from '../../src/db/migrate.js';
import * as schema from '../../src/db/schema.js';

export interface TestApp {
  app: INestApplication;
  clock: ControllableClock;
  db: Db;
  close(): Promise<void>;
}

const tableNames = (Object.values(schema) as unknown[])
  .filter((v): v is PgTable => v instanceof PgTable)
  .map((t) => `"${getTableName(t)}"`);

let migrated: Promise<void> | undefined;

export interface BootOptions {
  /** Test-only controllers (e.g. a stub admin route), so fakes never ship in AppModule. */
  extraControllers?: Type[];
}

/** Nest app on the test database with a ControllableClock; every call starts from empty tables. */
export async function bootTestApp(opts: BootOptions = {}): Promise<TestApp> {
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL_TEST });
  try {
    const db = createDb(pool);
    migrated ??= runMigrations(db);
    await migrated;
    await db.execute(sql.raw(`truncate ${tableNames.join(', ')} restart identity cascade`));

    const clock = new ControllableClock();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule], controllers: opts.extraControllers ?? [] })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .overrideProvider(PG_POOL)
      .useValue(pool)
      .compile();
    const app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();

    // Closing the app ends the pool (DbModule shutdown hook).
    return { app, clock, db, close: () => app.close() };
  } catch (e) {
    // Without this an open pool keeps the Vitest worker alive and hides the real failure.
    await pool.end();
    throw e;
  }
}
