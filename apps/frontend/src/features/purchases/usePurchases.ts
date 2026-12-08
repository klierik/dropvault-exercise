import { useQuery } from '@tanstack/react-query';
import type { PurchaseItem } from '@dropvault/contracts';
import { api } from '../../api/client';

export const purchasesKey = ['purchases'] as const;

/** What the viewer holds (confirmed or refunded) plus gifts they sent; filtered by owner in SQL. */
export function usePurchases() {
  return useQuery({ queryKey: purchasesKey, queryFn: () => api<PurchaseItem[]>('/me/purchases') });
}

/** "#3, #7" for numbered units, "2 units" for pooled ones (their internal serials are never shown). */
export function unitsLabel(qty: number, serials: number[] | null): string {
  if (serials?.length) return serials.map((s) => `#${s}`).join(', ');
  return qty === 1 ? '1 unit' : `${qty} units`;
}
