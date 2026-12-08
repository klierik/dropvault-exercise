import { PasswordInput as MPasswordInput, type PasswordInputProps } from '@mantine/core';

export type { PasswordInputProps };
export function PasswordInput(props: PasswordInputProps) {
  return <MPasswordInput {...props} />;
}
