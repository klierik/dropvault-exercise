import type { SweepResult } from '@dropvault/contracts';
import { type BeforeApplicationShutdown, Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DB, type Db, withTx } from '../db/db.module.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { RefundService } from '../payments/refund.service.js';
import { SweeperRepository } from './sweeper.repository.js';

/** Lapsed holds handled per transaction. */
export const SWEEP_BATCH_SIZE = 1000;

/**
 * Expiry bookkeeping (design spec §6.3) and the retry of refunds the provider refused. Correctness never waits for it:
 * every reserve and stock count already treats a lapsed hold as available.
 */
@Injectable()
export class SweeperService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(SweeperService.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  /** Tail of the exclusive queue: sweeps (timer or /__test/sweep) and reseeds run one at a time, in call order. */
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sweeps: SweeperRepository,
    private readonly inventory: InventoryRepository,
    private readonly refunds: RefundService,
  ) {}

  /**
   * Runs `fn` once no sweep (and no other exclusive job) is running. A test-API sweep therefore reports what it did
   * after any background run finished, and a reseed never truncates tables under a sweep.
   */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  /**
   * Per batch of `batchSize` lapsed holds, one transaction in the lock order checkout and webhooks use (reservation,
   * then order, then units): lock them, expire them and their unpaid orders, then free their units. Batches repeat
   * until one comes back short. Refunds run after the last commit, never inside a transaction.
   */
  runOnce(opts: { batchSize?: number } = {}): Promise<SweepResult> {
    const batchSize = opts.batchSize ?? SWEEP_BATCH_SIZE;
    return this.exclusive(async () => {
      const now = this.clock.now();
      let expiredReservations = 0;
      let releasedUnits = 0;
      for (;;) {
        const batch = await withTx(this.db, async (tx) => {
          const ids = await this.sweeps.lockLapsed(tx, now, batchSize);
          const expired = await this.sweeps.expire(tx, ids);
          return { locked: ids.length, expired, released: await this.inventory.releaseReservations(tx, ids) };
        });
        expiredReservations += batch.expired;
        releasedUnits += batch.released;
        if (batch.locked < batchSize) break;
      }
      const refunded = await this.refunds.flushPending();
      return { expiredReservations, releasedUnits, refunded };
    });
  }

  /** Runs every `intervalMs` (main.ts only; tests call runOnce). A tick while the last one still runs is skipped. */
  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.ticking) return;
      this.ticking = true;
      this.runOnce()
        .then((r) => {
          if (r.expiredReservations || r.refunded) this.logger.log(`sweep: ${JSON.stringify(r)}`);
        })
        .catch((e: unknown) => this.logger.error(`sweep failed: ${(e as Error).message}`))
        .finally(() => (this.ticking = false));
    }, intervalMs);
    this.timer.unref();
  }

  /** Shutdown stops the timer and waits for queued work, so the pool is not closed under it. */
  async beforeApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.tail;
  }
}
