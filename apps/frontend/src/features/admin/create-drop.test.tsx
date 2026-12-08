import type { Game, OfferDetail } from '@dropvault/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN, PLAYER, renderApp, stubApi } from '../../app/test-app';

type User = ReturnType<typeof userEvent.setup>;
type Call = [string, RequestInit | undefined];

const GAME: Game = { id: '0b6f2c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d', name: 'Astro Raiders', slug: 'astro-raiders' };
const CREATED = { id: 'o1', title: 'Founders skin' } as OfferDetail;

const calls = (): Call[] => vi.mocked(fetch).mock.calls as Call[];
const posts = () => calls().filter(([url, init]) => url === '/api/admin/offers' && init?.method === 'POST');

function stub(me: typeof ADMIN | typeof PLAYER = ADMIN) {
  stubApi({
    'GET /me': { status: 200, body: me },
    'GET /games': { status: 200, body: [GAME] },
    'GET /admin/offers': { status: 200, body: [] },
    'GET /offers/o1': { status: 200, body: CREATED },
    'GET /admin/offers/o1/stock': { status: 404, body: { error: { code: 'NOT_FOUND', message: 'no' } } },
    'POST /admin/offers': { status: 201, body: CREATED },
  });
}

async function setNumber(user: User, label: string, value: string) {
  const input = screen.getByRole('textbox', { name: label });
  await user.clear(input);
  if (value !== '') await user.type(input, value);
}

async function pickDateTime(user: User, label: string, day: string, hh: string, mm: string) {
  await user.click(screen.getByRole('button', { name: label }));
  await user.click(await screen.findByRole('button', { name: day }));
  await user.type(screen.getByLabelText(`${label} hours`), hh);
  await user.type(screen.getByLabelText(`${label} minutes`), mm);
  await user.click(screen.getByRole('button', { name: `Set ${label}` }));
}

/** Every field valid; tests then break one. */
async function fillValid(user: User) {
  await user.click(await screen.findByLabelText(/^Game/, { selector: 'input' }));
  await user.click(await screen.findByRole('option', { name: 'Astro Raiders' }));
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Founders skin');
  await setNumber(user, 'Price (USD)', '19.99');
  await setNumber(user, 'Stock total', '100');
  await setNumber(user, 'Per-player limit', '2');
  await pickDateTime(user, 'Opens', '10 December 2026', '09', '30');
  await pickDateTime(user, 'Ends', '12 December 2026', '18', '00');
}

// Each case types into ~10 fields and two date pickers: ~1.5 s alone, several times that under a full parallel run.
describe('back office: create drop', { timeout: 20_000 }, () => {
  beforeEach(() => {
    // Only Date is faked: the calendars open on December 2026; timers stay real for user-event.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 5, 12, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('blocks submit when ends is not after opens', async () => {
    stub();
    const user = userEvent.setup();
    renderApp('/admin/drops/new');
    await fillValid(user);
    await pickDateTime(user, 'Ends', '10 December 2026', '09', '30');
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    expect(await screen.findByText('Must be after opens')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it('blocks submit when the limit is below 1', async () => {
    stub();
    const user = userEvent.setup();
    renderApp('/admin/drops/new');
    await fillValid(user);
    await setNumber(user, 'Per-player limit', '0');
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    expect(await screen.findByText('Must be at least 1')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it('says what is wrong with the price and title in their own terms', async () => {
    stub();
    const user = userEvent.setup();
    renderApp('/admin/drops/new');
    await fillValid(user);
    await setNumber(user, 'Price (USD)', '0');
    const title = screen.getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, '   ');
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    expect(await screen.findByText('Must be at least $0.01')).toBeInTheDocument();
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it('creates a drop and opens its page', async () => {
    stub();
    const user = userEvent.setup();
    const { router } = renderApp('/admin/drops/new');
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/drops/o1'));
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(posts()[0]![1]!.body as string)).toMatchObject({
      gameId: GAME.id,
      title: 'Founders skin',
      priceCents: 1999,
      stockType: 'pooled',
      stockTotal: 100,
      perPlayerLimit: 2,
      // Local New York wall times, sent as UTC.
      opensAt: '2026-12-10T14:30:00.000Z',
      endsAt: '2026-12-12T23:00:00.000Z',
    });
  });

  it('a double click creates one drop', async () => {
    stub();
    const user = userEvent.setup();
    const { router } = renderApp('/admin/drops/new');
    await fillValid(user);
    // Two clicks in one task: the second lands before React re-renders with isPending.
    const submit = screen.getByRole('button', { name: 'Create drop' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/drops/o1'));
    expect(posts()).toHaveLength(1);
  });

  it('a player sees Forbidden on the back office', async () => {
    stub(PLAYER);
    renderApp('/admin/drops');
    expect(await screen.findByRole('heading', { name: /no access/i })).toBeInTheDocument();
    expect(calls().some(([url]) => url.startsWith('/api/admin/'))).toBe(false);
  });

  it('/admin goes to drops', async () => {
    stub();
    const { router } = renderApp('/admin');
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/drops'));
  });
});
