import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from '../config/env.js';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Connections per pool: room for parallel reserve transactions (each holds one for its whole length). */
export const POOL_MAX = 30;

export const PG_POOL = Symbol('PG_POOL');
export const DB = Symbol('DB');

export function createDb(pool: pg.Pool): Db {
  return drizzle(pool, { schema });
}

/** Runs fn in one transaction; commits on resolve, rolls back on throw. */
export function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}

@Global()
@Module({
  providers: [
    { provide: PG_POOL, useFactory: () => new pg.Pool({ connectionString: env.DATABASE_URL, max: POOL_MAX }) },
    { provide: DB, inject: [PG_POOL], useFactory: createDb },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
