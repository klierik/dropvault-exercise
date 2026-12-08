import type { AdminOrderDetail, AdminOrderPage, AdminOrderView } from '@dropvault/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN, renderApp, stubApi } from '../../app/test-app';

type Call = [string, RequestInit | undefined];

const ORDER = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const OFFER = '2d8f4e3a-5f6c-4b7d-8e8f-9a0b1c2d3e4f';

const view = (o: Partial<AdminOrderView> = {}): AdminOrderView => ({
  id: ORDER,
  buyerEmail: 'player1@dropvault.test',
  holderEmail: 'player1@dropvault.test',
  offerId: OFFER,
  offerTitle: 'Gem pack',
  qty: 2,
  serials: null,
  status: 'confirmed',
  createdAt: '2026-12-08T12:00:00.000Z',
  paymentStatus: 'succeeded',
  ...o,
});

const page = (items: AdminOrderView[]): AdminOrderPage => ({ items, total: items.length, page: 1, pageSize: 50 });

const DETAIL: AdminOrderDetail = {
  ...view(),
  receiptId: 'rcpt_abc',
  confirmedAt: '2026-12-08T12:01:00.000Z',
  payments: [{ providerPaymentId: 'pay_1', status: 'succeeded', amountCents: 998, createdAt: '2026-12-08T12:00:30.000Z', settledAt: '2026-12-08T12:01:00.000Z' }],
  webhookEvents: [
    { receivedAt: '2026-12-08T12:01:00.000Z', type: 'payment.succeeded', eventId: 'evt_1', signatureValid: true, outcome: 'applied' },
    { receivedAt: '2026-12-08T12:01:01.000Z', type: 'payment.succeeded', eventId: null, signatureValid: true, outcome: 'duplicate' },
    { receivedAt: '2026-12-08T12:02:00.000Z', type: 'payment.failed', eventId: 'evt_2', signatureValid: true, outcome: 'ignored_terminal' },
  ],
};

const ok = (body: unknown) => ({ status: 200, body });
const calls = (): Call[] => vi.mocked(fetch).mock.calls as Call[];
const urls = (prefix: string) => calls().map(([url]) => url).filter((u) => u.startsWith(prefix));

afterEach(() => vi.unstubAllGlobals());

describe('back office: orders', () => {
  it('drops bad URL keys and loads the list', async () => {
    stubApi({ 'GET /me': ok(ADMIN), 'GET /admin/offers': ok([]), 'GET /admin/orders': ok(page([view()])) });
    renderApp('/admin/orders?status=bogus&page=x');
    expect(await screen.findByText('player1@dropvault.test')).toBeInTheDocument();
    expect(urls('/api/admin/orders')).toEqual(['/api/admin/orders']);
  });

  it('filters by status through the URL', async () => {
    stubApi({
      'GET /me': ok(ADMIN),
      'GET /admin/offers': ok([]),
      'GET /admin/orders': ok(page([view()])),
      'GET /admin/orders?status=refunded': ok(page([])),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/admin/orders');
    await screen.findByText('player1@dropvault.test');
    await user.click(screen.getByLabelText('Status', { selector: 'input' }));
    await user.click(await screen.findByRole('option', { name: 'Refunded' }));
    await waitFor(() => expect(router.state.location.search).toBe('?status=refunded'));
    expect(await screen.findByText('No orders match')).toBeInTheDocument();
  });

  it('shows payments and webhook history', async () => {
    stubApi({ 'GET /me': ok(ADMIN), [`GET /admin/orders/${ORDER}`]: ok(DETAIL) });
    renderApp(`/admin/orders/${ORDER}`);
    const history = await screen.findByRole('table', { name: 'Webhook history' });
    const rows = within(history).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getByText('no event id')).toBeInTheDocument();
    expect(within(history).getByText('duplicate')).toBeInTheDocument();
    expect(within(history).getByText('ignored_terminal')).toBeInTheDocument();
    const payments = screen.getByRole('table', { name: 'Payments' });
    expect(within(payments).getByText('pay_1')).toBeInTheDocument();
    expect(screen.getByText('rcpt_abc')).toBeInTheDocument();
  });

  it('shows a drop filter from the URL even when the drop list lacks it', async () => {
    stubApi({ 'GET /me': ok(ADMIN), 'GET /admin/offers': ok([]), [`GET /admin/orders?offerId=${OFFER}`]: ok(page([view()])) });
    renderApp(`/admin/orders?offerId=${OFFER}`);
    await screen.findByText('player1@dropvault.test');
    expect(screen.getByLabelText('Drop', { selector: 'input' })).toHaveValue(`Drop ${OFFER.slice(0, 8)}`);
  });

  it('a page past the end offers a way back', async () => {
    stubApi({
      'GET /me': ok(ADMIN),
      'GET /admin/offers': ok([]),
      'GET /admin/orders?page=9': ok({ items: [], total: 3, page: 9, pageSize: 50 }),
      'GET /admin/orders': ok(page([view()])),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/admin/orders?page=9');
    await user.click(await screen.findByRole('button', { name: 'Go to page 1' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('renders repeated identical webhooks without key clashes', async () => {
    const dup = { receivedAt: '2026-12-08T12:01:01.000Z', type: 'payment.succeeded', eventId: null, signatureValid: true, outcome: 'duplicate' as const };
    stubApi({ 'GET /me': ok(ADMIN), [`GET /admin/orders/${ORDER}`]: ok({ ...DETAIL, webhookEvents: [DETAIL.webhookEvents[0]!, dup, dup] }) });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderApp(`/admin/orders/${ORDER}`);
    const history = await screen.findByRole('table', { name: 'Webhook history' });
    expect(within(history).getAllByRole('row').slice(1)).toHaveLength(3);
    expect(errors.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false);
    errors.mockRestore();
  });

  it('an unknown order is not found', async () => {
    stubApi({ 'GET /me': ok(ADMIN) });
    renderApp('/admin/orders/x');
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
    expect(urls('/api/admin/orders/x')).toHaveLength(1);
  });
});
