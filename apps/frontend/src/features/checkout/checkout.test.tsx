import type { OrderView, ReservationView } from '@dropvault/contracts';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverClock } from '../../api/server-clock';
import { PLAYER, renderApp, stubApi } from '../../app/test-app';
import * as checkout from './useCheckout';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ok = (body: unknown) => ({ status: 200, body });
const NOT_FOUND = { status: 404, body: { error: { code: 'NOT_FOUND', message: 'not found' } } };

/** Server time for the test: the countdowns read it, not the browser clock. */
const NOW = '2026-12-08T12:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();

const reservation = (o: Partial<ReservationView> = {}): ReservationView => ({
  reservationId: 'r1',
  offerId: 'off1',
  holderIsGift: false,
  serials: null,
  qty: 2,
  expiresAt: at(7 * 60_000),
  status: 'held',
  offerTitle: 'Gem pack',
  priceCents: 499,
  orderId: null,
  ...o,
});

const order = (o: Partial<OrderView> = {}): OrderView => ({
  id: 'o1',
  status: 'awaiting_payment',
  offerId: 'off1',
  offerTitle: 'Gem pack',
  qty: 2,
  serials: null,
  createdAt: NOW,
  confirmedAt: null,
  isGift: false,
  ...o,
});

type Call = [string, RequestInit | undefined];
const calls = (): Call[] => vi.mocked(fetch).mock.calls as Call[];
const callsTo = (path: string) => calls().filter(([url]) => url === `/api${path}`);

