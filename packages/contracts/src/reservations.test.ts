import { describe, expect, it } from 'vitest';
import { ReserveRequest } from './reservations.js';

const offerId = '0b6c3a4e-8a51-4c1f-9a35-2f8e2f0c1d11';
const ok = (v: unknown) => ReserveRequest.safeParse(v).success;

describe('ReserveRequest', () => {
  it('accepts a qty', () => {
    expect(ok({ offerId, qty: 1 })).toBe(true);
    expect(ok({ offerId, qty: 50 })).toBe(true);
  });
  it('accepts serials', () => {
    expect(ok({ offerId, serials: [1, 2] })).toBe(true);
  });
  it('accepts a gift email', () => {
    expect(ok({ offerId, qty: 1, giftEmail: 'a@b.test' })).toBe(true);
  });
  it('rejects qty outside 1..50', () => {
    expect(ok({ offerId, qty: 0 })).toBe(false);
    expect(ok({ offerId, qty: 51 })).toBe(false);
    expect(ok({ offerId, qty: 1.5 })).toBe(false);
  });
  it('rejects serial 0, duplicates and an empty list', () => {
    expect(ok({ offerId, serials: [0] })).toBe(false);
    expect(ok({ offerId, serials: [3, 3] })).toBe(false);
    expect(ok({ offerId, serials: [] })).toBe(false);
    expect(ok({ offerId, serials: Array.from({ length: 51 }, (_, i) => i + 1) })).toBe(false);
  });
  it('requires exactly one of qty and serials', () => {
    expect(ok({ offerId, qty: 1, serials: [1] })).toBe(false);
    expect(ok({ offerId })).toBe(false);
  });
  it('rejects a malformed offerId, gift email or an unknown key', () => {
    expect(ok({ offerId: 'abc', qty: 1 })).toBe(false);
    expect(ok({ offerId, qty: 1, giftEmail: 'nope' })).toBe(false);
    expect(ok({ offerId, qty: 1, price: 0 })).toBe(false);
  });
});
