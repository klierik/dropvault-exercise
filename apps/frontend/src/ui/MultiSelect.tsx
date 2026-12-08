import { MultiSelect as MMultiSelect, type MultiSelectProps } from '@mantine/core';

export type { MultiSelectProps };

/**
 * Mantine reserves 100px for the search field after the pills, so one picked value already pushed the field onto
 * an empty second row; a narrow field keeps pills and search on one row until the pills themselves fill it.
 */
export function MultiSelect(props: MultiSelectProps) {
  return <MMultiSelect searchable clearable checkIconPosition="right" styles={{ inputField: { minWidth: '2rem' } }} {...props} />;
}
