import pg from 'pg';
import { env } from '../../src/config/env.js';

/** Creates the integration-test database (DATABASE_URL_TEST) if it does not exist yet. */
export default async function setup(): Promise<void> {
  const name = new URL(env.DATABASE_URL_TEST).pathname.slice(1);
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  try {
    await client.connect();
  } catch (e) {
    throw new Error(`Backend tests need Postgres (${new URL(env.DATABASE_URL).host}). Start it: docker compose up -d postgres`, {
      cause: e,
    });
  }
  try {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (!rowCount) await client.query(`create database "${name.replaceAll('"', '""')}"`);
  } finally {
    await client.end();
  }
}
