import { Anchor, EmptyState } from '../ui';
import { Link } from 'react-router';

export function NotFound() {
  return <EmptyState title="Page not found" action={<Anchor component={Link} to="/">Back to drops</Anchor>} />;
}
