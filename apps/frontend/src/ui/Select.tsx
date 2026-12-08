import { Select as MSelect, type SelectProps } from '@mantine/core';

export type { SelectProps };
export function Select(props: SelectProps) {
  return <MSelect allowDeselect={false} checkIconPosition="right" {...props} />;
}
