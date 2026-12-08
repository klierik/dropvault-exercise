import { useEffect, useState } from 'react';

/**
 * Server time in the browser: local time plus the offset measured from the last X-Server-Now header.
 * Countdowns, "is open" and expiry on screen use this, so a server whose clock was moved (the
 * controllable clock in the dev stack) or a browser with a wrong clock still shows server time.
 * This module is the only place in the app that reads the local clock.
 */
export interface ServerClock {
  /** Records the server time carried by a response received at local time `receivedAtLocalMs`. */
  sync(serverNowIso: string, receivedAtLocalMs: number): void;
  /** sync() for a response that arrived just now, timed by this clock's own local source. */
  syncNow(serverNowIso: string): void;
  /** Current server time, epoch ms. */
  now(): number;
  /** Called after every sync; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export function createServerClock(localNow: () => number): ServerClock {
  let offsetMs = 0;
  const listeners = new Set<() => void>();
  const sync = (serverNowIso: string, receivedAtLocalMs: number): void => {
    const server = Date.parse(serverNowIso);
    if (Number.isNaN(server)) return;
    offsetMs = server - receivedAtLocalMs;
    listeners.forEach((l) => l());
  };
  return {
    sync,
    syncNow: (serverNowIso) => sync(serverNowIso, localNow()),
    now: () => localNow() + offsetMs,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const serverClock: ServerClock = createServerClock(() => Date.now());

/** Server time, re-rendered every `intervalMs` and on every sync. */
export function useServerNow(intervalMs = 1000, clock: ServerClock = serverClock): number {
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    const tick = (): void => setNow(clock.now());
    tick();
    const id = setInterval(tick, intervalMs);
    const off = clock.subscribe(tick);
    return () => {
      clearInterval(id);
      off();
    };
  }, [clock, intervalMs]);
  return now;
}
