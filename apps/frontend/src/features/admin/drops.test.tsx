import type { OfferDetail, OfferSummary, StockView } from '@dropvault/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN, renderApp, stubApi } from '../../app/test-app';

type Call = [string, RequestInit | undefined];
type Reply = { status: number; body?: unknown };

const A = '2d8f4e3a-5f6c-4b7d-8e8f-9a0b1c2d3e4f';
const B = '3e9f5a4b-6a7d-4c8e-9f0a-0b1c2d3e4f5a';

const summary = (o: Partial<OfferSummary> = {}): OfferSummary => ({
  id: A,
  title: 'Gem pack',
  gameId: '0b6f2c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d',
  gameName: 'Astro Raiders',
  category: 'currency_pack',
  priceCents: 499,
  stockType: 'pooled',
  stockTotal: 50,
  available: 40,
  opensAt: '2026-12-08T10:00:00.000Z',
  endsAt: '2026-12-09T10:00:00.000Z',
  state: 'live',
  paused: false,
  perPlayerLimit: 2,
  ...o,
});

const detail = (o: Partial<OfferDetail> = {}): OfferDetail => ({ ...summary(), description: '', reservationTtlSeconds: 420, ...o });

const stock = (o: Partial<StockView> = {}): StockView => ({
  offerId: A,
  stockTotal: 50,
  available: 40,
  reserved: 4,
  sold: 6,
  state: 'live',
  paused: false,
  serverNow: '2026-12-08T12:00:00.000Z',
  ...o,
});

const ok = (body: unknown): Reply => ({ status: 200, body });
const calls = (): Call[] => vi.mocked(fetch).mock.calls as Call[];
const sent = (method: string, path: string) => calls().filter(([url, init]) => url === `/api${path}` && (init?.method ?? 'GET') === method);

function stubDrop(o: { detail?: OfferDetail; stock?: StockView; extra?: Record<string, Reply> } = {}) {
  stubApi({
    'GET /me': ok(ADMIN),
    [`GET /offers/${A}`]: ok(o.detail ?? detail()),
    [`GET /admin/offers/${A}/stock`]: ok(o.stock ?? stock()),
    ...o.extra,
  });
}

