import { Paper, Text } from '@mantine/core';

/** One big number with its label; the accessible name reads "<label>: <value>". */
export function StatTile({ label, value }: { label: string; value: number | string }) {
  return (
    <Paper withBorder p="md" radius="md" role="group" aria-label={`${label}: ${value}`}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
        {label}
      </Text>
      <Text fz={28} fw={700}>
        {value}
      </Text>
    </Paper>
  );
}
