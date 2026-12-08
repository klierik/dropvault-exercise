import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Button, EmptyState, ErrorState, Group, Loader, OfferCard, Pagination, SimpleGrid, Skeleton, Stack, Title } from '../../ui';
import { Filters, type FilterChange } from './Filters';
import { filtersToSearch, searchToFilters, type CatalogFilters } from './query-params';
import { offersKeyRoot, useOffers } from './useOffers';

/** `/`: filters live in the URL (reload, share and Back keep them); the server filters and pages. */
export function CatalogPage() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => searchToFilters(params), [params]);
  const offers = useOffers(filters);
  const client = useQueryClient();
  // An opening countdown ran out: the server decides the new state (live, or still upcoming on clock skew).
  const refreshOnOpen = useCallback(() => void client.invalidateQueries({ queryKey: offersKeyRoot }), [client]);

  // Merged into the latest URL (not this render's `filters`), so two changes landing together both stick.
  const update = (patch: Partial<CatalogFilters>, { replace = false } = {}) =>
    setParams((prev) => filtersToSearch({ ...searchToFilters(prev), ...patch }), { replace });
  // A different filter set is a different result list: page 3 of the old one means nothing there.
  const changeFilters: FilterChange = (patch, opts) => update({ ...patch, page: 1 }, opts);

  return (
    <Stack gap="lg">
      <Group gap="sm">
        <Title order={2}>Drops</Title>
        {offers.isPlaceholderData && <Loader size="sm" role="status" aria-label="Updating results" />}
      </Group>
      <Filters value={filters} onChange={changeFilters} />
      {offers.isPending ? (
        <Skeleton lines={6} height={24} />
      ) : offers.error ? (
        <ErrorState error={offers.error} onRetry={() => void offers.refetch()} retrying={offers.isFetching} />
      ) : offers.data.items.length === 0 && offers.data.total > 0 ? (
        // A stale link past the last page: the filters still match drops, only the page is gone.
        <EmptyState
          title="No drops on this page"
          action={
            <Button variant="light" onClick={() => update({ page: 1 }, { replace: true })}>
              Go to page 1
            </Button>
          }
        />
      ) : offers.data.items.length === 0 ? (
        <EmptyState
          title="No drops match these filters"
          action={
            <Button variant="light" onClick={() => setParams(new URLSearchParams())}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
            {offers.data.items.map((offer) => (
              <OfferCard key={offer.id} offer={offer} href={`/drops/${offer.id}`} onOpen={refreshOnOpen} />
            ))}
          </SimpleGrid>
          <Pagination
            page={offers.data.page}
            total={Math.ceil(offers.data.total / offers.data.pageSize)}
            onChange={(page) => update({ page })}
          />
        </>
      )}
    </Stack>
  );
}
