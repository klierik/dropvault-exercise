import type { GiftView } from '@dropvault/contracts';
import { act, screen, waitFor } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { shouldRetry } from '../../app/query-client';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER, renderApp, stubApi, UNAUTHENTICATED } from '../../app/test-app';

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,AA') } }));

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** 43 base64url chars, like newGiftToken(). */
const TOKEN = 'A'.repeat(40) + '_-9';
const NOW = '2026-12-08T12:00:00.000Z';
const ok = (body: unknown) => ({ status: 200, body });
const err = (status: number, code: string) => ({ status, body: { error: { code, message: code } } });

const gift = (o: Partial<GiftView> = {}): GiftView => ({
  orderId: 'o1',
  offerTitle: 'Dragon skin',
  qty: 1,
  serials: [7],
  fromDisplayName: 'Player 1',
  receiptId: 'rcpt_gift',
  claimedAt: null,
  expiresAt: '2026-12-11T12:00:00.000Z',
  ...o,
});

type Call = [string, RequestInit | undefined];
const callsTo = (method: string, path: string) =>
  (vi.mocked(fetch).mock.calls as Call[]).filter(
    ([url, init]) => url === `/api${path}` && (init?.method ?? 'GET') === method,
  );

describe('Gift claim page', () => {
  it('claims an unclaimed gift and shows the receipt', async () => {
    stubApi({
      'GET /me': ok(PLAYER),
      [`GET /gifts/${TOKEN}`]: ok(gift()),
      [`POST /gifts/${TOKEN}/claim`]: ok(gift({ claimedAt: NOW })),
    });
    renderApp(`/gift/${TOKEN}`);
    expect(await screen.findByText('A gift from Player 1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Claim gift' }));
    expect(await screen.findByText('Gift claimed')).toBeInTheDocument();
    await screen.findByAltText('Receipt QR code');
    expect(vi.mocked(QRCode.toDataURL).mock.calls[0]?.[0]).toBe('rcpt_gift');
    expect(callsTo('POST', `/gifts/${TOKEN}/claim`)).toHaveLength(1);
  });

  it('shows an already claimed gift', async () => {
    stubApi({ 'GET /me': ok(PLAYER), [`GET /gifts/${TOKEN}`]: ok(gift({ claimedAt: NOW })) });
    renderApp(`/gift/${TOKEN}`);
    expect(await screen.findByText(/Already claimed on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Claim gift' })).toBeNull();
    await screen.findByAltText('Receipt QR code');
  });

  it('an expired link says so', async () => {
    stubApi({ 'GET /me': ok(PLAYER), [`GET /gifts/${TOKEN}`]: err(410, 'GIFT_EXPIRED') });
    renderApp(`/gift/${TOKEN}`);
    expect(await screen.findByText('This gift link has expired')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open My purchases' })).toHaveAttribute('href', '/purchases');
    expect(screen.queryByRole('button', { name: 'Claim gift' })).toBeNull();
  });

  it("someone else's link is not found", async () => {
    stubApi({ 'GET /me': ok(PLAYER), [`GET /gifts/${TOKEN}`]: err(404, 'NOT_FOUND') });
    renderApp(`/gift/${TOKEN}`, { retry: shouldRetry }); // the app's real retry policy, so a retried 4xx would show
    expect(await screen.findByText('Gift not found')).toBeInTheDocument();
    expect(screen.getByText(/log in as the account the gift was sent to/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
    expect(callsTo('GET', `/gifts/${TOKEN}`)).toHaveLength(1);
  });

  it('a claim lost to another tab shows the claimed gift', async () => {
    let gets = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
        const json = (status: number, body: unknown) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
        if (key === 'GET /me') return json(200, PLAYER);
        if (key === `GET /gifts/${TOKEN}`) return json(200, gets++ === 0 ? gift() : gift({ claimedAt: NOW }));
        if (key === `POST /gifts/${TOKEN}/claim`) return json(409, err(409, 'GIFT_ALREADY_CLAIMED').body);
        return json(404, err(404, 'NOT_FOUND').body);
      }),
    );
    renderApp(`/gift/${TOKEN}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Claim gift' }));
    expect(await screen.findByText(/Already claimed on/)).toBeInTheDocument();
    await screen.findByAltText('Receipt QR code');
  });

  it('a claim answered 404 shows not found, not a Claim button that keeps failing', async () => {
    stubApi({
      'GET /me': ok(PLAYER),
      [`GET /gifts/${TOKEN}`]: ok(gift()),
      [`POST /gifts/${TOKEN}/claim`]: err(404, 'NOT_FOUND'),
    });
    renderApp(`/gift/${TOKEN}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Claim gift' }));
    expect(await screen.findByText('Gift not found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Claim gift' })).toBeNull();
  });

  it('logged out goes to login and back', async () => {
    stubApi({ 'GET /me': UNAUTHENTICATED });
    const { router } = renderApp(`/gift/${TOKEN}`);
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.search).get('next')).toBe(`/gift/${TOKEN}`);
  });

  it('offers to switch account on not found', async () => {
    stubApi({
      'GET /me': ok(PLAYER),
      [`GET /gifts/${TOKEN}`]: err(404, 'NOT_FOUND'),
      'POST /auth/logout': { status: 204 },
    });
    const { router } = renderApp(`/gift/${TOKEN}`);
    const button = await screen.findByRole('button', { name: 'Log in as another account' });
    // After logout the real backend answers GET /me with 401.
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url) === '/api/me' && callsTo('POST', '/auth/logout').length > 0
        ? new Response(JSON.stringify(UNAUTHENTICATED.body), { status: 401, headers: { 'Content-Type': 'application/json' } })
        : original(url, init),
    );
    await userEvent.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(new URLSearchParams(router.state.location.search).get('next')).toBe(`/gift/${TOKEN}`);
    expect(callsTo('POST', '/auth/logout')).toHaveLength(1);
  });

  it('keeps the receipt when a background refresh fails', async () => {
    stubApi({ 'GET /me': ok(PLAYER), [`GET /gifts/${TOKEN}`]: ok(gift({ claimedAt: NOW })) });
    renderApp(`/gift/${TOKEN}`);
    await screen.findByAltText('Receipt QR code');
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url) === `/api/gifts/${TOKEN}`
        ? new Response('<html>502</html>', { status: 502, headers: { 'Content-Type': 'text/html' } })
        : original(url, init),
    );
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await screen.findByText(/Could not refresh/)).toBeInTheDocument();
    expect(screen.getByAltText('Receipt QR code')).toBeInTheDocument();
  });

  it('a refresh that finds the link expired shows it expired', async () => {
    stubApi({ 'GET /me': ok(PLAYER), [`GET /gifts/${TOKEN}`]: ok(gift()) });
    renderApp(`/gift/${TOKEN}`);
    await screen.findByRole('button', { name: 'Claim gift' });
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url) === `/api/gifts/${TOKEN}`
        ? new Response(JSON.stringify(err(410, 'GIFT_EXPIRED').body), { status: 410, headers: { 'Content-Type': 'application/json' } })
        : original(url, init),
    );
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await screen.findByText('This gift link has expired')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Claim gift' })).toBeNull();
  });
});
