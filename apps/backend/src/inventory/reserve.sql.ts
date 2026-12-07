import { type SQL, sql } from 'drizzle-orm';
import { availableUnitPredicate } from '../catalog/state.sql.js';

/** Postgres int[] literal, or NULL. Serials are validated ints, so the literal cannot carry anything else. */
export const intArray = (xs: number[] | null): SQL =>
  xs === null ? sql`null::int[]` : sql`${`{${xs.map((x) => Math.trunc(x)).join(',')}}`}::int[]`;

/**
 * Statement 1 of a reserve (design spec §6.2): serialize concurrent requests for the same holder and offer.
 *
 * Why this is its own statement and not part of FIND_AND_RESERVE: under READ COMMITTED every statement takes its
 * snapshot when it starts. If the lock were taken inside statement 2, `owned` would be counted from a snapshot
 * older than a competing transaction of the same holder that just committed, and 20 parallel requests from one
 * player could pass the per-player limit. Taking the lock first means statement 2 starts after the competitor
 * commits and counts its units. The lock is released at commit/rollback.
 */
export const holderLockSql = (holderId: string, offerId: string): SQL =>
  sql`select pg_advisory_xact_lock(hashtextextended(${holderId} || ':' || ${offerId}, 0))`;

export interface FindAndReserveParams {
  offerId: string;
  holderId: string;
  reservationId: string;
  qty: number;
  /** Explicit serials (numbered); null = any available (pooled, or numbered "any"). */
  serials: number[] | null;
  now: Date;
  /** The reservation row's expires_at, so units and reservation lapse at the same instant. */
  reservedUntil: Date;
}

/**
 * Statement 2 (§6.2): find and reserve in one statement. Every guard is in the WHERE:
 * - the drop is open, not ended, not paused at $now (offer row `o`);
 * - the holder's sold + unlapsed held units plus $qty stay within offers.per_player_limit, read on every request;
 * - a unit is available iff free, or reserved with reserved_until <= $now (expiry needs no timer).
 *
 * No oversell or double serial: each unit is one row, FOR UPDATE ... SKIP LOCKED lets one transaction lock it,
 * and Postgres re-checks the WHERE on the latest row version after locking, so a unit a committed competitor
 * took is excluded. Known false negative: a row locked by a transaction that later rolls back is skipped, so
 * under contention a request may get 409 although a unit frees a moment later (DECISIONS.md). Fewer rows than
 * $qty → the caller rolls back (all-or-nothing).
 */
export const findAndReserveSql = (p: FindAndReserveParams): SQL => sql`
  with o as (
    select per_player_limit from offers
    where id = ${p.offerId} and opens_at <= ${p.now} and ends_at > ${p.now} and paused_at is null
  ), owned as (
    select count(*)::int as n from units
    where offer_id = ${p.offerId} and holder_id = ${p.holderId}
      and (status = 'sold' or (status = 'reserved' and reserved_until > ${p.now}))
  ), picked as (
    select u.id from units u, o, owned
    where u.offer_id = ${p.offerId}
      and ${availableUnitPredicate(p.now, 'u')}
      and owned.n + ${p.qty}::int <= o.per_player_limit
      and (${intArray(p.serials)} is null or u.serial = any(${intArray(p.serials)}))
    order by u.serial
    limit ${p.qty}::int
    for update of u skip locked
  )
  update units set status = 'reserved', holder_id = ${p.holderId}, reservation_id = ${p.reservationId},
         reserved_until = ${p.reservedUntil}
  from picked where units.id = picked.id
  returning units.serial`;
