import { Badge } from '@mantine/core';
import type { OrderStatus } from '@dropvault/contracts';

const LOOK: Record<OrderStatus, { label: string; color: string }> = {
  awaiting_payment: { label: 'Awaiting payment', color: 'ember' },
  confirmed: { label: 'Confirmed', color: 'vault' },
  failed: { label: 'Failed', color: 'red' },
  expired: { label: 'Expired', color: 'gray' },
  refunded: { label: 'Refunded', color: 'gray' },
};

/** Order status from the server (decided by the signed webhook, never by the browser). */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const look = LOOK[status];
  return <Badge color={look.color}>{look.label}</Badge>;
}
