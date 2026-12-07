import pg from 'pg';
import { env } from '../config/env.js';
import { createDb } from '../db/db.module.js';
import { runMigrations } from '../db/migrate.js';
import { runSeed } from './seed.js';

// `pnpm --filter backend seed`: migrate, then wipe and reseed DATABASE_URL.
const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
try {
  const db = createDb(pool);
  await runMigrations(db);
  // The one wall-clock read outside the clock module: the seed is not inventory logic, it only places demo
  // drops relative to the moment it runs. Everything else takes time from CLOCK.
  const summary = await runSeed(db, new Date());
  console.log(JSON.stringify(summary));
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
