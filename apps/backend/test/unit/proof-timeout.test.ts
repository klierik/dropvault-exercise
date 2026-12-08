import { describe, expect, it } from 'vitest';
import { timeoutMessage, WEBHOOK_HINT } from '../proof/proof-client.js';

describe('proof timeoutMessage', () => {
  it('cuts a long last value and says how long it was', () => {
    const last = Array.from({ length: 50 }, (_, i) => ({ id: `order-${i}`, status: 'awaiting_payment' }));
    const msg = timeoutMessage(60_000, '50 orders settled', last, WEBHOOK_HINT);
    expect(msg).toContain(`timed out after 60000 ms waiting for 50 orders settled — ${WEBHOOK_HINT}`);
    expect(msg).toMatch(/… \(\d+ chars\)$/);
    expect(msg.length).toBeLessThan(700);
  });

  it('keeps a short value whole and omits a missing hint', () => {
    expect(timeoutMessage(1000, 'x', { a: 1 })).toBe('timed out after 1000 ms waiting for x; last value: {"a":1}');
  });
});
