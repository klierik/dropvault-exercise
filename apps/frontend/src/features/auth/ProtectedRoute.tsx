import { Navigate, Outlet, useLocation } from 'react-router';
import { Skeleton } from '../../ui';
import { useSession } from './useSession';

/** Pages that need a session. Logged out → /login?next=<this page>. The API's 401 is the real control. */
export function ProtectedRoute() {
  const { user, isPending } = useSession();
  const location = useLocation();
  if (isPending) return <Skeleton />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <Outlet />;
}
