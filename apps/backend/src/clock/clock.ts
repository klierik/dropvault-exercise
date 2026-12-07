import { Global, Module } from '@nestjs/common';
import { env } from '../config/env.js';

/** Injection token for the clock. All time in inventory, payment, gift and state code comes from here. */
export const CLOCK = Symbol('CLOCK');

export interface Clock {
  now(): Date;
}

// The only file in the backend allowed to read the system time.

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/**
 * System time plus an in-memory offset (CLOCK_MODE=controllable, tests).
 * Moves only forward; reset() exists for local debugging.
 */
export class ControllableClock implements Clock {
  private offset = 0;

  now(): Date {
    return new Date(Date.now() + this.offset);
  }

  advance(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) {
      throw new RangeError(`advance(ms) needs a finite ms >= 0, got ${ms}`);
    }
    this.offset += ms;
  }

  offsetMs(): number {
    return this.offset;
  }

  reset(): void {
    this.offset = 0;
  }
}

@Global()
@Module({
  providers: [
    {
      provide: CLOCK,
      useFactory: (): Clock => (env.CLOCK_MODE === 'controllable' ? new ControllableClock() : new SystemClock()),
    },
  ],
  exports: [CLOCK],
})
export class ClockModule {}
