import type { SessionUser } from '@dropvault/contracts';
import { Outlet, useNavigate } from 'react-router';
import { useLogout, useSession } from '../features/auth/useSession';
import { AppShell, toast, type NavItem } from '../ui';

/** Nav by role. Showing or hiding links is UX only; the API enforces roles. */
function navFor(user: SessionUser | null): NavItem[] {
  const nav: NavItem[] = [{ label: 'Drops', to: '/' }];
  if (user?.role === 'player') nav.push({ label: 'My purchases', to: '/purchases' });
  if (user?.role === 'admin') nav.push({ label: 'Back office', to: '/admin' });
  return nav;
}

export function Layout() {
  const { user } = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <AppShell nav={navFor(user)} user={user} onLogout={() =>
        logout.mutate(undefined, {
          onSuccess: () => navigate('/login'),
          onError: () => toast.error('Could not log out. Try again.'),
        })
      }>
      <Outlet />
    </AppShell>
  );
}
