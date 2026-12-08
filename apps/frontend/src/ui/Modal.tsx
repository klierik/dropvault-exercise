import { Modal as MModal, type ModalProps } from '@mantine/core';

export type { ModalProps };
export function Modal(props: ModalProps) {
  return <MModal centered radius="lg" overlayProps={{ backgroundOpacity: 0.4, blur: 2 }} {...props} />;
}
