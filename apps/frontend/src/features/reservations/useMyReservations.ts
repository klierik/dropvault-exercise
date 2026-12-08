import { useQuery } from '@tanstack/react-query';
import type { MyReservation } from '@dropvault/contracts';
import { api } from '../../api/client';
import { useServerNow } from '../../api/server-clock';

export const myReservationsKey = ['me', 'reservations'] as const;

/** Holds the caller pays for, held and unexpired when the server answered; filtered by buyer in SQL. */
export function useMyReservations(enabled: boolean) {
  return useQuery({ queryKey: myReservationsKey, queryFn: () => api<MyReservation[]>('/me/reservations'), enabled });
}

/**
 * The ones still unexpired on the server clock now: a hold lapses without any event, so rows drop out on the
 * clock's tick, not on a refetch. Empty while loading or on error (the nav link just stays hidden).
 */
export function useOngoingReservations(enabled: boolean): MyReservation[] {
  const query = useMyReservations(enabled);
  const now = useServerNow();
  return (query.data ?? []).filter((r) => Date.parse(r.expiresAt) > now);
}
