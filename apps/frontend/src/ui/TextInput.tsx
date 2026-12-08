import { TextInput as MTextInput, type TextInputProps } from '@mantine/core';

export type { TextInputProps };
export function TextInput(props: TextInputProps) {
  return <MTextInput {...props} />;
}
