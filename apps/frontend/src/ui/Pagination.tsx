import { Pagination as MPagination } from '@mantine/core';

/** 1-based page; `total` = number of pages. Hidden when there is only one page. */
export function Pagination({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  if (total <= 1) return null;
  return <MPagination value={page} total={total} onChange={onChange} withEdges getControlProps={(c) => ({ 'aria-label': `${c} page` })} />;
}
