import type { SweepResult } from '@dropvault/contracts';
import { type BeforeApplicationShutdown, Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DB, type Db, withTx } from '../db/db.module.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { RefundService } from '../payments/refund.service.js';
import { SweeperRepository } from './sweeper.repository.js';

/**
 * Expiry bookkeeping (design spec §6.3) and the retry of refunds the provider refused. Correctness never waits for it:
 * every reserve and stock count already treats a lapsed hold as available.
 */
@Injectable()
export class SweeperService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(SweeperService.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sweeps: SweeperRepository,
    private readonly inventory: InventoryRepository,
    private readonly refunds: RefundService,
  ) {}

  /**
   * One transaction, in the lock order checkout and webhooks use (reservation, then order, then units): lock the
   * lapsed holds, free their units, expire them and their unpaid orders. Refunds run after commit, never inside it.
   */
  async runOnce(): Promise<SweepResult> {
    const now = this.clock.now();
    const { expiredReservations, releasedUnits } = await withTx(this.db, async (tx) => {
      const ids = await this.sweeps.lockLapsed(tx, now);
      const released = await this.inventory.releaseReservations(tx, ids);
      return { expiredReservations: await this.sweeps.expire(tx, ids), releasedUnits: released };
    });
    const refunded = await this.refunds.flushPending();
    return { expiredReservations, releasedUnits, refunded };
  }

  /** Runs every `intervalMs` (main.ts only; tests call runOnce). A run still going makes the next tick skip. */
  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.runOnce()
        .then((r) => {
          if (r.expiredReservations || r.refunded) this.logger.log(`sweep: ${JSON.stringify(r)}`);
        })
        .catch((e: unknown) => this.logger.error(`sweep failed: ${(e as Error).message}`))
        .finally(() => (this.running = null));
    }, intervalMs);
    this.timer.unref();
  }

  /** Shutdown stops the timer and waits for a running sweep, so the pool is not closed under it. */
  async beforeApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }
}
