import type { OrderView } from '@dropvault/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import { serverClock, useServerNow } from '../../api/server-clock';
import { Anchor, Card, EmptyState, ErrorState, Group, Loader, Skeleton, Stack, Text, Title } from '../../ui';
import { myReservationsKey } from '../reservations/useMyReservations';
import { failedAndLapsed, latestPaymentFailed } from './order-verdict';
import { useOrder } from './useCheckout';

/** After this long without a verdict, say that the provider is slow (the page keeps polling). */
const SLOW_AFTER_MS = 60_000;

/**
 * `/orders/:id/return`: where the provider sends the browser back. Arriving here changes nothing; the page
 * only reads the order until the signed webhook has decided.
 */
export function OrderReturnPage() {
  const { id = '' } = useParams();
  const order = useOrder(id);
  const client = useQueryClient();
  const status = order.data?.status;
  // Once the webhook decided, the hold is converted or gone: the nav's reservation count must not offer it.
  useEffect(() => {
    if (status && status !== 'awaiting_payment') void client.invalidateQueries({ queryKey: myReservationsKey });
  }, [status, client]);

  if (order.isPending) return <Skeleton lines={3} height={24} />;
  // A failed poll keeps the last answer on screen; polling goes on.
  if (order.error && !order.data) {
    if (order.error instanceof ApiError && order.error.status === 404) {
      return (
        <EmptyState
          title="Order not found"
          action={
            <Anchor component={Link} to="/">
              Back to all drops
            </Anchor>
          }
        />
      );
    }
    return <ErrorState error={order.error} onRetry={() => void order.refetch()} retrying={order.isFetching} />;
  }
  return (
    <Stack gap="lg" maw={560}>
      <Title order={2}>{order.data.offerTitle}</Title>
      <Verdict order={order.data} />
    </Stack>
  );
}

function Verdict({ order }: { order: OrderView }) {
  const now = useServerNow();
  const back = (
    <Anchor component={Link} to={`/drops/${order.offerId}`}>
      Back to the drop
    </Anchor>
  );
  const what = order.serials ? `Serials ${order.serials.map((s) => `#${s}`).join(', ')}` : `Quantity ${order.qty}`;

  switch (order.status) {
    case 'awaiting_payment':
      if (!latestPaymentFailed(order)) return <Waiting />;
      if (failedAndLapsed(order, now)) {
        return (
          <Stack gap="xs">
            <Text fw={700} c="red" role="status">
              Reservation expired before payment
            </Text>
            <Text c="dimmed">The payment failed and the hold has lapsed. No money was taken.</Text>
            {back}
          </Stack>
        );
      }
      return (
        <Stack gap="xs">
          <Text fw={700} c="red" role="status">
            Payment failed
          </Text>
          <Text c="dimmed">No money was taken. Your reservation is still held, so you can pay again.</Text>
          {order.reservationId && (
            <Anchor component={Link} to={`/reservations/${order.reservationId}`} fw={600}>
              Try again
            </Anchor>
          )}
          {back}
        </Stack>
      );
    case 'confirmed':
      return (
        <Card withBorder>
          <Stack gap="xs">
            <Text fw={700} c="vault.7" role="status">
              Purchase confirmed
            </Text>
            <Text>{what}</Text>
            {order.isGift && order.giftRecipientEmail && <Text c="dimmed">A gift to {order.giftRecipientEmail}: they get a claim link.</Text>}
            <Anchor component={Link} to="/purchases">
              See it in My purchases
            </Anchor>
          </Stack>
        </Card>
      );
    case 'failed':
      return (
        <Stack gap="xs">
          <Text fw={700} c="red" role="status">
            Payment failed
          </Text>
          <Text c="dimmed">No money was taken. If your reservation is still held you can try again from it.</Text>
          {back}
        </Stack>
      );
    case 'expired':
      return (
        <Stack gap="xs">
          <Text fw={700} c="red" role="status">
            Reservation expired before payment
          </Text>
          {back}
        </Stack>
      );
    case 'refunded':
      return (
        <Stack gap="xs">
          <Text fw={700} role="status">
            Payment refunded: the units were no longer available
          </Text>
          <Text c="dimmed">The payment arrived after the reservation lapsed and the units had been taken.</Text>
          {back}
        </Stack>
      );
  }
}

function Waiting() {
  const [since] = useState(() => serverClock.now());
  const now = useServerNow();
  return (
    <Stack gap="xs">
      <Group gap="sm">
        <Loader size="sm" />
        <Text role="status">Waiting for payment confirmation…</Text>
      </Group>
      {now - since >= SLOW_AFTER_MS && <Text c="dimmed">Still waiting for the payment provider. This page updates by itself.</Text>}
    </Stack>
  );
}
