import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  DROP_STATES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  STOCK_TYPES,
  UNIT_CELL_STATES,
  USER_ROLES,
  WEBHOOK_OUTCOMES,
  WEBHOOK_TYPES,
} from './enums.js';

describe('enums', () => {
  it('USER_ROLES', () => {
    expect(USER_ROLES).toEqual(['player', 'admin']);
  });
  it('CATEGORIES', () => {
    expect(CATEGORIES).toEqual(['currency_pack', 'skin', 'bundle', 'battle_pass']);
  });
  it('STOCK_TYPES', () => {
    expect(STOCK_TYPES).toEqual(['pooled', 'numbered']);
  });
  it('DROP_STATES', () => {
    expect(DROP_STATES).toEqual(['upcoming', 'live', 'sold_out', 'ended']);
  });
  it('UNIT_CELL_STATES', () => {
    expect(UNIT_CELL_STATES).toEqual(['free', 'reserved_by_others', 'reserved_by_me', 'sold']);
  });
  it('ORDER_STATUSES', () => {
    expect(ORDER_STATUSES).toEqual(['awaiting_payment', 'confirmed', 'failed', 'expired', 'refunded']);
  });
  it('PAYMENT_STATUSES', () => {
    expect(PAYMENT_STATUSES).toEqual(['pending', 'succeeded', 'failed', 'refund_pending', 'refunded']);
  });
  it('WEBHOOK_TYPES', () => {
    expect(WEBHOOK_TYPES).toEqual(['payment.succeeded', 'payment.failed']);
  });
  it('WEBHOOK_OUTCOMES', () => {
    expect(WEBHOOK_OUTCOMES).toEqual([
      'applied',
      'duplicate',
      'ignored_terminal',
      'late_fulfilled',
      'late_refunded',
      'duplicate_payment_refunded',
      'rejected',
    ]);
  });
});
