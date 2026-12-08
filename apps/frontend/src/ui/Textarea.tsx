import { Textarea as MTextarea, type TextareaProps } from '@mantine/core';

export type { TextareaProps };
export function Textarea(props: TextareaProps) {
  return <MTextarea rows={3} {...props} />;
}