/** Wraps the stubbed fetch: `override(url, init)` may answer instead (return undefined to fall through). */
function overrideFetch(override: (url: string, init?: RequestInit) => Promise<Response> | undefined) {
  const base = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation((url, init) => override(url as string, init) ?? base(url as string, init));
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('back office: drops list', () => {
  it('lists drops with pause for a running drop', async () => {
    stubApi({
      'GET /me': ok(ADMIN),
      'GET /admin/offers': ok([summary(), summary({ id: B, title: 'Founders skin', paused: true, available: 50 })]),
      [`POST /admin/offers/${A}/pause`]: ok(detail({ paused: true })),
    });
    const user = userEvent.setup();
    renderApp('/admin/drops');
    expect(await screen.findByRole('link', { name: 'Gem pack' })).toHaveAttribute('href', `/admin/drops/${A}`);
    expect(screen.getByRole('button', { name: 'Resume Founders skin' })).toBeInTheDocument();
    expect(screen.getByText('10 / 50')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pause Gem pack' }));
    await waitFor(() => expect(sent('POST', `/admin/offers/${A}/pause`)).toHaveLength(1));
  });

  it('a row shows the pause at once, even if the list re-read fails', async () => {
    stubApi({
      'GET /me': ok(ADMIN),
      'GET /admin/offers': ok([summary()]),
      [`POST /admin/offers/${A}/pause`]: ok(detail({ paused: true })),
    });
    let listReads = 0;
    overrideFetch((url) => (url === '/api/admin/offers' && ++listReads > 1 ? Promise.resolve(json(500, { error: { code: 'INTERNAL', message: 'down' } })) : undefined));
    const user = userEvent.setup();
    renderApp('/admin/drops');
    await user.click(await screen.findByRole('button', { name: 'Pause Gem pack' }));
    expect(await screen.findByRole('button', { name: 'Resume Gem pack' })).toBeInTheDocument();
  });
});

describe('back office: drop stock page', () => {
  it('links to the public drop page', async () => {
    stubDrop();
    renderApp(`/admin/drops/${A}`);
    expect(await screen.findByRole('link', { name: 'View public page' })).toHaveAttribute('href', `/drops/${A}`);
  });

  it('polls stock every 2 s while live', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubDrop();
    renderApp(`/admin/drops/${A}`);
    expect(await screen.findByLabelText('Available: 40')).toBeInTheDocument();
    expect(screen.getByLabelText('Reserved: 4')).toBeInTheDocument();
    expect(screen.getByLabelText('Sold: 6')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    expect(sent('GET', `/admin/offers/${A}/stock`).length).toBeGreaterThanOrEqual(3);
  });

  it('does not poll an ended drop', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubDrop({ detail: detail({ state: 'ended' }), stock: stock({ state: 'ended' }) });
    renderApp(`/admin/drops/${A}`);
    await screen.findByLabelText('Available: 40');
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(sent('GET', `/admin/offers/${A}/stock`)).toHaveLength(1);
  });

  it('pause sends one request and shows the server answer', async () => {
    stubDrop({ extra: { [`POST /admin/offers/${A}/pause`]: ok(detail({ paused: true })) } });
    const user = userEvent.setup();
    renderApp(`/admin/drops/${A}`);
    await user.dblClick(await screen.findByRole('button', { name: 'Pause sales' }));
    expect(await screen.findByRole('button', { name: 'Resume sales' })).toBeInTheDocument();
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(sent('POST', `/admin/offers/${A}/pause`)).toHaveLength(1);
  });

  it('a poll sent before the pause cannot undo it on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubDrop({ extra: { [`POST /admin/offers/${A}/pause`]: ok(detail({ paused: true })) } });
    let release: (r: Response) => void = () => {};
    let offerReads = 0;
    overrideFetch((url) =>
      url === `/api/offers/${A}` && ++offerReads === 2 ? new Promise<Response>((r) => (release = r)) : undefined,
    );
    renderApp(`/admin/drops/${A}`);
    const pause = await screen.findByRole('button', { name: 'Pause sales' });
    // The 5 s offer poll starts and hangs; the pause is sent and answered meanwhile.
    await act(() => vi.advanceTimersByTimeAsync(5_100));
    expect(offerReads).toBe(2);
    fireEvent.click(pause);
    expect(await screen.findByRole('button', { name: 'Resume sales' })).toBeInTheDocument();
    // The stale poll (read before the pause) lands now.
    await act(async () => release(json(200, detail({ paused: false }))));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(offerReads).toBe(2);
    expect(screen.getByRole('button', { name: 'Resume sales' })).toBeInTheDocument();
  });

  it('an upcoming drop is re-read until it opens', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubDrop({ detail: detail({ state: 'upcoming' }), stock: stock({ state: 'upcoming' }) });
    renderApp(`/admin/drops/${A}`);
    await screen.findByLabelText('Available: 40');
    await act(() => vi.advanceTimersByTimeAsync(10_100));
    expect(sent('GET', `/admin/offers/${A}/stock`).length).toBeGreaterThanOrEqual(2);
  });

  it('a malformed drop id is not found', async () => {
    stubApi({
      'GET /me': ok(ADMIN),
      'GET /offers/nope': { status: 400, body: { error: { code: 'VALIDATION', message: 'id: Invalid UUID' } } },
      'GET /admin/offers/nope/stock': { status: 400, body: { error: { code: 'VALIDATION', message: 'id: Invalid UUID' } } },
    });
    renderApp('/admin/drops/nope');
    expect(await screen.findByText('Drop not found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });

  it('a failed stock re-read says the numbers are stale', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubDrop();
    let reads = 0;
    overrideFetch((url) =>
      url === `/api/admin/offers/${A}/stock` && ++reads > 1 ? Promise.resolve(json(500, { error: { code: 'INTERNAL', message: 'down' } })) : undefined,
    );
    renderApp(`/admin/drops/${A}`);
    await screen.findByLabelText('Available: 40');
    await act(() => vi.advanceTimersByTimeAsync(2_100));
    expect(await screen.findByText(/last update failed/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Available: 40')).toBeInTheDocument();
    expect(screen.queryByText(/refreshing every 2 s/)).not.toBeInTheDocument();
  });

  it('keeps unsaved edits when another admin changes the settings', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubDrop();
    let reads = 0;
    overrideFetch((url) => (url === `/api/offers/${A}` && ++reads > 1 ? Promise.resolve(json(200, detail({ perPlayerLimit: 4 }))) : undefined));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp(`/admin/drops/${A}`);
    const limit = await screen.findByRole('textbox', { name: 'Per-player limit' });
    await user.clear(limit);
    await user.type(limit, '7');
    await act(() => vi.advanceTimersByTimeAsync(5_100));
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(limit).toHaveValue('7');
    expect(screen.getByText(/changed on the server.*limit 4/i)).toBeInTheDocument();
  });

  it('refuses an out-of-range TTL or limit', async () => {
    stubDrop();
    const user = userEvent.setup();
    renderApp(`/admin/drops/${A}`);
    const ttl = await screen.findByRole('textbox', { name: 'Reservation TTL (seconds)' });
    await user.clear(ttl);
    await user.type(ttl, '59');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Must be at least 60')).toBeInTheDocument();
    await user.clear(ttl);
    await user.type(ttl, '420');
    const limit = screen.getByRole('textbox', { name: 'Per-player limit' });
    await user.clear(limit);
    await user.type(limit, '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Must be at least 1')).toBeInTheDocument();
    expect(sent('PATCH', `/admin/offers/${A}`)).toHaveLength(0);
  });

  it('saves only the changed limit', async () => {
    stubDrop({ extra: { [`PATCH /admin/offers/${A}`]: ok(detail({ perPlayerLimit: 5 })) } });
    const user = userEvent.setup();
    renderApp(`/admin/drops/${A}`);
    const limit = await screen.findByRole('textbox', { name: 'Per-player limit' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(limit);
    await user.type(limit, '5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    const [patch] = sent('PATCH', `/admin/offers/${A}`);
    expect(patch![1]!.body).toBe('{"perPlayerLimit":5}');
  });

  it('a server error on save is shown', async () => {
    stubDrop({ extra: { [`PATCH /admin/offers/${A}`]: { status: 400, body: { error: { code: 'VALIDATION', message: 'bad limit' } } } } });
    const user = userEvent.setup();
    renderApp(`/admin/drops/${A}`);
    const limit = await screen.findByRole('textbox', { name: 'Per-player limit' });
    await user.clear(limit);
    await user.type(limit, '5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('bad limit')).toBeInTheDocument();
  });

  it('an unknown drop is not found', async () => {
    stubApi({ 'GET /me': ok(ADMIN) });
    renderApp(`/admin/drops/${A}`);
    expect(await screen.findByText('Drop not found')).toBeInTheDocument();
  });
});
