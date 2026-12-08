import type { SessionUser } from '@dropvault/contracts';
import { Outlet, useNavigate } from 'react-router';
import { useLogout, useSession } from '../features/auth/useSession';
import { useOngoingReservations } from '../features/reservations/useMyReservations';
import { AppShell, toast, type NavItem } from '../ui';

/** Nav by role. Showing or hiding links is UX only; the API enforces roles. Admins can buy too. */
function navFor(user: SessionUser | null, ongoing: number): NavItem[] {
  const nav: NavItem[] = [{ label: 'Drops', to: '/' }];
  if (user && ongoing > 0) nav.push({ label: 'My reservations', to: '/reservations' });
  if (user) nav.push({ label: 'My purchases', to: '/purchases' });
  if (user?.role === 'admin') nav.push({ label: 'Back office', to: '/admin' });
  return nav;
}

export function Layout() {
  const { user } = useSession();
  const { ongoing } = useOngoingReservations(user !== null);
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <AppShell nav={navFor(user, ongoing.length)} user={user} onLogout={() =>
        logout.mutate(undefined, {
          onSuccess: () => navigate('/login'),
          onError: () => toast.error('Could not log out. Try again.'),
        })
      }>
      <Outlet />
    </AppShell>
  );
}
