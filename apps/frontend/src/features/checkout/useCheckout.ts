import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CheckoutResponse, OrderView, ReservationView } from '@dropvault/contracts';
import { api } from '../../api/client';
import { serverClock } from '../../api/server-clock';
import { failedAndLapsed } from './order-verdict';
import { myReservationsKey } from '../reservations/useMyReservations';

export const reservationKey = (id: string) => ['reservation', id] as const;
export const orderKey = (id: string) => ['order', id] as const;

/** How often the return page asks for the webhook's verdict. */
export const ORDER_POLL_MS = 1_500;

/** Leaving the SPA for the provider's pay page. An object so tests can spy on it. */
export const browser = {
  assign: (url: string): void => window.location.assign(url),
};

/** How often a held reservation is re-read: each answer re-syncs the server clock (a moved test clock shows up). */
export const RESERVATION_REFRESH_MS = 15_000;

export function useReservation(id: string) {
  return useQuery({
    queryKey: reservationKey(id),
    queryFn: () => api<ReservationView>(`/reservations/${id}`),
    refetchInterval: (q) => (q.state.data?.status === 'held' ? RESERVATION_REFRESH_MS : false),
  });
}

/** Creates (or reuses) the provider payment; the caller sends the browser to `payUrl`. */
export function useCheckout(reservationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<CheckoutResponse>(`/reservations/${reservationId}/checkout`, { method: 'POST' }),
    // Whatever the answer (paid, expired), the reservation's status may have moved.
    onError: () => void client.invalidateQueries({ queryKey: reservationKey(reservationId) }),
    onSettled: () => void client.invalidateQueries({ queryKey: myReservationsKey }),
  });
}

/** The order as the server sees it; polled while the webhook has not decided. Read-only by design. */
export function useOrder(id: string) {
  return useQuery({
    queryKey: orderKey(id),
    queryFn: () => api<OrderView>(`/orders/${id}`),
    // A failed payment whose hold lapsed has nothing left to wait for (the sweeper may not have marked it yet).
    refetchInterval: (q) => {
      const o = q.state.data;
      return o?.status === 'awaiting_payment' && !failedAndLapsed(o, serverClock.now()) ? ORDER_POLL_MS : false;
    },
  });
}
