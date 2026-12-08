import { EmptyState } from '../ui';

/** Stands in for pages built in later tasks (catalog 14, drop/checkout 15, purchases 16, back office 17). */
export function Placeholder({ title }: { title: string }) {
  return <EmptyState title={title} hint="This page is not built yet." />;
}
