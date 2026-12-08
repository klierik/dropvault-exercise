import type { PurchaseItem } from '@dropvault/contracts';
import { useState } from 'react';
import { Center, formatDateTime, Modal, QrCode, Stack, Text } from '../../ui';
import { unitsLabel } from './usePurchases';

/** The receipt QR encodes the server's unguessable receipt id and nothing else. */
export function ReceiptModal({ item, onClose }: { item: PurchaseItem | null; onClose: () => void }) {
  // Keep the last receipt while the close transition runs, so the dialog does not go blank as it fades out.
  const [last, setLast] = useState(item);
  if (item && item !== last) setLast(item);
  const shown = item ?? last;
  const receiptId = shown?.receiptId;
  return (
    <Modal opened={Boolean(item?.receiptId)} onClose={onClose} title="Receipt">
      {shown && receiptId && (
        <Stack gap="sm">
          <Center>
            <QrCode value={receiptId} />
          </Center>
          <Text fw={600}>{shown.offerTitle}</Text>
          <Text>{unitsLabel(shown.qty, shown.serials)}</Text>
          {shown.confirmedAt && <Text c="dimmed">Confirmed {formatDateTime(shown.confirmedAt)}</Text>}
          <Text size="sm" c="dimmed">
            Receipt ID
          </Text>
          <Text ff="monospace" style={{ wordBreak: 'break-all', userSelect: 'all' }}>
            {receiptId}
          </Text>
        </Stack>
      )}
    </Modal>
  );
}
