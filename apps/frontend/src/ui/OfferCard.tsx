import { Card, Group, Stack, Text, Title } from '@mantine/core';
import type { OfferSummary } from '@dropvault/contracts';
import { Link } from 'react-router';
import { Countdown } from './Countdown';
import { formatPrice } from './format';
import { StateBadge } from './StateBadge';
import './offer-card.css';

/**
 * Catalog card: state, price, stock left; a countdown to opening for upcoming drops.
 * `onOpen` fires when that countdown reaches zero, so the page can ask the server for the new state.
 */
export function OfferCard({ offer, href, onOpen }: { offer: OfferSummary; href: string; onOpen?: () => void }) {
  return (
    <Card component={Link} to={href} aria-label={offer.title} className="offer-card">
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" c="dimmed" truncate>
            {offer.gameName}
          </Text>
          <StateBadge state={offer.state} paused={offer.paused} />
        </Group>
        <Title order={4} lineClamp={2}>
          {offer.title}
        </Title>
        <Group justify="space-between">
          <Text fw={700}>{formatPrice(offer.priceCents)}</Text>
          <Text size="sm" c="dimmed">
            {offer.available} / {offer.stockTotal} left
          </Text>
        </Group>
        {offer.state === 'upcoming' && (
          <Text size="sm">
            Opens in <Countdown to={offer.opensAt} onDone={onOpen} />
          </Text>
        )}
      </Stack>
    </Card>
  );
}
