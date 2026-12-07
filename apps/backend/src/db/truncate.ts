import { getTableName, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { Db } from './db.module.js';
import * as schema from './schema.js';

const tableNames = (Object.values(schema) as unknown[])
  .filter((v): v is PgTable => v instanceof PgTable)
  .map((t) => `"${getTableName(t)}"`);

/** Empties every application table (cascade, identities reset). Used by the seed and by bootTestApp. */
export async function truncateAll(db: Pick<Db, 'execute'>): Promise<void> {
  await db.execute(sql.raw(`truncate ${tableNames.join(', ')} restart identity cascade`));
}
