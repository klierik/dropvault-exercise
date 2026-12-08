import type { MintedSessions, SweepResult, UserRole } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { SESSION_COOKIE, signSession } from '../auth/token.js';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { runSeed, type SeedSummary } from '../seed/seed.js';
import { SweeperService } from '../sweeper/sweeper.service.js';

@Injectable()
export class TestApiService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sweeper: SweeperService,
  ) {}

  sweep(): Promise<SweepResult> {
    return this.sweeper.runOnce();
  }

  /** Signs sessions for seeded load players directly, so proof test 1 does not pay 500 password hashes. */
  async mintSessions(count: number): Promise<MintedSessions> {
    const { rows } = await this.db.execute<{ id: string; email: string; role: UserRole }>(sql`
      select id, email, role from users where email like 'load-%' order by email limit ${count}`);
    const now = this.clock.now();
    const sessions = await Promise.all(
      rows.map(async (u) => ({ email: u.email, cookie: `${SESSION_COOKIE}=${await signSession(u, now)}` })),
    );
    return { sessions };
  }

  seed(): Promise<SeedSummary> {
    return runSeed(this.db, this.clock.now());
  }
}
