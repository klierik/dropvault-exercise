import { Controller, Get, Inject } from '@nestjs/common';
import { CLOCK, type Clock } from './clock/clock.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  @Get()
  health(): { ok: true; serverNow: string } {
    return { ok: true, serverNow: this.clock.now().toISOString() };
  }
}
