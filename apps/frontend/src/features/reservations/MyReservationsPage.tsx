import type { MyReservation } from '@dropvault/contracts';
import { Link } from 'react-router';
import { Anchor, Card, Countdown, EmptyState, ErrorState, formatPrice, Group, Skeleton, Stack, Text, Title } from '../../ui';
import { useMyReservations, useOngoingReservations } from './useMyReservations';

function ReservationRow({ r }: { r: MyReservation }) {
  const what = r.serials?.length ? `Serials ${r.serials.map((s) => `#${s}`).join(', ')}` : `Quantity ${r.qty}`;
  return (
    <Card component={Link} to={`/reservations/${r.reservationId}`} aria-label={`${r.offerTitle}, pay for this reservation`}>
      <Group justify="space-between" align="start">
        <Stack gap={4}>
          <Text fw={700}>{r.offerTitle}</Text>
          <Text size="sm">{what}</Text>
          {r.holderIsGift && r.giftRecipientEmail && (
            <Text size="sm" c="dimmed">
              Gift to {r.giftRecipientEmail}
            </Text>
          )}
        </Stack>
        <Stack gap={4} align="end">
          <Text fw={700}>{formatPrice(r.priceCents * r.qty)}</Text>
          <Text size="sm">
            Expires in <Countdown to={r.expiresAt} />
          </Text>
        </Stack>
      </Group>
    </Card>
  );
}

/** `/reservations`: the caller's ongoing holds; a row opens its payment page. Reservations cannot be extended. */
export function MyReservationsPage() {
  const query = useMyReservations(true);
  const ongoing = useOngoingReservations(true);

  if (query.isPending) return <Skeleton lines={3} height={24} />;
  if (query.error && !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  return (
    <Stack gap="lg" maw={720}>
      <Title order={2}>My reservations</Title>
      {ongoing.length === 0 ? (
        <EmptyState
          title="No ongoing reservations"
          action={
            <Anchor component={Link} to="/">
              Browse drops
            </Anchor>
          }
        />
      ) : (
        ongoing.map((r) => <ReservationRow key={r.reservationId} r={r} />)
      )}
    </Stack>
  );
}
