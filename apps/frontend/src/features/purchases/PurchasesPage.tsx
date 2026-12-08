import type { PurchaseGift, PurchaseItem } from '@dropvault/contracts';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Anchor,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  formatDateTime,
  OrderStatusBadge,
  Skeleton,
  Stack,
  Text,
  Title,
  type Column,
} from '../../ui';
import { ReceiptModal } from './ReceiptModal';
import { unitsLabel, usePurchases } from './usePurchases';

function GiftCell({ gift }: { gift: PurchaseGift | null }) {
  if (!gift) return null;
  if (gift.direction === 'sent') return <Text size="sm">Gift to {gift.recipientEmail}</Text>;
  return (
    <Stack gap={0}>
      <Text size="sm">Gift from {gift.fromDisplayName}</Text>
      <Text size="xs" c="dimmed">
        {gift.claimedAt ? 'claimed' : 'not claimed yet'}
      </Text>
    </Stack>
  );
}

/** `/purchases`: the server decides what is listed and which rows carry a receipt; the page only shows it. */
export function PurchasesPage() {
  const purchases = usePurchases();
  const [receiptFor, setReceiptFor] = useState<PurchaseItem | null>(null);

  const columns: Column<PurchaseItem>[] = [
    {
      key: 'drop',
      header: 'Drop',
      render: (p) => (
        <Anchor component={Link} to={`/drops/${p.offerId}`}>
          {p.offerTitle}
        </Anchor>
      ),
    },
    { key: 'units', header: 'Units', render: (p) => unitsLabel(p.qty, p.serials) },
    { key: 'status', header: 'Status', render: (p) => <OrderStatusBadge status={p.status} /> },
    { key: 'date', header: 'Date', render: (p) => formatDateTime(p.confirmedAt ?? p.createdAt) },
    { key: 'gift', header: 'Gift', render: (p) => <GiftCell gift={p.gift} /> },
    {
      key: 'receipt',
      header: 'Receipt',
      render: (p) =>
        p.receiptId && (
          <Button size="xs" variant="light" aria-label={`Receipt for ${p.offerTitle}`} onClick={() => setReceiptFor(p)}>
            Receipt
          </Button>
        ),
    },
  ];

  return (
    <Stack gap="lg">
      <Title order={2}>My purchases</Title>
      {purchases.isPending ? (
        <Skeleton lines={4} height={32} />
      ) : purchases.error && !purchases.data ? (
        <ErrorState error={purchases.error} onRetry={() => void purchases.refetch()} retrying={purchases.isFetching} />
      ) : purchases.data.length === 0 ? (
        <EmptyState
          title="No purchases yet"
          action={
            <Anchor component={Link} to="/">
              Browse drops
            </Anchor>
          }
        />
      ) : (
        <>
          {purchases.error && (
            <Text c="red" size="sm" role="status">
              Could not refresh your purchases; showing the last known list.
            </Text>
          )}
          <DataTable columns={columns} rows={purchases.data} rowKey={(p) => p.orderId} caption="Newest first" />
        </>
      )}
      <ReceiptModal item={receiptFor} onClose={() => setReceiptFor(null)} />
    </Stack>
  );
}
