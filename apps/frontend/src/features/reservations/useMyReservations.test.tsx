import type { MyReservation } from '@dropvault/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverClock } from '../../api/server-clock';
import { createQueryClient } from '../../app/query-client';
import { stubApi } from '../../app/test-app';
import { useOngoingReservations } from './useMyReservations';

afterEach(() => vi.unstubAllGlobals());

const NOW = '2026-12-08T12:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();
const row = (expiresAt: string): MyReservation => ({
  reservationId: 'r1',
  offerId: 'off1',
  offerTitle: 'Gem pack',
  qty: 1,
  serials: null,
  priceCents: 499,
  expiresAt,
  holderIsGift: false,
  orderId: null,
});

function setup(rows: MyReservation[]) {
  serverClock.syncNow(NOW);
  stubApi({ 'GET /me/reservations': { status: 200, body: rows } });
  const client = createQueryClient({ retry: false });
  let renders = 0;
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(
    () => {
      renders++;
      return useOngoingReservations(true);
    },
    { wrapper },
  );
  return { hook, renders: () => renders };
}

describe('useOngoingReservations', () => {
  it('does not re-render every second while nothing expires (the nav sits on every page)', async () => {
    const { hook, renders } = setup([row(at(10 * 60_000))]);
    await waitFor(() => expect(hook.result.current.ongoing).toHaveLength(1));
    const settled = renders();
    await new Promise((r) => setTimeout(r, 2_500));
    expect(renders()).toBe(settled);
  });

  it('drops a row exactly when it expires on the server clock', async () => {
    const { hook } = setup([row(at(1_200))]);
    await waitFor(() => expect(hook.result.current.ongoing).toHaveLength(1));
    await waitFor(() => expect(hook.result.current.ongoing).toHaveLength(0), { timeout: 3_000 });
  });
});
