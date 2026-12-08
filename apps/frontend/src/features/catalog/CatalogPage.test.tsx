import type { Game, OfferPage, OfferSummary } from '@dropvault/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverClock } from '../../api/server-clock';
import { renderApp, stubApi, UNAUTHENTICATED } from '../../app/test-app';

afterEach(() => vi.unstubAllGlobals());

const GAMES: Game[] = [
  { id: '0b6f2c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d', name: 'Astro Raiders', slug: 'astro-raiders' },
  { id: '1c7e3d2f-4e5b-4a6c-9d7e-8f9a0b1c2d3e', name: 'Dungeon Bloom', slug: 'dungeon-bloom' },
];

const OFFER: OfferSummary = {
  id: '2d8f4e3a-5f6c-4b7d-8e8f-9a0b1c2d3e4f',
  title: 'Founders skin',
  gameId: GAMES[0]!.id,
  gameName: 'Astro Raiders',
  category: 'skin',
  priceCents: 1999,
  stockType: 'numbered',
  stockTotal: 300,
  available: 120,
  opensAt: '2026-12-08T10:00:00.000Z',
  endsAt: '2026-12-09T10:00:00.000Z',
  state: 'live',
  paused: false,
  perPlayerLimit: 2,
};

const page = (items: OfferSummary[]): OfferPage => ({ items, total: items.length, page: 1, pageSize: 24 });
const UNKNOWN_GAME = '3e9a5f4b-6a7d-4c8e-9f0a-1b2c3d4e5f60';

const base = { 'GET /me': UNAUTHENTICATED, 'GET /games': { status: 200, body: GAMES } };

