import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminOrderDetail, AdminOrderPage, CreateOfferRequest, OfferDetail, OfferSummary, StockView, UpdateOfferRequest } from '@dropvault/contracts';
import { api } from '../../api/client';
import { toast } from '../../ui';
import { offerKey } from '../drop/useDrop';
import { orderFiltersToSearch, type AdminOrderFilters } from './order-params';

export const adminOffersKey = ['admin', 'offers'] as const;
export const stockKey = (id: string) => ['admin', 'offers', id, 'stock'] as const;

/** Live stock moves under the admin's eyes: re-read every 2 s while the drop is live (paused live drops too). */
export const STOCK_POLL_MS = 2_000;
/** An upcoming drop is re-read slowly so the page turns live once it opens. */
export const UPCOMING_POLL_MS = 10_000;

export function useAdminOffers() {
  return useQuery({ queryKey: adminOffersKey, queryFn: () => api<OfferSummary[]>('/admin/offers') });
}

export function useStock(id: string) {
  return useQuery({
    queryKey: stockKey(id),
    queryFn: () => api<StockView>(`/admin/offers/${id}/stock`),
    refetchInterval: (q) => {
      const state = q.state.data?.state;
      return state === 'live' ? STOCK_POLL_MS : state === 'upcoming' ? UPCOMING_POLL_MS : false;
    },
  });
}

/** The body is the parsed request: its Dates serialise as ISO UTC. */
export function useCreateOffer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateOfferRequest) => api<OfferDetail>('/admin/offers', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (detail) => {
      client.setQueryData(offerKey(detail.id), detail);
      void client.invalidateQueries({ queryKey: adminOffersKey, exact: true });
    },
    onError: (e) => toast.error(e.message),
  });
}

/** After a change the page shows the server's answer (the returned OfferDetail), never a guess. */
function useOfferChange<Vars>(id: string, send: (vars: Vars) => Promise<OfferDetail>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async (detail) => {
      // A poll of the offer sent before this change would land after it and show the old state: drop it first.
      await client.cancelQueries({ queryKey: offerKey(id), exact: true });
      client.setQueryData(offerKey(id), detail);
      // The list shows the answer at once too (its re-read below may fail or lag).
      client.setQueryData<OfferSummary[]>(adminOffersKey, (list) =>
        list?.map((o) => (o.id === id ? { ...o, paused: detail.paused, perPlayerLimit: detail.perPlayerLimit } : o)),
      );
      void client.invalidateQueries({ queryKey: adminOffersKey, exact: true });
      void client.invalidateQueries({ queryKey: stockKey(id) });
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useUpdateOffer(id: string) {
  return useOfferChange(id, (body: UpdateOfferRequest) =>
    api<OfferDetail>(`/admin/offers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  );
}

export function usePauseOffer(id: string) {
  return useOfferChange(id, () => api<OfferDetail>(`/admin/offers/${id}/pause`, { method: 'POST' }));
}

export function useResumeOffer(id: string) {
  return useOfferChange(id, () => api<OfferDetail>(`/admin/offers/${id}/resume`, { method: 'POST' }));
}

export const adminOrdersKey = (f: AdminOrderFilters) => ['admin', 'orders', f] as const;
export const adminOrderKey = (id: string) => ['admin', 'order', id] as const;

export function useAdminOrders(f: AdminOrderFilters) {
  const query = orderFiltersToSearch(f).toString();
  return useQuery({
    queryKey: adminOrdersKey(f),
    queryFn: () => api<AdminOrderPage>(`/admin/orders${query ? `?${query}` : ''}`),
    // Keep the previous page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

export function useAdminOrder(id: string) {
  return useQuery({ queryKey: adminOrderKey(id), queryFn: () => api<AdminOrderDetail>(`/admin/orders/${id}`) });
}
