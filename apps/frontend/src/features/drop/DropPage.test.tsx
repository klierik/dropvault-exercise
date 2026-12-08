import type { MyLimitView, OfferDetail, ReserveResponse, UnitCell } from '@dropvault/contracts';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverClock } from '../../api/server-clock';
import { PLAYER, renderApp, stubApi, UNAUTHENTICATED } from '../../app/test-app';

afterEach(() => vi.unstubAllGlobals());

const ID = '2d8f4e3a-5f6c-4b7d-8e8f-9a0b1c2d3e4f';

const offer = (o: Partial<OfferDetail> = {}): OfferDetail => ({
  id: ID,
  title: 'Gem pack',
  gameId: '0b6f2c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d',
  gameName: 'Astro Raiders',
  category: 'currency_pack',
  priceCents: 499,
  stockType: 'pooled',
  stockTotal: 50,
  available: 10,
  opensAt: '2026-12-08T10:00:00.000Z',
  endsAt: '2026-12-09T10:00:00.000Z',
  state: 'live',
  paused: false,
  perPlayerLimit: 5,
  description: 'Shiny gems.',
  reservationTtlSeconds: 420,
  ...o,
});

const limit = (used: number, max = 5): MyLimitView => ({ limit: max, used, remaining: Math.max(0, max - used) });

const UNITS: UnitCell[] = Array.from({ length: 10 }, (_, i) => ({ serial: i + 1, state: i === 0 ? 'sold' : 'free' }));

const RESERVED: ReserveResponse = {
  reservationId: 'r1',
  offerId: ID,
  holderIsGift: false,
  serials: null,
  qty: 1,
  expiresAt: '2026-12-08T12:07:00.000Z',
};

const ok = (body: unknown) => ({ status: 200, body });

function stub(o: { detail?: OfferDetail; my?: MyLimitView; units?: UnitCell[]; me?: 'player' | 'anon'; reserve?: { status: number; body: unknown } }) {
  stubApi({
    'GET /me': o.me === 'anon' ? UNAUTHENTICATED : ok(PLAYER),
    [`GET /offers/${ID}`]: ok(o.detail ?? offer()),
    [`GET /offers/${ID}/my-limit`]: ok(o.my ?? limit(0)),
    [`GET /offers/${ID}/units`]: ok(o.units ?? UNITS),
    'POST /reservations': o.reserve ?? { status: 201, body: RESERVED },
  });
}

type Call = [string, RequestInit | undefined];
const calls = (): Call[] => vi.mocked(fetch).mock.calls as Call[];
const reserveBody = (): unknown => {
  const call = calls().find(([url, init]) => url === '/api/reservations' && init?.method === 'POST');
  return call ? JSON.parse(String(call[1]!.body)) : undefined;
};

