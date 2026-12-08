import { NumberInput as MNumberInput, type NumberInputProps } from '@mantine/core';

export type { NumberInputProps };
export function NumberInput(props: NumberInputProps) {
  return <MNumberInput allowDecimal={false} {...props} />;
}
