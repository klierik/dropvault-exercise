import type { UserRole } from '@dropvault/contracts';
import { Outlet } from 'react-router';
import { Forbidden } from '../../pages/Forbidden';
import { useSession } from './useSession';

/**
 * Hides pages of another role (nested inside ProtectedRoute). A convenience only: the API answers
 * 403 to the wrong role whatever the UI shows.
 */
export function RoleRoute({ role }: { role: UserRole }) {
  const { user } = useSession();
  return user?.role === role ? <Outlet /> : <Forbidden />;
}
