import type { Game, OfferDetail, OfferListQuery, OfferPage, OfferSummary, UnitCell } from '@dropvault/contracts';
import { Injectable } from '@nestjs/common';
import { asc, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module.js';
import { games } from '../db/schema.js';
import { availableUnitPredicate, dropStateSql } from '../inventory/state.sql.js';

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

/** Read-only. Every count and state comes from units at $now, through the shared predicate (state.sql.ts). */
@Injectable()
export class CatalogRepository {
  listGames(db: Db): Promise<Game[]> {
    return db.select({ id: games.id, name: games.name, slug: games.slug }).from(games).orderBy(asc(games.name), asc(games.id));
  }

  /**
   * Offers with derived state and available count, filtered and paged. The filters apply to the derived state too,
   * so they sit outside the CTE. Total is a second count over the same filters and $now: a window count would
   * return no row on a page past the end.
   */
  async listOffers(db: Db, q: OfferListQuery, now: Date): Promise<OfferPage> {
    const where = this.filters(q);
    const offset = (q.page - 1) * q.pageSize;
    const { rows } = await db.execute<OfferRow>(
      sql`${this.offersCte(now)} select * from s where ${where} order by ${ORDER[q.sort]} limit ${q.pageSize} offset ${offset}`,
    );
    const { rows: count } = await db.execute<{ total: number }>(
      sql`${this.offersCte(now)} select count(*)::int as total from s where ${where}`,
    );
    return { items: rows.map(summary), total: count[0]!.total, page: q.page, pageSize: q.pageSize };
  }

  async getOffer(db: Db, id: string, now: Date): Promise<OfferDetail | null> {
    const { rows } = await db.execute<OfferRow>(sql`${this.offersCte(now)} select * from s where id = ${id}`);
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

  private offersCte(now: Date): SQL {
    const available = sql`coalesce(a.available, 0)`;
    return sql`with s as (
      select o.id, o.title, o.game_id, g.name as game_name, o.category, o.price_cents, o.stock_type, o.stock_total,
             ${available} as available, o.opens_at, o.ends_at, ${dropStateSql(now, available, 'o')} as state,
             o.paused_at is not null as paused, o.per_player_limit, o.description, o.reservation_ttl_seconds
      from offers o
      join games g on g.id = o.game_id
      left join (
        select offer_id, count(*) filter (where ${availableUnitPredicate(now)})::int as available
        from units group by offer_id
      ) a on a.offer_id = o.id
    )`;
  }

  private filters(q: OfferListQuery): SQL {
    const f: SQL[] = [sql`true`];
    if (q.q) f.push(sql`title ilike ${likePattern(q.q)} escape '\\'`);
    if (q.gameIds) f.push(sql`game_id = any(${sql`${`{${q.gameIds.join(',')}}`}::uuid[]`})`);
    if (q.category) f.push(sql`category = ${q.category}`);
    if (q.priceMin !== undefined) f.push(sql`price_cents >= ${cents(q.priceMin)}`);
    if (q.priceMax !== undefined) f.push(sql`price_cents <= ${cents(q.priceMax)}`);
    if (q.state) f.push(sql`state = ${q.state}`);
    if (q.opensFrom) f.push(sql`opens_at >= ${q.opensFrom}`);
    if (q.opensTo) f.push(sql`opens_at <= ${q.opensTo}`);
    return sql.join(f, sql` and `);
  }
}
