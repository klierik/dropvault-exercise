import type { PurchaseItem } from '@dropvault/contracts';
import { Center, formatDateTime, Modal, QrCode, Stack, Text } from '../../ui';
import { unitsLabel } from './usePurchases';

/** The receipt QR encodes the server's unguessable receipt id and nothing else. */
export function ReceiptModal({ item, onClose }: { item: PurchaseItem | null; onClose: () => void }) {
  const receiptId = item?.receiptId;
  return (
    <Modal opened={Boolean(receiptId)} onClose={onClose} title="Receipt">
      {item && receiptId && (
        <Stack gap="sm">
          <Center>
            <QrCode value={receiptId} />
          </Center>
          <Text fw={600}>{item.offerTitle}</Text>
          <Text>{unitsLabel(item.qty, item.serials)}</Text>
          {item.confirmedAt && <Text c="dimmed">Confirmed {formatDateTime(item.confirmedAt)}</Text>}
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