describe('catalog page', () => {
  it('sends the URL filters to the API and links each offer to its drop page', async () => {
    stubApi({ ...base, 'GET /offers?category=skin': { status: 200, body: page([OFFER]) } });
    renderApp('/?category=skin');
    const card = await screen.findByRole('link', { name: 'Founders skin' });
    expect(card).toHaveAttribute('href', `/drops/${OFFER.id}`);
  });

  it('a filter change rewrites the URL and goes back to page 1', async () => {
    stubApi({
      ...base,
      'GET /offers?category=skin&page=3': { status: 200, body: { ...page([OFFER]), page: 3, total: 100 } },
      'GET /offers?category=skin&state=live': { status: 200, body: page([OFFER]) },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/?category=skin&page=3');
    await screen.findByRole('link', { name: 'Founders skin' });
    await user.click(screen.getByLabelText('State', { selector: 'input' }));
    await user.click(await screen.findByRole('option', { name: 'Live' }));
    await waitFor(() => expect(router.state.location.search).toBe('?category=skin&state=live'));
  });

  it('an upcoming card turns live when its countdown ends, without a reload', async () => {
    const now = '2026-12-08T12:00:00.000Z';
    serverClock.syncNow(now);
    const opensAt = new Date(Date.parse(now) + 1_500).toISOString();
    stubApi({ ...base, 'GET /offers': { status: 200, body: page([{ ...OFFER, state: 'upcoming', opensAt }]) } });
    renderApp('/');
    expect(await screen.findByText(/Opens in/)).toBeInTheDocument();
    stubApi({ ...base, 'GET /offers': { status: 200, body: page([{ ...OFFER, state: 'live', opensAt }]) } });
    await waitFor(() => expect(screen.queryByText(/Opens in/)).not.toBeInTheDocument(), { timeout: 3_000 });
  });

  it('says so when nothing matches', async () => {
    stubApi({ ...base, 'GET /offers': { status: 200, body: page([]) } });
    renderApp('/');
    expect(await screen.findByText('No drops match these filters')).toBeInTheDocument();
  });

  it('a failed request shows an error and keeps the filters usable', async () => {
    stubApi({ ...base, 'GET /offers': { status: 502, raw: '<html>Bad Gateway</html>' } });
    renderApp('/');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search' })).toBeEnabled();
  });

  it('keeps a trailing space while the user pauses mid-search', async () => {
    stubApi({
      ...base,
      'GET /offers': { status: 200, body: page([OFFER]) },
      'GET /offers?q=dragon': { status: 200, body: page([OFFER]) },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/');
    const search = await screen.findByRole('textbox', { name: 'Search' });
    await user.type(search, 'dragon ');
    await waitFor(() => expect(router.state.location.search).toBe('?q=dragon'));
    await user.type(search, 'slayer');
    expect(search).toHaveValue('dragon slayer');
  });

  it('inputs refuse values the API would drop (negative price, over-long search)', async () => {
    stubApi({ ...base, 'GET /offers': { status: 200, body: page([OFFER]) } });
    const user = userEvent.setup();
    renderApp('/');
    expect(await screen.findByRole('textbox', { name: 'Search' })).toHaveAttribute('maxlength', '100');
    const priceFrom = screen.getByRole('textbox', { name: 'Price from' });
    await user.type(priceFrom, '-5');
    expect(priceFrom).toHaveValue('$5');
  });

  it('a hand-edited URL still renders, with the bad keys left out of the request', async () => {
    stubApi({ ...base, 'GET /offers?state=live': { status: 200, body: page([OFFER]) } });
    renderApp('/?category=hats&page=-2&priceMin=abc&state=live');
    expect(await screen.findByRole('link', { name: 'Founders skin' })).toBeInTheDocument();
  });

  it('a price typed in writes the URL after the pause', async () => {
    stubApi({
      ...base,
      'GET /offers': { status: 200, body: page([OFFER]) },
      'GET /offers?priceMin=5.00': { status: 200, body: page([OFFER]) },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/');
    await user.type(await screen.findByRole('textbox', { name: 'Price from' }), '5');
    await waitFor(() => expect(router.state.location.search).toBe('?priceMin=5.00'));
  });

  it('says why when the minimum price is above the maximum', async () => {
    stubApi({ ...base, 'GET /offers?priceMin=50.00&priceMax=10.00': { status: 200, body: page([]) } });
    renderApp('/?priceMin=50.00&priceMax=10.00');
    expect(await screen.findByText('Price from is above price to')).toBeInTheDocument();
  });

  it('a page past the last result offers page 1, keeping the filters', async () => {
    stubApi({
      ...base,
      'GET /offers?state=live&page=5': { status: 200, body: { items: [], total: 30, page: 5, pageSize: 24 } },
      'GET /offers?state=live': { status: 200, body: page([OFFER]) },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/?state=live&page=5');
    await user.click(await screen.findByRole('button', { name: 'Go to page 1' }));
    await waitFor(() => expect(router.state.location.search).toBe('?state=live'));
  });

  it('a game filter stays visible and removable when the game list is unavailable', async () => {
    stubApi({
      'GET /me': UNAUTHENTICATED,
      'GET /games': { status: 502, raw: '<html>Bad Gateway</html>' },
      [`GET /offers?gameIds=${UNKNOWN_GAME}`]: { status: 200, body: page([OFFER]) },
    });
    renderApp(`/?gameIds=${UNKNOWN_GAME}`);
    // The pill (MultiSelect also keeps a hidden option with the same label).
    expect((await screen.findAllByText('Unknown game')).some((el) => el.closest('.mantine-Pill-root'))).toBe(true);
    expect(await screen.findByText('Could not load the game list')).toBeInTheDocument();
  });

  it('Back returns to the previous filters', async () => {
    stubApi({
      ...base,
      'GET /offers?state=live': { status: 200, body: page([OFFER]) },
      'GET /offers?category=skin&state=live': { status: 200, body: page([OFFER]) },
    });
    const user = userEvent.setup();
    const { router } = renderApp('/?state=live');
    await screen.findByRole('link', { name: 'Founders skin' });
    await user.click(screen.getByLabelText('Category', { selector: 'input' }));
    await user.click(await screen.findByRole('option', { name: 'Skin' }));
    await waitFor(() => expect(router.state.location.search).toBe('?category=skin&state=live'));
    await router.navigate(-1);
    await waitFor(() => expect(router.state.location.search).toBe('?state=live'));
  });

  it('after a failed load, changing a filter loads again', async () => {
    stubApi({
      ...base,
      'GET /offers': { status: 502, raw: '<html>Bad Gateway</html>' },
      'GET /offers?state=live': { status: 200, body: page([OFFER]) },
    });
    const user = userEvent.setup();
    renderApp('/');
    await screen.findByRole('alert');
    await user.click(screen.getByLabelText('State', { selector: 'input' }));
    await user.click(await screen.findByRole('option', { name: 'Live' }));
    expect(await screen.findByRole('link', { name: 'Founders skin' })).toBeInTheDocument();
  });

  it('shows that results are updating while the old cards stay on screen', async () => {
    stubApi({ ...base, 'GET /offers': { status: 200, body: page([OFFER]) } });
    const stubbed = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url.includes('state=live') ? new Promise<Response>(() => {}) : stubbed(url, init),
    );
    const user = userEvent.setup();
    renderApp('/');
    await screen.findByRole('link', { name: 'Founders skin' });
    await user.click(screen.getByLabelText('State', { selector: 'input' }));
    await user.click(await screen.findByRole('option', { name: 'Live' }));
    expect(await screen.findByLabelText('Updating results')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Founders skin' })).toBeInTheDocument();
  });
});
