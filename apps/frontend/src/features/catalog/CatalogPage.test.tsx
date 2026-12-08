import type { Game, OfferPage, OfferSummary } from '@dropvault/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
});
