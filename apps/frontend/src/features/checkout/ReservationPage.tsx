import type { ReservationView } from '@dropvault/contracts';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import { Anchor, Button, Card, Countdown, EmptyState, ErrorState, formatPrice, Group, Skeleton, Stack, Text, Title, toast } from '../../ui';
import { browser, useCheckout, useReservation } from './useCheckout';

/** `/reservations/:id`: the hold's countdown and Pay. Paying happens on the provider's page; only its webhook confirms. */
export function ReservationPage() {
  const { id = '' } = useParams();
  const reservation = useReservation(id);

  if (reservation.isPending) return <Skeleton lines={4} height={24} />;
  if (reservation.error) {
    if (reservation.error instanceof ApiError && reservation.error.status === 404) {
      return (
        <EmptyState
          title="Reservation not found"
          action={
            <Anchor component={Link} to="/">
              Back to all drops
            </Anchor>
          }
        />
      );
    }
    return <ErrorState error={reservation.error} onRetry={() => void reservation.refetch()} retrying={reservation.isFetching} />;
  }
  return <Reservation r={reservation.data} />;
}

function Reservation({ r }: { r: ReservationView }) {
  const checkout = useCheckout(r.reservationId);
  // The countdown reaching 0 on the server clock, or the server saying so: either way the hold is gone.
  const [lapsed, setLapsed] = useState(false);
  const expired = lapsed || r.status === 'expired';
  const paid = r.status === 'converted';

  const pay = (): void =>
    checkout.mutate(undefined, {
      onSuccess: (c) => browser.assign(c.payUrl),
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'RESERVATION_EXPIRED') setLapsed(true);
        else if (!(e instanceof ApiError && e.code === 'ALREADY_PAID')) toast.error(e instanceof ApiError ? e.message : 'Could not reach the server.');
      },
    });
  const alreadyPaid = paid || (checkout.error instanceof ApiError && checkout.error.code === 'ALREADY_PAID');
  const orderId = r.orderId ?? checkout.data?.orderId ?? null;

  return (
    <Stack gap="lg" maw={560}>
      <Title order={2}>Your reservation</Title>
      <Card withBorder>
        <Stack gap="xs">
          <Text fw={700}>{r.offerTitle}</Text>
          <Text>{r.serials ? `Serials ${r.serials.map((s) => `#${s}`).join(', ')}` : `Quantity ${r.qty}`}</Text>
          {r.holderIsGift && <Text c="dimmed">A gift: the units go to the recipient once paid.</Text>}
          <Group justify="space-between">
            <Text>Total</Text>
            <Text fw={700}>{formatPrice(r.priceCents * r.qty)}</Text>
          </Group>
        </Stack>
      </Card>

      {alreadyPaid ? (
        <Text>This reservation is paid.</Text>
      ) : expired ? (
        <Stack gap={4}>
          <Text fw={700} c="red" role="status">
            Reservation expired
          </Text>
          <Text c="dimmed">The units went back on sale. You can reserve again if any are left.</Text>
        </Stack>
      ) : (
        <Text>
          Held for you for <Countdown to={r.expiresAt} onDone={() => setLapsed(true)} />. It cannot be extended.
        </Text>
      )}

      <Group>
        {!alreadyPaid && (
          <Button onClick={pay} disabled={expired} loading={checkout.isPending}>
            Pay
          </Button>
        )}
        {/* Any order: paid, pending (back from the pay page before the webhook) or racing a lapse. */}
        {orderId && (
          <Anchor component={Link} to={`/orders/${orderId}/return`}>
            View order status
          </Anchor>
        )}
        {expired && !alreadyPaid && (
          <Anchor component={Link} to={`/drops/${r.offerId}`}>
            Back to the drop
          </Anchor>
        )}
      </Group>
    </Stack>
  );
}
