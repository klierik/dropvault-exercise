import { MAX_PRICE } from '@dropvault/contracts';
import { Group, Input, NumberInput, Stack } from '@mantine/core';

export type PriceRangeValue = [min: number | null, max: number | null];

/** Price filter in whole currency units on screen, cents in `value`/`onChange` (what the API takes). */
export function PriceRange({
  value,
  onChange,
  label = 'Price',
  error,
}: {
  value: PriceRangeValue;
  onChange: (value: PriceRangeValue) => void;
  label?: string;
  error?: string;
}) {
  const toUnits = (cents: number | null): number | string => (cents === null ? '' : cents / 100);
  const toCents = (v: number | string): number | null => (v === '' || v === null ? null : Math.round(Number(v) * 100));
  return (
    <Stack gap={4}>
      <Group gap="xs" align="end" wrap="nowrap">
        <NumberInput
          label={`${label} from`}
          placeholder="0"
          min={0}
          max={MAX_PRICE}
          allowNegative={false}
          decimalScale={2}
          prefix="$"
          value={toUnits(value[0])}
          onChange={(v) => onChange([toCents(v), value[1]])}
        />
        <NumberInput
          label="to"
          placeholder="100"
          min={0}
          max={MAX_PRICE}
          allowNegative={false}
          decimalScale={2}
          prefix="$"
          value={toUnits(value[1])}
          onChange={(v) => onChange([value[0], toCents(v)])}
        />
      </Group>
      {error && <Input.Error>{error}</Input.Error>}
    </Stack>
  );
}
