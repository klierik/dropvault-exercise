/**
 * Counts requests in flight per key and refuses more than `max`. In-process: it bounds one backend instance
 * (compose runs one); several instances would need a shared counter (DECISIONS.md, scale).
 */
export class InflightLimiter {
  private readonly inflight = new Map<string, number>();

  constructor(private readonly max: number) {}

  /** True and takes a slot, or false when `key` already has `max` requests in flight. */
  tryAcquire(key: string): boolean {
    const n = this.inflight.get(key) ?? 0;
    if (n >= this.max) return false;
    this.inflight.set(key, n + 1);
    return true;
  }

  release(key: string): void {
    const n = (this.inflight.get(key) ?? 0) - 1;
    if (n > 0) this.inflight.set(key, n);
    else this.inflight.delete(key);
  }

  /** Keys with at least one request in flight. */
  get size(): number {
    return this.inflight.size;
  }
}
