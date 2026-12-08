import { OfferListQuery, type Category, type DropState } from '@dropvault/contracts';

export type CatalogSort = OfferListQuery['sort'];

/** Catalog filters as the page holds them; the URL is their only store. Prices in cents. */
export interface CatalogFilters {
  q: string | null;
  gameIds: string[];
  category: Category | null;
  priceMin: number | null;
  priceMax: number | null;
  state: DropState | null;
  opensFrom: string | null;
  opensTo: string | null;
  page: number;
  sort: CatalogSort;
}

export const EMPTY_FILTERS: CatalogFilters = {
  q: null,
  gameIds: [],
  category: null,
  priceMin: null,
  priceMax: null,
  state: null,
  opensFrom: null,
  opensTo: null,
  page: 1,
  sort: 'opens_at',
};

const toCents = (major: number): number => Math.round(major * 100);
const toMajor = (cents: number): string => (cents / 100).toFixed(2);

/** Filters → URL (same keys the API takes, so the search string is sent as is). Defaults are left out. */
export function filtersToSearch(f: CatalogFilters): URLSearchParams {
  const s = new URLSearchParams();
  if (f.q?.trim()) s.set('q', f.q.trim());
  if (f.gameIds.length > 0) s.set('gameIds', f.gameIds.join(','));
  if (f.category) s.set('category', f.category);
  if (f.priceMin !== null) s.set('priceMin', toMajor(f.priceMin));
  if (f.priceMax !== null) s.set('priceMax', toMajor(f.priceMax));
  if (f.state) s.set('state', f.state);
  if (f.opensFrom) s.set('opensFrom', f.opensFrom);
  if (f.opensTo) s.set('opensTo', f.opensTo);
  if (f.page !== EMPTY_FILTERS.page) s.set('page', String(f.page));
  if (f.sort !== EMPTY_FILTERS.sort) s.set('sort', f.sort);
  return s;
}

/**
 * URL → filters. Each key is checked alone against the API's own schema and dropped when invalid:
 * a stale or hand-edited link shows the catalog with fewer filters, never a 400 error page.
 */
export function searchToFilters(s: URLSearchParams): CatalogFilters {
  const read = <K extends keyof typeof OfferListQuery.shape>(key: K): OfferListQuery[K] | undefined => {
    const parsed = OfferListQuery.shape[key].safeParse(s.get(key) ?? undefined);
    // Indexing the shape by a generic key widens the result to the union of all fields; the key fixes it.
    return parsed.success ? (parsed.data as OfferListQuery[K]) : undefined;
  };
  const priceMin = read('priceMin');
  const priceMax = read('priceMax');
  return {
    q: read('q') ?? null,
    gameIds: read('gameIds') ?? [],
    category: read('category') ?? null,
    priceMin: priceMin === undefined ? null : toCents(priceMin),
    priceMax: priceMax === undefined ? null : toCents(priceMax),
    state: read('state') ?? null,
    opensFrom: read('opensFrom')?.toISOString() ?? null, // instant parses to a Date; keep the URL's UTC form
    opensTo: read('opensTo')?.toISOString() ?? null,
    page: read('page') ?? EMPTY_FILTERS.page,
    sort: read('sort') ?? EMPTY_FILTERS.sort,
  };
}