describe('drop page', () => {
  it('caps quantity at the smaller of available and remaining limit', async () => {
    stub({ detail: offer({ available: 10 }), my: limit(3) }); // remaining 2
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    const qty = await screen.findByLabelText('Quantity');
    await user.clear(qty);
    await user.type(qty, '9');
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    await waitFor(() => expect(reserveBody()).toEqual({ offerId: ID, qty: 2 }));
  });

  it('asks an anonymous visitor to log in', async () => {
    stub({ me: 'anon' });
    renderApp(`/drops/${ID}`);
    const link = await screen.findByRole('link', { name: 'Log in to reserve' });
    expect(link).toHaveAttribute('href', `/login?next=${encodeURIComponent(`/drops/${ID}`)}`);
    expect(screen.queryByRole('button', { name: 'Reserve' })).not.toBeInTheDocument();
    expect(calls().some(([url]) => url.endsWith('/my-limit'))).toBe(false);
  });

  it('shows an anonymous visitor the countdown to opening', async () => {
    stub({ me: 'anon', detail: offer({ state: 'upcoming' }) });
    renderApp(`/drops/${ID}`);
    expect(await screen.findByText(/Opens in/)).toBeInTheDocument();
    expect(screen.getByRole('timer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Log in to reserve' })).toBeInTheDocument();
  });

  it('disables Reserve at the limit', async () => {
    stub({ my: limit(5) });
    renderApp(`/drops/${ID}`);
    expect(await screen.findByText("You've reached the limit for this drop")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reserve' })).toBeDisabled();
    expect(screen.queryByLabelText('Quantity')).not.toBeInTheDocument();
  });

  it('disables Reserve while paused', async () => {
    stub({ detail: offer({ paused: true }) });
    renderApp(`/drops/${ID}`);
    expect(await screen.findByText('Sales are paused')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reserve' })).toBeDisabled();
  });

  it('disables Reserve before the drop opens', async () => {
    stub({ detail: offer({ state: 'upcoming' }) });
    renderApp(`/drops/${ID}`);
    expect(await screen.findByText('Not open yet')).toBeInTheDocument();
    expect(screen.getByText(/Opens in/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reserve' })).toBeDisabled();
  });

  it('shows the gift field on a live drop, saying the recipient\'s limit decides', async () => {
    stub({});
    renderApp(`/drops/${ID}`);
    expect(await screen.findByLabelText(/Gift to/)).toBeInTheDocument();
    expect(
      screen.getByText(
        "Only if the recipient has not reached this drop's limit; checked when you reserve. Counts toward their limit, not yours.",
      ),
    ).toBeInTheDocument();
  });

  it('has no gift field on a paused drop', async () => {
    stub({ detail: offer({ paused: true }) });
    renderApp(`/drops/${ID}`);
    expect(await screen.findByText('Sales are paused')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Gift to/)).not.toBeInTheDocument();
  });

  it('has no gift field on an upcoming drop', async () => {
    stub({ detail: offer({ state: 'upcoming' }) });
    renderApp(`/drops/${ID}`);
    expect(await screen.findByText('Not open yet')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Gift to/)).not.toBeInTheDocument();
  });

  it('clears a typed gift email when the drop is paused', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stub({});
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderApp(`/drops/${ID}`);
      await user.type(await screen.findByLabelText(/Gift to/), 'friend@dropvault.test');

      stub({ detail: offer({ paused: true }) }); // the next live refresh sees the kill switch
      await act(() => vi.advanceTimersByTimeAsync(5_100));
      expect(await screen.findByText('Sales are paused')).toBeInTheDocument();
      expect(screen.queryByLabelText(/Gift to/)).not.toBeInTheDocument();

      stub({}); // resumed
      await act(() => vi.advanceTimersByTimeAsync(5_100));
      expect(await screen.findByLabelText(/Gift to/)).toHaveValue('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reserves and goes to the reservation page', async () => {
    stub({});
    const user = userEvent.setup();
    const { router } = renderApp(`/drops/${ID}`);
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/reservations/r1'));
    expect(reserveBody()).toEqual({ offerId: ID, qty: 1 });
  });

  it('sends selected serials and a gift email', async () => {
    stub({ detail: offer({ stockType: 'numbered', stockTotal: 10 }) });
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    await user.click(await screen.findByRole('gridcell', { name: 'Serial 2, free' }));
    await user.type(screen.getByLabelText(/Gift to/), 'friend@dropvault.test');
    await user.click(screen.getByRole('button', { name: 'Reserve selected' }));
    await waitFor(() => expect(reserveBody()).toEqual({ offerId: ID, serials: [2], giftEmail: 'friend@dropvault.test' }));
  });

  it('reserves any available serials by quantity', async () => {
    stub({ detail: offer({ stockType: 'numbered', stockTotal: 10 }) });
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    await user.click(await screen.findByRole('button', { name: 'Any available' }));
    await waitFor(() => expect(reserveBody()).toEqual({ offerId: ID, qty: 1 }));
  });

  it('drops a taken serial from the selection after SERIAL_TAKEN', async () => {
    stub({
      detail: offer({ stockType: 'numbered', stockTotal: 10 }),
      reserve: { status: 409, body: { error: { code: 'SERIAL_TAKEN', message: 'serial 2 is already taken' } } },
    });
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    await user.click(await screen.findByRole('gridcell', { name: 'Serial 2, free' }));
    expect(screen.getByRole('gridcell', { name: 'Serial 2, free, selected' })).toBeInTheDocument();

    // Between render and Reserve, someone else took serial 2: the refetch after the 409 shows it.
    const taken = UNITS.map((u) => (u.serial === 2 ? { ...u, state: 'reserved_by_others' as const } : u));
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) === `/api/offers/${ID}/units` && reserveBody() !== undefined) {
        return new Response(JSON.stringify(taken), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return original(url, init);
    });

    await user.click(screen.getByRole('button', { name: 'Reserve selected' }));
    expect(await screen.findByText('serial 2 is already taken')).toBeInTheDocument();
    expect(await screen.findByRole('gridcell', { name: 'Serial 2, reserved by others' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reserve selected' })).toBeDisabled();
  });

  it('says so when the drop does not exist', async () => {
    stubApi({ 'GET /me': ok(PLAYER) }); // every other path → 404
    renderApp(`/drops/${ID}`);
    expect(await screen.findByText('Drop not found')).toBeInTheDocument();
  });

  it('opens for reservations when the opening countdown ends, without a reload', async () => {
    const now = '2026-12-08T12:00:00.000Z';
    serverClock.syncNow(now);
    const opensAt = new Date(Date.parse(now) + 1_500).toISOString();
    stub({ detail: offer({ state: 'upcoming', opensAt }) });
    renderApp(`/drops/${ID}`);
    expect(await screen.findByRole('button', { name: 'Reserve' })).toBeDisabled();
    stub({ detail: offer({ state: 'live', opensAt }) });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reserve' })).toBeEnabled(), { timeout: 3_000 });
  });

  it("caps a gift by the drop's limit, not the buyer's remaining", async () => {
    stub({ detail: offer({ available: 10, perPlayerLimit: 5 }), my: limit(5) }); // buyer at the limit
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    await user.type(await screen.findByLabelText(/Gift to/), 'friend@dropvault.test');
    const qty = await screen.findByLabelText('Quantity');
    await user.clear(qty);
    await user.type(qty, '9');
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    await waitFor(() => expect(reserveBody()).toEqual({ offerId: ID, qty: 5, giftEmail: 'friend@dropvault.test' }));
  });

  it('keeps the form and its input when a background refresh fails', async () => {
    stub({
      detail: offer({ stockType: 'numbered', stockTotal: 10 }),
      reserve: { status: 409, body: { error: { code: 'SERIAL_TAKEN', message: 'serial 2 is already taken' } } },
    });
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    await user.click(await screen.findByRole('gridcell', { name: 'Serial 2, free' }));
    await user.type(screen.getByLabelText(/Gift to/), 'friend@dropvault.test');

    // The refetch after the 409 hits a 502 for every read.
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url).startsWith(`/api/offers/${ID}`) && reserveBody() !== undefined
        ? new Response('<html>502</html>', { status: 502, headers: { 'Content-Type': 'text/html' } })
        : original(url, init),
    );
    await user.click(screen.getByRole('button', { name: 'Reserve selected' }));
    expect(await screen.findByText(/Could not refresh/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Gift to/)).toHaveValue('friend@dropvault.test');
    expect(screen.getByRole('grid')).toBeInTheDocument();
  });

  it('treats a malformed drop id as not found', async () => {
    stubApi({ 'GET /me': ok(PLAYER), 'GET /offers/abc': { status: 400, body: { error: { code: 'VALIDATION', message: 'id: Invalid UUID' } } } });
    renderApp('/drops/abc');
    expect(await screen.findByText('Drop not found')).toBeInTheDocument();
  });

  it('shows the quantity re-clamped when the limit shrinks', async () => {
    stub({ detail: offer({ available: 10 }), my: limit(0), reserve: { status: 409, body: { error: { code: 'LIMIT_REACHED', message: 'limit reached' } } } });
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    const qty = await screen.findByLabelText('Quantity');
    await user.clear(qty);
    await user.type(qty, '5');
    // Another tab took 3 meanwhile: the 409 refetches my-limit, which now leaves 2.
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url) === `/api/offers/${ID}/my-limit` && reserveBody() !== undefined
        ? new Response(JSON.stringify(limit(3)), { status: 200, headers: { 'Content-Type': 'application/json' } })
        : original(url, init),
    );
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    await waitFor(() => expect(screen.getByLabelText('Quantity')).toHaveValue('2'));
  });

  it('does not bring back a taken serial as selected when it frees up again', async () => {
    let unitsCalls = 0;
    const taken = UNITS.map((u) => (u.serial === 2 ? { ...u, state: 'reserved_by_others' as const } : u));
    stub({
      detail: offer({ stockType: 'numbered', stockTotal: 10 }),
      reserve: { status: 409, body: { error: { code: 'SERIAL_TAKEN', message: 'serial 2 is already taken' } } },
    });
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) === `/api/offers/${ID}/units`) {
        unitsCalls += 1;
        // 1st load: free; after the 1st 409: taken; after the 2nd 409: free again.
        const body = unitsCalls === 2 ? taken : UNITS;
        return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return original(url, init);
    });
    const user = userEvent.setup();
    renderApp(`/drops/${ID}`);
    await user.click(await screen.findByRole('gridcell', { name: 'Serial 2, free' }));
    await user.click(screen.getByRole('button', { name: 'Reserve selected' }));
    expect(await screen.findByRole('gridcell', { name: 'Serial 2, reserved by others' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Any available' })); // also answered 409: refetch again
    expect(await screen.findByRole('gridcell', { name: 'Serial 2, free' })).toBeInTheDocument();
    expect(screen.queryByRole('gridcell', { name: 'Serial 2, free, selected' })).not.toBeInTheDocument();
  });

  it('refreshes the remaining limit while the drop is live', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stub({ my: limit(5) });
      renderApp(`/drops/${ID}`);
      expect(await screen.findByText("You've reached the limit for this drop")).toBeInTheDocument();
      stub({ my: limit(2) }); // a hold made in another tab lapsed
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      await waitFor(() => expect(screen.queryByText("You've reached the limit for this drop")).not.toBeInTheDocument());
    } finally {
      vi.useRealTimers();
    }
  });
});