describe('reservation page', () => {
  it('pays: checkout then leaves for the pay page', async () => {
    serverClock.syncNow(NOW);
    const go = vi.spyOn(checkout.browser, 'assign').mockImplementation(() => {});
    stubApi({
      'GET /me': ok(PLAYER),
      'GET /reservations/r1': ok(reservation()),
      'POST /reservations/r1/checkout': { status: 201, body: { orderId: 'o1', payUrl: 'http://localhost:4000/pay/p1' } },
    });
    const user = userEvent.setup();
    renderApp('/reservations/r1');
    expect(await screen.findByText('Gem pack')).toBeInTheDocument();
    expect(screen.getByText('$9.98')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pay' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith('http://localhost:4000/pay/p1'));
    expect(callsTo('/reservations/r1/checkout')[0]![1]!.method).toBe('POST');
  });

  it('leaves Pay usable after leaving for the pay page (Back restores the page)', async () => {
    serverClock.syncNow(NOW);
    const go = vi.spyOn(checkout.browser, 'assign').mockImplementation(() => {});
    stubApi({
      'GET /me': ok(PLAYER),
      'GET /reservations/r1': ok(reservation()),
      'POST /reservations/r1/checkout': { status: 201, body: { orderId: 'o1', payUrl: 'http://localhost:4000/pay/p1' } },
    });
    const user = userEvent.setup();
    renderApp('/reservations/r1');
    await user.click(await screen.findByRole('button', { name: 'Pay' }));
    await waitFor(() => expect(go).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled());
  });

  it('disables Pay when the hold lapses on the server clock', async () => {
    serverClock.syncNow(NOW);
    stubApi({ 'GET /me': ok(PLAYER), 'GET /reservations/r1': ok(reservation({ expiresAt: at(1_500) })) });
    renderApp('/reservations/r1');
    expect(await screen.findByRole('button', { name: 'Pay' })).toBeEnabled();
    expect(await screen.findByText('Reservation expired', {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Back to the drop' })).toHaveAttribute('href', '/drops/off1');
  });

  it('treats a checkout answered RESERVATION_EXPIRED as lapsed', async () => {
    serverClock.syncNow(NOW);
    stubApi({
      'GET /me': ok(PLAYER),
      'GET /reservations/r1': ok(reservation()),
      'POST /reservations/r1/checkout': { status: 409, body: { error: { code: 'RESERVATION_EXPIRED', message: 'reservation expired' } } },
    });
    const user = userEvent.setup();
    renderApp('/reservations/r1');
    await user.click(await screen.findByRole('button', { name: 'Pay' }));
    expect(await screen.findByText('Reservation expired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay' })).toBeDisabled();
  });

  it('offers the order status, not Pay, after paying', async () => {
    serverClock.syncNow(NOW);
    stubApi({ 'GET /me': ok(PLAYER), 'GET /reservations/r1': ok(reservation({ status: 'converted', orderId: 'o1' })) });
    renderApp('/reservations/r1');
    expect(await screen.findByRole('link', { name: 'View order status' })).toHaveAttribute('href', '/orders/o1/return');
    expect(screen.queryByRole('button', { name: 'Pay' })).not.toBeInTheDocument();
  });

  it('links to the order status while a payment is pending', async () => {
    serverClock.syncNow(NOW);
    stubApi({ 'GET /me': ok(PLAYER), 'GET /reservations/r1': ok(reservation({ orderId: 'o1' })) });
    renderApp('/reservations/r1');
    expect(await screen.findByRole('link', { name: 'View order status' })).toHaveAttribute('href', '/orders/o1/return');
    expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled();
  });

  it('re-reads a held reservation, so a server clock jump shows without any click', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      serverClock.syncNow(NOW);
      stubApi({ 'GET /me': ok(PLAYER), 'GET /reservations/r1': ok(reservation()) });
      renderApp('/reservations/r1');
      expect(await screen.findByRole('button', { name: 'Pay' })).toBeEnabled();
      // The reviewer advanced the server clock past expiresAt: the next read says so.
      stubApi({ 'GET /me': ok(PLAYER), 'GET /reservations/r1': ok(reservation({ status: 'expired' })) });
      await act(() => vi.advanceTimersByTimeAsync(checkout.RESERVATION_REFRESH_MS));
      expect(await screen.findByText('Reservation expired')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows not found for someone else's reservation", async () => {
    stubApi({ 'GET /me': ok(PLAYER), 'GET /reservations/r1': NOT_FOUND });
    renderApp('/reservations/r1');
    expect(await screen.findByText('Reservation not found')).toBeInTheDocument();
    expect(callsTo('/reservations/r1')).toHaveLength(1);
  });
});

describe('order return page', () => {
  it('polls until the webhook decides, and never writes', async () => {
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(order()) });
    renderApp('/orders/o1/return');
    expect(await screen.findByText('Waiting for payment confirmation…')).toBeInTheDocument();

    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(order({ status: 'confirmed', confirmedAt: NOW })) });
    expect(await screen.findByText('Purchase confirmed', {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See it in My purchases' })).toHaveAttribute('href', '/purchases');
    expect(calls().every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
  });

  it('shows a failed payment and stops polling', async () => {
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(order({ status: 'failed' })) });
    renderApp('/orders/o1/return');
    expect(await screen.findByText('Payment failed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the drop' })).toHaveAttribute('href', '/drops/off1');
    const before = callsTo('/orders/o1').length;
    await new Promise((r) => setTimeout(r, 2_000));
    expect(callsTo('/orders/o1')).toHaveLength(before);
  });

  it('shows a failed payment while the hold lasts, with a retry link', async () => {
    const failed = order({ reservationId: 'r1', payments: [{ status: 'failed', createdAt: NOW }] });
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(failed) });
    renderApp('/orders/o1/return');
    expect(await screen.findByText('Payment failed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/reservations/r1');
    expect(screen.queryByText('Waiting for payment confirmation…')).not.toBeInTheDocument();
  });

  it('says the reservation expired once a failed payment\'s hold lapses, and stops polling', async () => {
    serverClock.syncNow(NOW);
    const failed = order({ reservationId: 'r1', reservationExpiresAt: at(1_500), payments: [{ status: 'failed', createdAt: NOW }] });
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(failed) });
    renderApp('/orders/o1/return');
    expect(await screen.findByRole('link', { name: 'Try again' })).toBeInTheDocument();
    expect(await screen.findByText('Reservation expired before payment', {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
    const before = callsTo('/orders/o1').length;
    await new Promise((r) => setTimeout(r, 2_000));
    expect(callsTo('/orders/o1')).toHaveLength(before);
  });

  it('re-reads a failed payment slowly while its hold lasts', async () => {
    serverClock.syncNow(NOW);
    const failed = order({ reservationId: 'r1', reservationExpiresAt: at(5 * 60_000), payments: [{ status: 'failed', createdAt: NOW }] });
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(failed) });
    renderApp('/orders/o1/return');
    expect(await screen.findByText('Payment failed')).toBeInTheDocument();
    const before = callsTo('/orders/o1').length;
    await new Promise((r) => setTimeout(r, 2_000));
    expect(callsTo('/orders/o1')).toHaveLength(before);
  });

  it('waits again once a retry payment is pending', async () => {
    const retrying = order({
      reservationId: 'r1',
      payments: [
        { status: 'failed', createdAt: NOW },
        { status: 'pending', createdAt: at(1_000) },
      ],
    });
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(retrying) });
    renderApp('/orders/o1/return');
    expect(await screen.findByText('Waiting for payment confirmation…')).toBeInTheDocument();
    expect(screen.queryByText('Payment failed')).not.toBeInTheDocument();
  });

  it('explains a refund after a late payment', async () => {
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': ok(order({ status: 'refunded' })) });
    renderApp('/orders/o1/return');
    expect(await screen.findByText(/Payment refunded/)).toBeInTheDocument();
  });

  it("shows not found for someone else's order", async () => {
    stubApi({ 'GET /me': ok(PLAYER), 'GET /orders/o1': NOT_FOUND });
    renderApp('/orders/o1/return');
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
  });
});
