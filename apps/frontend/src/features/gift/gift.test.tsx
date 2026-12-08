import type { GiftView } from '@dropvault/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER, renderApp, stubApi, UNAUTHENTICATED } from '../../app/test-app';

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,AA') } }));

afterEach(() => {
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
    renderApp(`/gift/${TOKEN}`);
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
});
