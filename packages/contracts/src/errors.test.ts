import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from './errors.js';

describe('errors', () => {
  it('ERROR_CODES lists exactly the 17 API error codes', () => {
    expect(ERROR_CODES).toHaveLength(17);
    expect(ERROR_CODES).toEqual([
      'VALIDATION',
      'UNAUTHENTICATED',
      'FORBIDDEN',
      'NOT_FOUND',
      'NOT_OPEN',
      'ENDED',
      'PAUSED',
      'SOLD_OUT',
      'INSUFFICIENT_STOCK',
      'SERIAL_TAKEN',
      'LIMIT_REACHED',
      'GIFT_NOT_ALLOWED',
      'RESERVATION_EXPIRED',
      'RESERVATION_NOT_FOUND',
      'GIFT_ALREADY_CLAIMED',
      'GIFT_EXPIRED',
      'INTERNAL',
    ]);
  });
});
