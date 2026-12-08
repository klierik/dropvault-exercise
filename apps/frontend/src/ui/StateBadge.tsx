import { Badge } from '@mantine/core';
import type { DropState } from '@dropvault/contracts';

const LOOK: Record<DropState, { label: string; color: string }> = {
  upcoming: { label: 'Upcoming', color: 'ember' },
  live: { label: 'Live', color: 'vault' },
  sold_out: { label: 'Sold out', color: 'red' },
  ended: { label: 'Ended', color: 'gray' },
};

/** Drop state from the server. Paused (kill switch) wins over the state: nothing can be reserved. */
export function StateBadge({ state, paused = false }: { state: DropState; paused?: boolean }) {
  const look = paused ? { label: 'Paused', color: 'orange' } : LOOK[state];
  return <Badge color={look.color}>{look.label}</Badge>;
}
