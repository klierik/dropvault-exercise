import { type SQL, sql } from 'drizzle-orm';

const IDENT = /^[a-z_]+$/;

/** A fixed table alias from code, prefixed to a column; never a request value. */
const col = (alias: string | undefined, name: string): SQL => {
  if (alias === undefined) return sql.raw(name);
  if (!IDENT.test(alias)) throw new Error(`bad SQL alias: ${alias}`);
  return sql.raw(`${alias}.${name}`);
};

/**
 * THE definition of an available unit (design spec §5.2): free, or reserved with a hold that lapsed at or before
 * $now. Reserve, diagnose, stock counts and the catalog all use this, so expiry needs no timer and every view of
 * stock agrees with what a reserve would take.
 */
export const availableUnitPredicate = (now: Date, alias?: string): SQL =>
  sql`(${col(alias, 'status')} = 'free' or (${col(alias, 'status')} = 'reserved' and ${col(alias, 'reserved_until')} <= ${now}))`;

/**
 * A unit that counts toward its holder's per-player limit at $now: sold, or held by a hold that has not lapsed.
 * The reserve statement, its diagnostic read and GET /offers/:id/my-limit all use this, so the number a player
 * sees is the number the reserve enforces.
 */
export const countsTowardLimitPredicate = (now: Date, alias?: string): SQL =>
  sql`(${col(alias, 'status')} = 'sold' or (${col(alias, 'status')} = 'reserved' and ${col(alias, 'reserved_until')} > ${now}))`;

/**
 * Derived drop state (§5.3), precedence top-down: ended > sold_out > live > upcoming. `hasAvailable` is a boolean SQL
 * expression: does the offer row `offerAlias` have at least one available unit. A boolean, not a count, so a filter
 * can use EXISTS and stop at the first available unit. Paused is a separate flag, not a state.
 */
export const dropStateSql = (now: Date, hasAvailable: SQL, offerAlias = 'o'): SQL => sql`case
    when ${now} >= ${col(offerAlias, 'ends_at')} then 'ended'
    when not (${hasAvailable}) then 'sold_out'
    when ${col(offerAlias, 'opens_at')} <= ${now} then 'live'
    else 'upcoming' end`;
