import { ORDER_STATUSES, type AdminOrderView, type OrderStatus } from '@dropvault/contracts';
import { Link, useSearchParams } from 'react-router';
import {
  Anchor,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  formatDateTime,
  Group,
  OrderStatusBadge,
  Pagination,
  Select,
  Skeleton,
  Stack,
  Text,
  Title,
  type Column,
} from '../../ui';
import { unitsLabel } from '../purchases/usePurchases';
import { orderFiltersToSearch, searchToOrderFilters, type AdminOrderFilters } from './order-params';
import { useAdminOffers, useAdminOrders } from './useAdmin';

const STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: 'Awaiting payment',
  confirmed: 'Confirmed',
  failed: 'Failed',
  expired: 'Expired',
  refunded: 'Refunded',
};

const columns: Column<AdminOrderView>[] = [
  {
    key: 'id',
    header: 'Order',
    render: (o) => (
      <Anchor component={Link} to={`/admin/orders/${o.id}`} ff="monospace" aria-label={`Order ${o.id}`}>
        {o.id.slice(0, 8)}
      </Anchor>
    ),
  },
  { key: 'buyer', header: 'Buyer', render: (o) => o.buyerEmail },
  // A gift's holder is its recipient; for a normal purchase it is the buyer, shown once.
  { key: 'holder', header: 'Gift to', render: (o) => (o.holderEmail === o.buyerEmail ? '' : o.holderEmail) },
  { key: 'drop', header: 'Drop', render: (o) => o.offerTitle },
  { key: 'units', header: 'Units', render: (o) => unitsLabel(o.qty, o.serials) },
  { key: 'status', header: 'Status', render: (o) => <OrderStatusBadge status={o.status} /> },
  { key: 'payment', header: 'Payment', render: (o) => o.paymentStatus ?? '—' },
  { key: 'created', header: 'Created', render: (o) => formatDateTime(o.createdAt) },
];

/** `/admin/orders`: filters and page in the URL, paging by the server. */
export function OrdersPage() {
  const [search, setSearch] = useSearchParams();
  const filters = searchToOrderFilters(search);
  const orders = useAdminOrders(filters);
  const offers = useAdminOffers();
  // A filter change starts again at page 1.
  const set = (f: AdminOrderFilters) => setSearch(orderFiltersToSearch(f));

  const data = orders.data;
  // A drop from the URL that the list does not (yet) hold still shows: an active filter is never invisible.
  const drops = (offers.data ?? []).map((o) => ({ value: o.id, label: o.title }));
  if (filters.offerId && !drops.some((d) => d.value === filters.offerId)) {
    drops.unshift({ value: filters.offerId, label: `Drop ${filters.offerId.slice(0, 8)}` });
  }
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Orders</Title>
        <Anchor component={Link} to="/admin/drops">
          Drops
        </Anchor>
      </Group>
      <Group align="end">
        <Select
          label="Drop"
          placeholder="All drops"
          searchable
          clearable
          allowDeselect
          w={320}
          data={drops}
          value={filters.offerId ?? null}
          onChange={(v) => set({ ...filters, offerId: v ?? undefined, page: 1 })}
        />
        <Select
          label="Status"
          placeholder="Any status"
          clearable
          allowDeselect
          w={220}
          data={ORDER_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] }))}
          value={filters.status ?? null}
          onChange={(v) => set({ ...filters, status: (v as OrderStatus | null) ?? undefined, page: 1 })}
        />
      </Group>
      {orders.isPending ? (
        <Skeleton lines={6} />
      ) : !data ? (
        <ErrorState error={orders.error} onRetry={() => void orders.refetch()} retrying={orders.isFetching} />
      ) : data.items.length === 0 && data.total > 0 ? (
        <EmptyState title="No orders on this page" action={<Button onClick={() => set({ ...filters, page: 1 })}>Go to page 1</Button>} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No orders match" />
      ) : (
        <>
          <Text size="sm" c="dimmed">
            {data.total} orders
          </Text>
          <DataTable columns={columns} rows={data.items} rowKey={(o) => o.id} />
          <Pagination page={data.page} total={Math.ceil(data.total / data.pageSize)} onChange={(page) => set({ ...filters, page })} />
        </>
      )}
    </Stack>
  );
}
