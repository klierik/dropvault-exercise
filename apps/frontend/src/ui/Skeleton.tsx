import { Skeleton as MSkeleton, Stack } from '@mantine/core';

/** Loading placeholder: `lines` bars. */
export function Skeleton({ lines = 3, height = 16 }: { lines?: number; height?: number }) {
  return (
    <Stack gap="sm" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <MSkeleton key={i} height={height} width={i === lines - 1 ? '60%' : '100%'} />
      ))}
    </Stack>
  );
}
