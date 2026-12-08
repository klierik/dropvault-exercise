import { DateTimePicker } from '@mantine/dates';
import dayjs from 'dayjs';
import type { ReactNode } from 'react';

/** Mantine's value format: local wall time without a zone. */
const LOCAL = 'YYYY-MM-DD HH:mm:ss';

/**
 * One instant (date + time to the minute) entered in the browser's zone. `value` and `onChange` are ISO UTC,
 * the API's format; the zone is shown so an admin knows which wall clock the times are in.
 */
export function DateTimeInput({
  label,
  value,
  onChange,
  error,
  required,
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null) => void;
  error?: ReactNode;
  required?: boolean;
}) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <DateTimePicker
      label={label}
      aria-label={label}
      description={`Times in ${timeZone}`}
      error={error}
      required={required}
      value={value === null ? null : dayjs(value).format(LOCAL)}
      onChange={(local) => onChange(local === null ? null : dayjs(local).toDate().toISOString())}
      valueFormat="D MMM YYYY, HH:mm"
      placeholder="Pick date and time"
      timePickerProps={{ hoursInputLabel: `${label} hours`, minutesInputLabel: `${label} minutes` }}
      submitButtonProps={{ 'aria-label': `Set ${label}` }}
    />
  );
}
