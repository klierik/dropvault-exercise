import { useQuery } from '@tanstack/react-query';
import type { MyReservation } from '@dropvault/contracts';
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { serverClock } from '../../api/server-clock';

export const myReservationsKey = ['me', 'reservations'] as const;

/** Holds the caller pays for, held and unexpired when the server answered; filtered by buyer in SQL. */
export function useMyReservations(enabled: boolean) {
  return useQuery({ queryKey: myReservationsKey, queryFn: () => api<MyReservation[]>('/me/reservations'), enabled });
}

/**
 * The holds still unexpired on the server clock. A hold lapses without any event, so one timer fires at the
 * earliest expiry (and a server-clock re-sync re-checks) instead of ticking every second: the nav that uses this
 * sits on every page. `ongoing` is empty while loading or on error (the nav link just stays hidden).
 */
export function useOngoingReservations(enabled: boolean) {
  const query = useMyReservations(enabled);
  const [now, setNow] = useState(() => serverClock.now());
  const ongoing = (query.data ?? []).filter((r) => Date.parse(r.expiresAt) > now);
  const nextExpiry = ongoing.length > 0 ? Math.min(...ongoing.map((r) => Date.parse(r.expiresAt))) : null;

  useEffect(() => {
    if (nextExpiry === null) return;
    const id = setTimeout(() => setNow(serverClock.now()), Math.max(0, nextExpiry - serverClock.now()) + 1);
    return () => clearTimeout(id);
  }, [nextExpiry]);
  useEffect(() => {
    const unsubscribe = serverClock.subscribe(() => setNow(serverClock.now()));
    return () => void unsubscribe();
  }, []);

  return { query, ongoing };
}
