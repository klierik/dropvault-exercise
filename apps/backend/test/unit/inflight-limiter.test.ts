import { describe, expect, it } from 'vitest';
import { InflightLimiter } from '../../src/common/inflight-limiter.js';

describe('InflightLimiter', () => {
  it('admits up to max per key, then refuses', () => {
    const l = new InflightLimiter(3);
    expect([l.tryAcquire('a'), l.tryAcquire('a'), l.tryAcquire('a')]).toEqual([true, true, true]);
    expect(l.tryAcquire('a')).toBe(false);
  });

  it('keys are independent', () => {
    const l = new InflightLimiter(1);
    expect(l.tryAcquire('a')).toBe(true);
    expect(l.tryAcquire('b')).toBe(true);
  });

  it('release frees a slot and forgets idle keys', () => {
    const l = new InflightLimiter(1);
    l.tryAcquire('a');
    l.release('a');
    expect(l.size).toBe(0);
    expect(l.tryAcquire('a')).toBe(true);
  });
});
