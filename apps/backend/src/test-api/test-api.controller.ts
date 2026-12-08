import {
  AdvanceClockRequest,
  type MintedSessions,
  MintSessionsRequest,
  type SweepResult,
  type TestClockView,
} from '@dropvault/contracts';
import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator.js';
import { CLOCK, type Clock, ControllableClock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { ZodPipe } from '../common/zod.pipe.js';
import type { SeedSummary } from '../seed/seed.js';
import { TestApiService } from './test-api.service.js';

/**
 * Test harness for the proof tests against the running stack (design spec §8). Registered only when
 * CLOCK_MODE=controllable (app.module.ts); every route also answers 404 unless the clock really is controllable.
 */
@Roles('admin')
@Controller('__test')
export class TestApiController {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly api: TestApiService,
  ) {}

  private controllable(): ControllableClock {
    if (!(this.clock instanceof ControllableClock)) throw new DomainError('NOT_FOUND', 404, 'not found');
    return this.clock;
  }

  private view(c: ControllableClock): TestClockView {
    return { now: c.now().toISOString(), offsetMs: c.offsetMs() };
  }

  @Get('clock')
  getClock(): TestClockView {
    return this.view(this.controllable());
  }

  @Post('clock/advance')
  @HttpCode(200)
  advance(@Body(new ZodPipe(AdvanceClockRequest)) body: AdvanceClockRequest): TestClockView {
    const c = this.controllable();
    c.advance(body.ms);
    return this.view(c);
  }

  /** Local debugging only: the proof tests never move the clock back. */
  @Post('clock/reset')
  @HttpCode(200)
  reset(): TestClockView {
    const c = this.controllable();
    c.reset();
    return this.view(c);
  }

  @Post('sweep')
  @HttpCode(200)
  sweep(): Promise<SweepResult> {
    this.controllable();
    return this.api.sweep();
  }

  @Post('sessions')
  @HttpCode(200)
  sessions(@Body(new ZodPipe(MintSessionsRequest)) body: MintSessionsRequest): Promise<MintedSessions> {
    this.controllable();
    return this.api.mintSessions(body.count);
  }

  /** Wipes and reseeds with drop times relative to the controlled clock. Wipes users: log in again afterwards. */
  @Post('seed')
  @HttpCode(200)
  seed(): Promise<SeedSummary> {
    this.controllable();
    return this.api.seed();
  }
}
