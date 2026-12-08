import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN, PLAYER, renderApp, stubApi, UNAUTHENTICATED } from '../../app/test-app';

afterEach(() => vi.unstubAllGlobals());

describe('session and role routes', () => {
  it('a logged-out visitor sees the public page, not an error (GET /me → 401 means no session)', async () => {
    stubApi({ 'GET /me': UNAUTHENTICATED });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a protected page sends a logged-out visitor to /login?next=<path>', async () => {
    stubApi({ 'GET /me': UNAUTHENTICATED });
    const { router } = renderApp('/purchases');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toBe('?next=%2Fpurchases');
  });

  it('a protected page shows an error, not the login form, when /me fails for another reason (backend down)', async () => {
    stubApi({ 'GET /me': { status: 502, raw: '<html>Bad Gateway</html>' } });
    const { router } = renderApp('/purchases');
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/i);
    expect(router.state.location.pathname).toBe('/purchases');
  });

  it('a player opening the back office gets Forbidden', async () => {
    stubApi({ 'GET /me': { status: 200, body: PLAYER } });
    renderApp('/admin');
    expect(await screen.findByRole('heading', { name: /no access/i })).toBeInTheDocument();
  });

  it('nav follows the role: player sees My purchases, admin sees Back office', async () => {
    stubApi({ 'GET /me': { status: 200, body: PLAYER } });
    const player = renderApp('/');
    expect(await screen.findByRole('link', { name: 'My purchases' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back office' })).not.toBeInTheDocument();
    player.unmount();

    stubApi({ 'GET /me': { status: 200, body: ADMIN } });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Back office' })).toBeInTheDocument();
  });

  it('logging in goes to the next path; a hostile next goes home', async () => {
    stubApi({ 'GET /me': UNAUTHENTICATED, 'POST /auth/login': { status: 200, body: PLAYER } });
    const { router } = renderApp('/login?next=%2F%2Fevil.example');
    await userEvent.type(await screen.findByLabelText(/email/i), 'player1@dropvault.test');
    await userEvent.type(screen.getByLabelText(/^password/i), 'dropvault');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('wrong credentials show a message and stay on the login page', async () => {
    stubApi({ 'GET /me': UNAUTHENTICATED, 'POST /auth/login': UNAUTHENTICATED });
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText(/email/i), 'player1@dropvault.test');
    await userEvent.type(screen.getByLabelText(/^password/i), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Wrong email or password')).toBeInTheDocument();
  });

  it('logging out clears the session and lands on /login', async () => {
    stubApi({ 'GET /me': { status: 200, body: PLAYER }, 'POST /auth/logout': { status: 204 } });
    const { router } = renderApp('/purchases');
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.queryByRole('link', { name: 'My purchases' })).not.toBeInTheDocument();
  });

  it('a failed logout keeps the user logged in and says so (the cookie is still there)', async () => {
    stubApi({ 'GET /me': { status: 200, body: PLAYER }, 'POST /auth/logout': { status: 502, raw: '<html>Bad Gateway</html>' } });
    const { router } = renderApp('/purchases');
    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByText('Could not log out. Try again.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/purchases');
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
  });

  it('an unknown path shows Not found', async () => {
    stubApi({ 'GET /me': UNAUTHENTICATED });
    renderApp('/no-such-page');
    expect(await screen.findByRole('heading', { name: /not found/i })).toBeInTheDocument();
  });
});
