import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Game, OfferPage } from '@dropvault/contracts';
import { api } from '../../api/client';
import { filtersToSearch, type CatalogFilters } from './query-params';

export const offersKeyRoot = ['offers'] as const;
export const offersKey = (f: CatalogFilters) => [...offersKeyRoot, f] as const;

/** One catalog page, filtered and paged by the server. */
export function useOffers(f: CatalogFilters) {
  return useQuery({
    queryKey: offersKey(f),
    queryFn: () => {
      const qs = filtersToSearch(f).toString();
      return api<OfferPage>(qs ? `/offers?${qs}` : '/offers');
    },
    // Keep the old cards on screen while the next filter or page loads, instead of flashing a skeleton.
    placeholderData: keepPreviousData,
  });
}

export const gamesKey = ['games'] as const;

export function useGames() {
  return useQuery({ queryKey: gamesKey, queryFn: () => api<Game[]>('/games'), staleTime: 5 * 60_000 });
}
