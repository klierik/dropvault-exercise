import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ErrorCode, MyLimitView, OfferDetail, ReserveRequest, ReserveResponse, UnitCell } from '@dropvault/contracts';
import { api, ApiError } from '../../api/client';
import { myReservationsKey } from '../reservations/useMyReservations';

export const offerKey = (id: string) => ['offer', id] as const;
export const unitsKey = (id: string) => ['offer', id, 'units'] as const;
export const myLimitKey = (id: string) => ['offer', id, 'my-limit'] as const;

/** While a drop is live its stock moves under the player's eyes: refresh every 5 s (no push channel). */
const LIVE_REFRESH_MS = 5_000;

export function useOffer(id: string) {
  return useQuery({
    queryKey: offerKey(id),
    queryFn: () => api<OfferDetail>(`/offers/${id}`),
    refetchInterval: (q) => (q.state.data?.state === 'live' ? LIVE_REFRESH_MS : false),
  });
}

/** Serial grid of a numbered drop, as this viewer sees it (`reserved_by_me` needs the session cookie). */
export function useUnits(id: string, enabled: boolean, live: boolean) {
  return useQuery({
    queryKey: unitsKey(id),
    queryFn: () => api<UnitCell[]>(`/offers/${id}/units`),
    enabled,
    refetchInterval: live ? LIVE_REFRESH_MS : false,
  });
}

/** The caller's remaining limit. Shapes the inputs only: the reserve statement enforces the limit. */
export function useMyLimit(id: string, enabled: boolean, live: boolean) {
  return useQuery({
    queryKey: myLimitKey(id),
    queryFn: () => api<MyLimitView>(`/offers/${id}/my-limit`),
    enabled,
    // Holds made elsewhere (another tab) lapse on their own: keep the number current while the drop is live.
    refetchInterval: live ? LIVE_REFRESH_MS : false,
  });
}

/** Answers that mean the page's picture of stock or limit is stale: refetch it. */
const STALE_CODES: ReadonlySet<ErrorCode> = new Set(['SERIAL_TAKEN', 'INSUFFICIENT_STOCK', 'SOLD_OUT', 'LIMIT_REACHED', 'PAUSED', 'ENDED', 'NOT_OPEN']);

export function useReserve(offerId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ReserveRequest) => api<ReserveResponse>('/reservations', { method: 'POST', body: JSON.stringify(body) }),
    onSettled: (_data, error) => {
      if (error === null) void client.invalidateQueries({ queryKey: myReservationsKey });
      if (error === null || (error instanceof ApiError && STALE_CODES.has(error.code))) {
        // Prefix match: offer, its units and the caller's limit.
        void client.invalidateQueries({ queryKey: offerKey(offerId) });
      }
    },
  });
}
