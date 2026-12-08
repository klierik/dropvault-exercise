import { AdminOrderListQuery, type OrderStatus } from '@dropvault/contracts';

/** Orders list filters; they live in the URL with the same keys as GET /admin/orders. */
export interface AdminOrderFilters {
  offerId?: string;
  status?: OrderStatus;
  page: number;
}

/**
 * URL → filters. Each key is checked alone against the API's schema and dropped when invalid: the API answers
 * 400 to an unknown value, so a hand-edited link shows the list with fewer filters instead of an error.
 */
export function searchToOrderFilters(s: URLSearchParams): AdminOrderFilters {
  const shape = AdminOrderListQuery.shape;
  const offerId = shape.offerId.safeParse(s.get('offerId') ?? undefined);
  const status = shape.status.safeParse(s.get('status') ?? undefined);
  const page = shape.page.safeParse(s.get('page') ?? undefined);
  const f: AdminOrderFilters = { page: page.success ? page.data : 1 };
  if (offerId.success && offerId.data) f.offerId = offerId.data;
  if (status.success && status.data) f.status = status.data;
  return f;
}

/** Filters → URL (and API query): page 1 and empty filters are left out. */
export function orderFiltersToSearch(f: AdminOrderFilters): URLSearchParams {
  const s = new URLSearchParams();
  if (f.offerId) s.set('offerId', f.offerId);
  if (f.status) s.set('status', f.status);
  if (f.page !== 1) s.set('page', String(f.page));
  return s;
}
