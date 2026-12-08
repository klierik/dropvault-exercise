import { Anchor, EmptyState } from '../ui';
import { Link } from 'react-router';

export function Forbidden() {
  return <EmptyState title="No access" hint="This page is for another role." action={<Anchor component={Link} to="/">Back to drops</Anchor>} />;
}
