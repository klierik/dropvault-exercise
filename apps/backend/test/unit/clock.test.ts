import { afterEach, describe, expect, it, vi } from 'vitest';
import { ControllableClock } from '../../src/clock/clock.js';

describe('ControllableClock', () => {
  afterEach(() => vi.restoreAllMocks());

  it('advance(420_000) moves now() by exactly 420 000 ms', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const clock = new ControllableClock();
    const before = clock.now().getTime();
    clock.advance(420_000);
    expect(clock.now().getTime() - before).toBe(420_000);
    expect(clock.offsetMs()).toBe(420_000);
  });

  it('reset() returns the offset to 0', () => {
    const clock = new ControllableClock();
    clock.advance(1_000);
    clock.reset();
    expect(clock.offsetMs()).toBe(0);
  });

  it('only moves forward', () => {
    const clock = new ControllableClock();
    expect(() => clock.advance(-1)).toThrow();
    expect(() => clock.advance(Number.NaN)).toThrow();
    expect(clock.offsetMs()).toBe(0);
  });
});
