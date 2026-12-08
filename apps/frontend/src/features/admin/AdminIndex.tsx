import { Navigate } from 'react-router';

export function AdminIndex() {
  return <Navigate to="/admin/drops" replace />;
}
