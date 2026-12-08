import { Input } from '@mantine/core';
import type { ReactNode } from 'react';

/** Label + error around a custom control (SerialPicker, DateTimeRangePicker) to match themed inputs. */
export function FormField({
  label,
  error,
  description,
  required,
  children,
}: {
  label: ReactNode;
  error?: ReactNode;
  description?: ReactNode;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <Input.Wrapper label={label} error={error} description={description} required={required}>
      {children}
    </Input.Wrapper>
  );
}
