import type { Game, OfferDetail, OfferListQuery, OfferPage, OfferSummary, UnitCell } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { asc, type SQL, sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/db.module.js';
import { games } from '../db/schema.js';
import { availableUnitPredicate, countsTowardLimitPredicate, dropStateSql } from '../inventory/state.sql.js';

// A type alias, not an interface: db.execute needs an index-compatible row type.
type OfferRow = {
  id: string;
  title: string;
  game_id: string;
  game_name: string;
  category: OfferSummary['category'];
  price_cents: number;
  stock_type: OfferSummary['stockType'];
  stock_total: number;
  available: number;
  opens_at: Date | string;
  ends_at: Date | string;
  state: OfferSummary['state'];
  paused: boolean;
  per_player_limit: number;
  description: string;
  reservation_ttl_seconds: number;
};

const ORDER: Record<OfferListQuery['sort'], SQL> = {
  opens_at: sql`opens_at asc, id asc`,
  price: sql`price_cents asc, id asc`,
  '-price': sql`price_cents desc, id asc`,
};

/** The same order on the outer query's page alias `x`; the total-only row of an empty page has nulls and no order. */
const ORDER_X: Record<OfferListQuery['sort'], SQL> = {
  opens_at: sql`x.opens_at asc, x.id asc`,
  price: sql`x.price_cents asc, x.id asc`,
  '-price': sql`x.price_cents desc, x.id asc`,
};

/** LIKE metacharacters in the user's text match literally. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const cents = (major: number) => Math.round(major * 100);

const summary = (r: OfferRow): OfferSummary => ({
  id: r.id,
  title: r.title,
  gameId: r.game_id,
  gameName: r.game_name,
  category: r.category,
  priceCents: r.price_cents,
  stockType: r.stock_type,
  stockTotal: r.stock_total,
  available: r.available,
  opensAt: new Date(r.opens_at).toISOString(),
  endsAt: new Date(r.ends_at).toISOString(),
  state: r.state,
  paused: r.paused,
  perPlayerLimit: r.per_player_limit,
});

/** Offers joined with their game, narrowed by plain column filters only. No units are read here. */
const baseSql = (where: SQL): SQL => sql`
  select o.id, o.title, o.game_id, g.name as game_name, o.category, o.price_cents, o.stock_type, o.stock_total,
         o.opens_at, o.ends_at, o.paused_at is not null as paused, o.per_player_limit, o.description,
         o.reservation_ttl_seconds
  from offers o join games g on g.id = o.game_id
  where ${where}`;

/** Does offer row `alias` have an available unit (index scan on units(offer_id, status), stops at the first). */
const hasAvailableSql = (now: Date, alias: 'b'): SQL =>
  sql`exists (select 1 from units u where u.offer_id = ${sql.raw(alias)}.id and ${availableUnitPredicate(now, 'u')})`;

/** Adds the exact available count and derived state to the rows of `source` (a CTE name with baseSql columns). */
const enrichSql = (now: Date, source: SQL): SQL => sql`
  select s.*, a.available, ${dropStateSql(now, sql`a.available > 0`, 's')} as state
  from ${source} s
  cross join lateral (
    select count(*)::int as available from units u where u.offer_id = s.id and ${availableUnitPredicate(now, 'u')}
  ) a`;

/** Read-only. Every count and state comes from units at $now, through the shared predicate (inventory/state.sql.ts). */
@Injectable()
export class CatalogRepository {
  listGames(db: Db): Promise<Game[]> {
    return db.select({ id: games.id, name: games.name, slug: games.slug }).from(games).orderBy(asc(games.name), asc(games.id));
  }

  /**
   * Offers with derived state and available count, filtered and paged, in ONE statement (one snapshot, so `total`
   * and `items` agree). Cost is kept off the units table:
   * - plain column filters narrow `offers` before anything touches units;
   * - a `state` filter asks EXISTS (stops at the first available unit), never a full count;
   * - the exact available count is computed only for the rows of the page.
   * The total row is LEFT JOINed to the page, so a page past the end still returns `total`.
   */
  async listOffers(db: Db, q: OfferListQuery, now: Date): Promise<OfferPage> {
    const stateFilter = q.state
      ? sql`where ${dropStateSql(now, hasAvailableSql(now, 'b'), 'b')} = ${q.state}`
      : sql``;
    const { rows } = await db.execute<OfferRow & { total: number }>(sql`
      with b as (${baseSql(this.filters(q))}),
      f as (select * from b ${stateFilter}),
      p as (select * from f order by ${ORDER[q.sort]} limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize})
      select t.total, x.* from (select count(*)::int as total from f) t
      left join (${enrichSql(now, sql`p`)}) x on true
      order by ${ORDER_X[q.sort]}`);
    const items = rows.filter((r) => r.id !== null).map(summary);
    return { items, total: rows[0]!.total, page: q.page, pageSize: q.pageSize };
  }

  /** Every offer, unpaged (back office), newest opens_at first. */
  async listAll(db: Db, now: Date): Promise<OfferSummary[]> {
    const { rows } = await db.execute<OfferRow>(
      sql`with b as (${baseSql(sql`true`)}) ${enrichSql(now, sql`b`)} order by s.opens_at desc, s.id asc`,
    );
    return rows.map(summary);
  }

  async getOffer(db: Db | Tx, id: string, now: Date): Promise<OfferDetail | null> {
    const { rows } = await db.execute<OfferRow>(
      sql`with b as (${baseSql(sql`o.id = ${id}`)}) ${enrichSql(now, sql`b`)}`,
    );
    const r = rows[0];
    return r ? { ...summary(r), description: r.description, reservationTtlSeconds: r.reservation_ttl_seconds } : null;
  }

  /**
   * Serial grid. A lapsed hold is free. `reserved_by_me` means the viewer made the reservation (its buyer): for a
   * gift that is the buyer, who will pay for it, not the recipient, who must not learn of the gift before it is paid.
   * Anonymous viewers never see `reserved_by_me`.
   */
  async units(db: Db, offerId: string, viewerId: string | null, now: Date): Promise<UnitCell[]> {
    const { rows } = await db.execute<{ serial: number; state: UnitCell['state'] }>(sql`
      select u.serial, case
          when u.status = 'sold' then 'sold'
          when ${availableUnitPredicate(now, 'u')} then 'free'
          when r.buyer_id = ${viewerId}::uuid then 'reserved_by_me'
          else 'reserved_by_others' end as state
      from units u left join reservations r on r.id = u.reservation_id
      where u.offer_id = ${offerId} order by u.serial`);
    return rows;
  }

  /** Units of the offer that count toward `holderId`'s limit at $now (same predicate as the reserve statement). */
  async ownedCount(db: Db, offerId: string, holderId: string, now: Date): Promise<number> {
    const { rows } = await db.execute<{ n: number }>(sql`
      select count(*)::int as n from units
      where offer_id = ${offerId} and holder_id = ${holderId} and ${countsTowardLimitPredicate(now)}`);
    return rows[0]?.n ?? 0;
  }

  /** Plain column filters on `offers o`; the derived-state filter is applied separately (listOffers). */
  private filters(q: OfferListQuery): SQL {
    const f: SQL[] = [sql`true`];
    if (q.q) f.push(sql`o.title ilike ${likePattern(q.q)} escape '\\'`);
    if (q.gameIds) f.push(sql`o.game_id = any(${sql`${`{${q.gameIds.join(',')}}`}::uuid[]`})`);
    if (q.category) f.push(sql`o.category = ${q.category}`);
    if (q.priceMin !== undefined) f.push(sql`o.price_cents >= ${cents(q.priceMin)}`);
    if (q.priceMax !== undefined) f.push(sql`o.price_cents <= ${cents(q.priceMax)}`);
    if (q.opensFrom) f.push(sql`o.opens_at >= ${q.opensFrom}`);
    if (q.opensTo) f.push(sql`o.opens_at <= ${q.opensTo}`);
    return sql.join(f, sql` and `);
  }
}
