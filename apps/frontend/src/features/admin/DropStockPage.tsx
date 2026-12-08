import { Link, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import { Anchor, EmptyState, ErrorState, formatDateTime, formatPrice, Group, SimpleGrid, Skeleton, Stack, StatTile, StateBadge, Text, Title } from '../../ui';
import { useOffer } from '../drop/useDrop';
import { OfferSettingsForm } from './OfferSettingsForm';
import { PauseToggle } from './PauseToggle';
import { useStock } from './useAdmin';

/** Unknown id → 404; a malformed one → 400 VALIDATION: both mean there is no such drop. */
const notFound = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.code === 'VALIDATION');

/** `/admin/drops/:id`: live stock (polled while live), kill switch, limit/TTL. */
export function DropStockPage() {
  const { id = '' } = useParams();
  const offer = useOffer(id);
  const stock = useStock(id);

  if (notFound(offer.error) || notFound(stock.error)) {
    return <EmptyState title="Drop not found" action={<Anchor component={Link} to="/admin/drops">Back to drops</Anchor>} />;
  }
  if (offer.isPending) return <Skeleton lines={6} />;
  if (!offer.data) return <ErrorState error={offer.error} onRetry={() => void offer.refetch()} retrying={offer.isFetching} />;

  const o = offer.data;
  const s = stock.data;
  return (
    <Stack>
      <Group gap="lg">
        <Anchor component={Link} to="/admin/drops" size="sm">
          ← Drops
        </Anchor>
        <Anchor component={Link} to={`/drops/${o.id}`} size="sm">
          View public page
        </Anchor>
      </Group>
      <Group justify="space-between" align="start">
        <Stack gap={4}>
          <Group gap="sm">
            <Title order={2}>{o.title}</Title>
            <StateBadge state={s?.state ?? o.state} paused={o.paused} />
          </Group>
          <Text size="sm" c="dimmed">
            {o.gameName} · {o.stockType} · {formatPrice(o.priceCents)} · {formatDateTime(o.opensAt)} – {formatDateTime(o.endsAt)}
          </Text>
        </Stack>
        <PauseToggle id={o.id} paused={o.paused} />
      </Group>
      {s ? (
        <>
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            <StatTile label="Available" value={s.available} />
            <StatTile label="Reserved" value={s.reserved} />
            <StatTile label="Sold" value={s.sold} />
            <StatTile label="Total" value={s.stockTotal} />
          </SimpleGrid>
          {stock.isError ? (
            <Text size="xs" c="red" role="status">
              Last update failed; numbers as of {formatDateTime(s.serverNow)} (server time).
            </Text>
          ) : (
            <Text size="xs" c="dimmed">
              Server time {formatDateTime(s.serverNow)}
              {s.state === 'live' ? ' · refreshing every 2 s' : ''}
            </Text>
          )}
        </>
      ) : stock.isError ? (
        <ErrorState error={stock.error} onRetry={() => void stock.refetch()} retrying={stock.isFetching} />
      ) : (
        <Skeleton lines={2} height={60} />
      )}
      <OfferSettingsForm offer={o} />
      <Anchor component={Link} to={`/admin/orders?offerId=${o.id}`}>
        Orders for this drop
      </Anchor>
    </Stack>
  );
}
