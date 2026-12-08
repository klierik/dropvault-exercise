import { useSearchParams } from 'react-router';
import { Button, EmptyState, ErrorState, OfferCard, Pagination, SimpleGrid, Skeleton, Stack, Title } from '../../ui';
import { Filters } from './Filters';
import { EMPTY_FILTERS, filtersToSearch, searchToFilters, type CatalogFilters } from './query-params';
import { useOffers } from './useOffers';

/** `/`: filters live in the URL (reload and share keep them); the server filters and pages. */
export function CatalogPage() {
  const [params, setParams] = useSearchParams();
  const filters = searchToFilters(params);
  const offers = useOffers(filters);

  const go = (next: CatalogFilters) => setParams(filtersToSearch(next), { replace: true });
  // A different filter set is a different result list: page 3 of the old one means nothing there.
  const changeFilters = (next: CatalogFilters) => go({ ...next, page: 1 });

  return (
    <Stack gap="lg">
      <Title order={2}>Drops</Title>
      <Filters value={filters} onChange={changeFilters} />
      {offers.isPending ? (
        <Skeleton lines={6} height={24} />
      ) : offers.error ? (
        <ErrorState error={offers.error} onRetry={() => void offers.refetch()} />
      ) : offers.data.items.length === 0 ? (
        <EmptyState
          title="No drops match these filters"
          action={
            <Button variant="light" onClick={() => go(EMPTY_FILTERS)}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
            {offers.data.items.map((offer) => (
              <OfferCard key={offer.id} offer={offer} href={`/drops/${offer.id}`} />
            ))}
          </SimpleGrid>
          <Pagination
            page={offers.data.page}
            total={Math.ceil(offers.data.total / offers.data.pageSize)}
            onChange={(page) => go({ ...filters, page })}
          />
        </>
      )}
    </Stack>
  );
}
