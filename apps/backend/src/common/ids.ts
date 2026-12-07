import { createHash, randomBytes } from 'node:crypto';

/** Receipt id / QR payload: 128 random bits, base64url. */
export function newReceiptId(): string {
  return randomBytes(16).toString('base64url');
}

/** Gift claim token: 256 random bits, base64url. Store only sha256Hex(token). */
export function newGiftToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}
