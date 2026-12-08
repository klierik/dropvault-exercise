import type { MyReservation } from '@dropvault/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverClock } from '../../api/server-clock';
import { ADMIN, PLAYER, renderApp, stubApi } from '../../app/test-app';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ok = (body: unknown) => ({ status: 200, body });
const NOW = '2026-12-08T12:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();

const row = (o: Partial<MyReservation> = {}): MyReservation => ({
  reservationId: 'r1',
  offerId: 'off1',
  offerTitle: 'Gem pack',
  qty: 2,
  serials: null,
  priceCents: 499,
  expiresAt: at(5 * 60_000),
  holderIsGift: false,
  orderId: null,
  ...o,
});

const nav = () => screen.getByRole('navigation');

describe('my reservations', () => {
  it('nav hides My reservations when there are none', async () => {
    serverClock.syncNow(NOW);
    stubApi({ 'GET /me': ok(PLAYER), 'GET /me/reservations': ok([]), 'GET /me/purchases': ok([]) });
    renderApp('/purchases');
    expect(await within(await screen.findByRole('navigation')).findByRole('link', { name: 'My purchases' })).toBeInTheDocument();
    expect(within(nav()).queryByRole('link', { name: 'My reservations' })).not.toBeInTheDocument();
  });

  it('nav shows My reservations and the page lists them', async () => {
    serverClock.syncNow(NOW);
    stubApi({ 'GET /me': ok(PLAYER), 'GET /me/reservations': ok([row()]), 'GET /me/purchases': ok([]) });
    renderApp('/purchases');
    await userEvent.click(await within(await screen.findByRole('navigation')).findByRole('link', { name: 'My reservations' }));

    const link = await screen.findByRole('link', { name: /Gem pack/ });
    expect(link).toHaveAttribute('href', '/reservations/r1');
    expect(within(link).getByText('Quantity 2')).toBeInTheDocument();
    expect(within(link).getByText('$9.98')).toBeInTheDocument();
  });

  it('shows serials and the gift recipient', async () => {
    serverClock.syncNow(NOW);
    stubApi({
      'GET /me': ok(PLAYER),
      'GET /me/reservations': ok([row({ serials: [3, 7], holderIsGift: true, giftRecipientEmail: 'friend@dropvault.test' })]),
    });
    renderApp('/reservations');
    expect(await screen.findByText('Serials #3, #7')).toBeInTheDocument();
    expect(screen.getByText('Gift to friend@dropvault.test')).toBeInTheDocument();
  });

  it('drops a row once its expiry passes on the server clock', async () => {
    serverClock.syncNow(NOW);
    stubApi({ 'GET /me': ok(PLAYER), 'GET /me/reservations': ok([row({ expiresAt: at(1_500) })]) });
    renderApp('/reservations');
    expect(await screen.findByRole('link', { name: /Gem pack/ })).toBeInTheDocument();
    expect(within(nav()).getByRole('link', { name: 'My reservations' })).toBeInTheDocument();

    expect(await screen.findByText('No ongoing reservations', {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(within(nav()).queryByRole('link', { name: 'My reservations' })).not.toBeInTheDocument();
  });

  it('admin sees My purchases and Back office', async () => {
    serverClock.syncNow(NOW);
    stubApi({ 'GET /me': ok(ADMIN), 'GET /me/reservations': ok([]), 'GET /me/purchases': ok([]) });
    renderApp('/purchases');
    const n = await screen.findByRole('navigation');
    expect(await within(n).findByRole('link', { name: 'My purchases' })).toBeInTheDocument();
    expect(within(n).getByRole('link', { name: 'Back office' })).toBeInTheDocument();
  });
});
