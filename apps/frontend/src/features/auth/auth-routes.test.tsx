import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN, PLAYER, renderApp, stubApi, UNAUTHENTICATED } from '../../app/test-app';

afterEach(() => vi.unstubAllGlobals());

// `/` is the catalog: give it an empty answer so these tests see auth behaviour, not a catalog error.
const CATALOG = {
  'GET /offers': { status: 200, body: { items: [], total: 0, page: 1, pageSize: 24 } },
  'GET /games': { status: 200, body: [] },
};

describe('session and role routes', () => {
  it('a logged-out visitor sees the public page, not an error (GET /me → 401 means no session)', async () => {
    stubApi({ ...CATALOG, 'GET /me': UNAUTHENTICATED });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a protected page sends a logged-out visitor to /login?next=<path>', async () => {
    stubApi({ ...CATALOG, 'GET /me': UNAUTHENTICATED });
    const { router } = renderApp('/purchases');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toBe('?next=%2Fpurchases');
  });

  it('a protected page shows an error, not the login form, when /me fails for another reason (backend down)', async () => {
    stubApi({ ...CATALOG, 'GET /me': { status: 502, raw: '<html>Bad Gateway</html>' } });
    const { router } = renderApp('/purchases');
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/i);
    expect(router.state.location.pathname).toBe('/purchases');
  });

  it('a player opening the back office gets Forbidden', async () => {
    stubApi({ ...CATALOG, 'GET /me': { status: 200, body: PLAYER } });
    renderApp('/admin');
    expect(await screen.findByRole('heading', { name: /no access/i })).toBeInTheDocument();
  });

  it('nav follows the role: player sees My purchases, admin sees Back office', async () => {
    stubApi({ ...CATALOG, 'GET /me': { status: 200, body: PLAYER } });
    const player = renderApp('/');
    expect(await screen.findByRole('link', { name: 'My purchases' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back office' })).not.toBeInTheDocument();
    player.unmount();

    stubApi({ ...CATALOG, 'GET /me': { status: 200, body: ADMIN } });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Back office' })).toBeInTheDocument();
  });

  it('the nav marks the current section, including its sub-pages', async () => {
    stubApi({ ...CATALOG, 'GET /me': { status: 200, body: ADMIN } });
    renderApp('/admin/drops');
    const current = await screen.findByRole('link', { name: 'Back office' });
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current).toHaveAttribute('data-variant', 'light');
    const other = screen.getByRole('link', { name: 'Drops' });
    expect(other).not.toHaveAttribute('aria-current');
    expect(other).toHaveAttribute('data-variant', 'subtle');
  });

  it('logging in goes to the next path; a hostile next goes home', async () => {
    stubApi({ ...CATALOG, 'GET /me': UNAUTHENTICATED, 'POST /auth/login': { status: 200, body: PLAYER } });
    const { router } = renderApp('/login?next=%2F%2Fevil.example');
    await userEvent.type(await screen.findByLabelText(/email/i), 'player1@dropvault.test');
    await userEvent.type(screen.getByLabelText(/^password/i), 'dropvault');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('a demo account click fills the login form without logging in', async () => {
    stubApi({ ...CATALOG, 'GET /me': UNAUTHENTICATED });
    renderApp('/login');
    await userEvent.click(await screen.findByRole('button', { name: 'player3@dropvault.test:dropvault' }));
    expect(screen.getByLabelText(/email/i)).toHaveValue('player3@dropvault.test');
    expect(screen.getByLabelText(/^password/i)).toHaveValue('dropvault');
    await userEvent.click(screen.getByRole('button', { name: 'admin@dropvault.test:dropvault' }));
    expect(screen.getByLabelText(/email/i)).toHaveValue('admin@dropvault.test');
    const posts = vi.mocked(fetch).mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
    expect(posts).toHaveLength(0);
  });

  it('wrong credentials show a message and stay on the login page', async () => {
    stubApi({ ...CATALOG, 'GET /me': UNAUTHENTICATED, 'POST /auth/login': UNAUTHENTICATED });
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText(/email/i), 'player1@dropvault.test');
    await userEvent.type(screen.getByLabelText(/^password/i), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Wrong email or password')).toBeInTheDocument();
  });

  it('logging out clears the session and lands on /login', async () => {
    stubApi({ ...CATALOG, 'GET /me': { status: 200, body: PLAYER }, 'POST /auth/logout': { status: 204 } });
    const { router } = renderApp('/purchases');
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.queryByRole('link', { name: 'My purchases' })).not.toBeInTheDocument();
  });

  it('a failed logout keeps the user logged in and says so (the cookie is still there)', async () => {
    stubApi({ ...CATALOG, 'GET /me': { status: 200, body: PLAYER }, 'POST /auth/logout': { status: 502, raw: '<html>Bad Gateway</html>' } });
    const { router } = renderApp('/purchases');
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByText('Could not log out. Try again.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/purchases');
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
  });

  it('an unknown path shows Not found', async () => {
    stubApi({ ...CATALOG, 'GET /me': UNAUTHENTICATED });
    renderApp('/no-such-page');
    expect(await screen.findByRole('heading', { name: /not found/i })).toBeInTheDocument();
  });
});
