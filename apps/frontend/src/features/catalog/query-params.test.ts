import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, filtersToSearch, searchToFilters, type CatalogFilters } from './query-params';

const GAME_A = '0b6f2c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const GAME_B = '1c7e3d2f-4e5b-4a6c-9d7e-8f9a0b1c2d3e';

describe('catalog query params', () => {
  it('round-trips every filter, with several games and prices in major units', () => {
    const f: CatalogFilters = {
      q: 'gem',
      gameIds: [GAME_A, GAME_B],
      category: 'skin',
      priceMin: 999,
      priceMax: 2000,
      state: 'live',
      opensFrom: '2026-12-10T14:30:00.000Z',
      opensTo: '2026-12-12T23:00:00.000Z',
      page: 3,
      sort: '-price',
    };
    const search = filtersToSearch(f);
    expect(search.get('gameIds')).toBe(`${GAME_A},${GAME_B}`);
    expect(search.get('priceMin')).toBe('9.99');
    expect(search.get('priceMax')).toBe('20.00');
    expect(searchToFilters(search)).toEqual(f);
  });

  it('leaves defaults out of the URL', () => {
    expect(filtersToSearch(EMPTY_FILTERS).toString()).toBe('');
  });

  it('drops hand-edited or stale values instead of failing the page', () => {
    const f = searchToFilters(new URLSearchParams('category=hats&page=-2&priceMin=abc&gameIds=nope&state=live&sort=x'));
    expect(f).toEqual({ ...EMPTY_FILTERS, state: 'live' });
  });
});
