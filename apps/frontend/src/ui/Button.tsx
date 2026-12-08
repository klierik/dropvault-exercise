import { Button as MButton, type ButtonProps as MButtonProps, type ElementProps } from '@mantine/core';

export type ButtonProps = MButtonProps & ElementProps<'button', keyof MButtonProps>;

/** Themed button (defaults in theme.ts). */
export function Button(props: ButtonProps) {
  return <MButton {...props} />;
}
