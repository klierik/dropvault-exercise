import { MultiSelect as MMultiSelect, type MultiSelectProps } from '@mantine/core';

export type { MultiSelectProps };
export function MultiSelect(props: MultiSelectProps) {
  return <MMultiSelect searchable clearable checkIconPosition="right" {...props} />;
}
