// The seed truncates every table of the database it points at. Hosts that can only be a developer's own
// Postgres (or the compose service) pass; anything else needs SEED_ALLOW_REMOTE=true.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'postgres']);

/** Returns `host[:port]/database` for logging (never credentials); throws for a non-local host without the override. */
export function seedTarget(databaseUrl: string, allowRemote: boolean): string {
  const url = new URL(databaseUrl);
  const target = `${url.host}${url.pathname}`;
  if (!LOCAL_HOSTS.has(url.hostname) && !allowRemote) {
    throw new Error(`Refusing to wipe and reseed ${target}: not a local database. Set SEED_ALLOW_REMOTE=true to override.`);
  }
  return target;
}
