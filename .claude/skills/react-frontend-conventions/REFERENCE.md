# React frontend conventions: code examples

Examples for the rules in [SKILL.md](SKILL.md). The rules win if the two ever disagree.

## Example: a list page with a URL filter and countdowns

```tsx
// features/catalog/useOffers.ts
import { useQuery } from '@tanstack/react-query';
import type { OfferListQuery, OfferPage } from '@dropvault/contracts';
import { api } from '../../api/client';
import { filtersToSearch } from './query-params';

export const offersKey = (f: OfferListQuery) => ['offers', f] as const;   // exported: mutations invalidate it

export function useOffers(f: OfferListQuery) {
  return useQuery({
    queryKey: offersKey(f),
    queryFn: () => api<OfferPage>(`/offers?${filtersToSearch(f)}`),   // server filters; never filter a full list client-side
  });
}

// features/catalog/UpcomingPage.tsx
import { useSearchParams } from 'react-router-dom';
import { Countdown, MultiSelect, OfferCard, EmptyState, ErrorState, Skeleton } from '../../ui';   // never @mantine/core
import { searchToFilters, filtersToSearch } from './query-params';
import { useOffers } from './useOffers';

export function UpcomingPage() {
  const [params, setParams] = useSearchParams();                 // filter state lives in the URL → survives reload
  const filters = { ...searchToFilters(params), state: 'upcoming' as const };
  const { data, isPending, error } = useOffers(filters);
  // …render MultiSelect bound to filters.gameIds → setParams(filtersToSearch(next), { replace: true })
  // …each card: <Countdown to={offer.opensAt} />   (Countdown runs on useServerNow, not Date.now)
}
```
