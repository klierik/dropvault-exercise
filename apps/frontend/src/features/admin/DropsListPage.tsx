import type { OfferSummary } from '@dropvault/contracts';
import { Link, useSearchParams } from 'react-router';
import { Anchor, ButtonLink, DataTable, EmptyState, ErrorState, formatDateTime, Group, Pagination, Skeleton, Stack, StateBadge, Title, type Column } from '../../ui';
import { PauseToggle } from './PauseToggle';
import { useAdminOffers } from './useAdmin';

const PAGE_SIZE = 25;

/** `/admin/drops`: every drop (the API returns them all), paged here; the page number lives in the URL. */
export function DropsListPage() {
  const offers = useAdminOffers();
  const [search, setSearch] = useSearchParams();
  const all = offers.data ?? [];
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const asked = Number(search.get('page'));
  const page = Number.isInteger(asked) && asked >= 1 && asked <= pages ? asked : 1;
  const rows = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const columns: Column<OfferSummary>[] = [
    {
      key: 'title',
      header: 'Drop',
      render: (o) => (
        <Anchor component={Link} to={`/admin/drops/${o.id}`}>
          {o.title}
        </Anchor>
      ),
    },
    { key: 'game', header: 'Game', render: (o) => o.gameName },
    { key: 'state', header: 'State', render: (o) => <StateBadge state={o.state} paused={o.paused} /> },
    // Sold plus held: what is no longer available.
    { key: 'taken', header: 'Taken', render: (o) => `${o.stockTotal - o.available} / ${o.stockTotal}` },
    { key: 'limit', header: 'Limit', render: (o) => o.perPlayerLimit },
    { key: 'opens', header: 'Opens', render: (o) => formatDateTime(o.opensAt) },
    { key: 'action', header: 'Sales', render: (o) => <PauseToggle id={o.id} paused={o.paused} title={o.title} /> },
  ];

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Drops</Title>
        <Group>
          <Anchor component={Link} to="/admin/orders">
            Orders
          </Anchor>
          <ButtonLink to="/admin/drops/new">New drop</ButtonLink>
        </Group>
      </Group>
      {offers.isPending ? (
        <Skeleton lines={6} />
      ) : offers.isError && !offers.data ? (
        <ErrorState error={offers.error} onRetry={() => void offers.refetch()} retrying={offers.isFetching} />
      ) : all.length === 0 ? (
        <EmptyState title="No drops yet" />
      ) : (
        <>
          <DataTable columns={columns} rows={rows} rowKey={(o) => o.id} />
          <Pagination page={page} total={pages} onChange={(p) => setSearch(p === 1 ? {} : { page: String(p) })} />
        </>
      )}
    </Stack>
  );
}
