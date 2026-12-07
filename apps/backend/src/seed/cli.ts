import pg from 'pg';
import { env } from '../config/env.js';
import { createDb } from '../db/db.module.js';
import { runMigrations } from '../db/migrate.js';
import { seedTarget } from './guard.js';
import { runSeed } from './seed.js';

// `pnpm --filter backend seed`: migrate, then wipe and reseed DATABASE_URL (local hosts only, see guard.ts).
let target: string;
try {
  target = seedTarget(env.DATABASE_URL, env.SEED_ALLOW_REMOTE);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
console.log(`Seeding ${target} (all existing data is wiped)`);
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
