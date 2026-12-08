import { Navigate, Outlet, useLocation } from 'react-router';
import { ErrorState, Skeleton } from '../../ui';
import { useSession } from './useSession';

/**
 * Pages that need a session. Logged out (401) → /login?next=<this page>; session unknown because the
 * backend failed → an error with retry, never the login form. The API's 401 is the real control.
 */
export function ProtectedRoute() {
  const { user, isPending, error, refetch } = useSession();
  const location = useLocation();
  if (isPending) return <Skeleton />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <Outlet />;
}
