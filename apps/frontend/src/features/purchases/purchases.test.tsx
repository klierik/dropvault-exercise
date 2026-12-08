import type { PurchaseItem } from '@dropvault/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER, renderApp, stubApi } from '../../app/test-app';

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,AA') } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ok = (body: unknown) => ({ status: 200, body });

const item = (o: Partial<PurchaseItem> = {}): PurchaseItem => ({
  orderId: 'o1',
  offerId: 'off1',
  offerTitle: 'Gem pack',
  qty: 2,
  serials: null,
  status: 'confirmed',
  createdAt: '2026-12-08T12:00:00.000Z',
  confirmedAt: '2026-12-08T12:01:00.000Z',
  gift: null,
  ...o,
});

const showPurchases = (items: PurchaseItem[]) => {
  stubApi({ 'GET /me': ok(PLAYER), 'GET /me/purchases': ok(items) });
  return renderApp('/purchases');
};

describe('My purchases', () => {
  it('receipt modal encodes the receipt id', async () => {
    showPurchases([item({ receiptId: 'rcpt_abc' })]);
    await userEvent.click(await screen.findByRole('button', { name: 'Receipt for Gem pack' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('rcpt_abc')).toBeInTheDocument();
    await within(dialog).findByAltText('Receipt QR code');
    expect(vi.mocked(QRCode.toDataURL).mock.calls[0]?.[0]).toBe('rcpt_abc');
  });

  it('a gift the player sent shows the recipient and no receipt', async () => {
    showPurchases([item({ gift: { direction: 'sent', recipientEmail: 'player2@dropvault.test' } })]);
    expect(await screen.findByText('Gift to player2@dropvault.test')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /receipt/i })).toBeNull();
    expect(QRCode.toDataURL).not.toHaveBeenCalled();
  });

  it('a received gift shows the sender and its receipt', async () => {
    showPurchases([
      item({ receiptId: 'rcpt_g', gift: { direction: 'received', fromDisplayName: 'Player 2', claimedAt: null } }),
    ]);
    expect(await screen.findByText('Gift from Player 2')).toBeInTheDocument();
    expect(screen.getByText('not claimed yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Receipt for Gem pack' })).toBeInTheDocument();
  });

  it('a refunded purchase has no receipt', async () => {
    showPurchases([item({ status: 'refunded' })]);
    expect(await screen.findByText('Refunded')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /receipt/i })).toBeNull();
  });

  it('shows serials for a numbered purchase', async () => {
    showPurchases([item({ qty: 2, serials: [3, 7], receiptId: 'r' })]);
    expect(await screen.findByText('#3, #7')).toBeInTheDocument();
  });

  it('no purchases shows an empty state', async () => {
    showPurchases([]);
    expect(await screen.findByText('No purchases yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /browse drops/i })).toHaveAttribute('href', '/');
  });
});
