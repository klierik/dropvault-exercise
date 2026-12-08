import { describe, expect, it } from 'vitest';
import { createServerClock } from './server-clock';

const SERVER = '2026-01-01T00:07:00Z';

describe('serverClock', () => {
  it('runs on server time: one local second after sync is server time + 1 s', () => {
    let local = 1_000;
    const clock = createServerClock(() => local);
    clock.sync(SERVER, 1_000);
    local = 2_000;
    expect(clock.now()).toBe(Date.parse('2026-01-01T00:07:01Z'));
  });

  it('ignores the local clock value: a browser 1 h ahead still gets server time', () => {
    let local = Date.parse('2026-01-01T01:07:00Z');
    const clock = createServerClock(() => local);
    clock.sync(SERVER, local);
    local += 1_000;
    expect(clock.now()).toBe(Date.parse('2026-01-01T00:07:01Z'));
  });

  it('falls back to local time before any sync', () => {
    const clock = createServerClock(() => 42);
    expect(clock.now()).toBe(42);
  });

  it('notifies subscribers on sync, until they unsubscribe', () => {
    const clock = createServerClock(() => 0);
    let calls = 0;
    const off = clock.subscribe(() => calls++);
    clock.sync(SERVER, 0);
    off();
    clock.sync(SERVER, 0);
    expect(calls).toBe(1);
  });

  it('syncNow takes the receipt time from its own local source', () => {
    let local = 10_000;
    const clock = createServerClock(() => local);
    clock.syncNow(SERVER);
    local += 1_000;
    expect(clock.now()).toBe(Date.parse('2026-01-01T00:07:01Z'));
  });

  it('ignores an unparseable header', () => {
    const clock = createServerClock(() => 5);
    clock.sync('not a date', 5);
    expect(clock.now()).toBe(5);
  });
});
