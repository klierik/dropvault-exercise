import { describe, expect, it } from 'vitest';
import { newGiftToken, newReceiptId, sha256Hex } from '../../src/common/ids.js';

describe('ids', () => {
  it('newReceiptId is 16 random bytes as base64url', () => {
    const a = newReceiptId();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(newReceiptId()).not.toBe(a);
  });

  it('newGiftToken is 32 random bytes as base64url', () => {
    expect(newGiftToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('sha256Hex', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
