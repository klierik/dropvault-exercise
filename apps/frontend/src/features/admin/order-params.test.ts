import { describe, expect, it } from 'vitest';
import { orderFiltersToSearch, searchToOrderFilters } from './order-params';

const OFFER = '2d8f4e3a-5f6c-4b7d-8e8f-9a0b1c2d3e4f';

describe('order filters in the URL', () => {
  it('round-trips every filter', () => {
    const f = { offerId: OFFER, status: 'confirmed' as const, page: 3 };
    expect(searchToOrderFilters(orderFiltersToSearch(f))).toEqual(f);
  });

  it('leaves page 1 and empty filters out of the URL', () => {
    expect(orderFiltersToSearch({ page: 1 }).toString()).toBe('');
  });

  it('drops hand-edited keys the API would refuse', () => {
    expect(searchToOrderFilters(new URLSearchParams('status=bogus&page=x&offerId=nope'))).toEqual({ page: 1 });
  });
});
