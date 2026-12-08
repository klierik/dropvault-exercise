import type { AdminOrderPayment, WebhookEventView } from '@dropvault/contracts';
import { Link, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import { Anchor, DataTable, EmptyState, ErrorState, formatDateTime, formatPrice, Group, OrderStatusBadge, Paper, SimpleGrid, Skeleton, Stack, Text, Title, type Column } from '../../ui';
import { unitsLabel } from '../purchases/usePurchases';
import { useAdminOrder } from './useAdmin';

const paymentColumns: Column<AdminOrderPayment>[] = [
  { key: 'id', header: 'Provider payment', render: (p) => <Text ff="monospace" size="sm">{p.providerPaymentId}</Text> },
  { key: 'status', header: 'Status', render: (p) => p.status },
  { key: 'amount', header: 'Amount', render: (p) => formatPrice(p.amountCents) },
  { key: 'created', header: 'Created', render: (p) => formatDateTime(p.createdAt) },
  { key: 'settled', header: 'Settled', render: (p) => (p.settledAt ? formatDateTime(p.settledAt) : '—') },
];

const webhookColumns: Column<WebhookEventView>[] = [
  { key: 'received', header: 'Received', render: (w) => formatDateTime(w.receivedAt) },
  { key: 'type', header: 'Type', render: (w) => w.type },
  // Only the first verified delivery claims the event id; repeats are stored without it.
  { key: 'event', header: 'Event id', render: (w) => w.eventId ?? <Text size="sm" c="dimmed">no event id</Text> },
  { key: 'signature', header: 'Signature', render: (w) => (w.signatureValid ? 'valid' : 'invalid') },
  { key: 'outcome', header: 'Outcome', render: (w) => w.outcome },
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Stack gap={2}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
        {label}
      </Text>
      <Text size="sm" component="div">
        {children}
      </Text>
    </Stack>
  );
}

/** `/admin/orders/:id`: the order, its payments and every webhook received for them. */
export function OrderDetailPage() {
  const { id = '' } = useParams();
  const order = useAdminOrder(id);
  const back = (
    <Anchor component={Link} to="/admin/orders" size="sm">
      ← Orders
    </Anchor>
  );

  if (order.error instanceof ApiError && order.error.status === 404) return <EmptyState title="Order not found" action={back} />;
  if (order.isPending) return <Skeleton lines={6} />;
  if (!order.data) return <ErrorState error={order.error} onRetry={() => void order.refetch()} retrying={order.isFetching} />;

  const o = order.data;
  return (
    <Stack>
      {back}
      <Group gap="sm">
        <Title order={2}>Order {o.id.slice(0, 8)}</Title>
        <OrderStatusBadge status={o.status} />
      </Group>
      <Paper withBorder p="lg">
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <Field label="Drop">
            <Anchor component={Link} to={`/admin/drops/${o.offerId}`}>
              {o.offerTitle}
            </Anchor>
          </Field>
          <Field label="Units">{unitsLabel(o.qty, o.serials)}</Field>
          <Field label="Buyer">{o.buyerEmail}</Field>
          <Field label="Holder">{o.holderEmail}</Field>
          <Field label="Created">{formatDateTime(o.createdAt)}</Field>
          <Field label="Confirmed">{o.confirmedAt ? formatDateTime(o.confirmedAt) : '—'}</Field>
          <Field label="Receipt id">{o.receiptId ?? '—'}</Field>
          <Field label="Order id">{o.id}</Field>
        </SimpleGrid>
      </Paper>
      <Title order={4}>Payments</Title>
      {o.payments.length === 0 ? (
        <Text c="dimmed">No payment yet (checkout not started).</Text>
      ) : (
        <DataTable caption="Payments" columns={paymentColumns} rows={o.payments} rowKey={(p) => p.providerPaymentId} />
      )}
      <Title order={4}>Webhook history</Title>
      {o.webhookEvents.length === 0 ? (
        <Text c="dimmed">No webhooks received.</Text>
      ) : (
        <DataTable caption="Webhook history" columns={webhookColumns} rows={o.webhookEvents} rowKey={(w) => `${w.receivedAt}-${w.type}-${w.outcome}-${w.eventId ?? ''}`} />
      )}
    </Stack>
  );
}
