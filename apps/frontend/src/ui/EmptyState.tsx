import { Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <Stack align="center" gap="xs" py="xl">
      <Title order={4}>{title}</Title>
      {hint && <Text c="dimmed">{hint}</Text>}
      {action}
    </Stack>
  );
}
