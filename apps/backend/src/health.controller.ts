import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from './auth/roles.decorator.js';
import { CLOCK, type Clock } from './clock/clock.js';

@Public() // liveness probe for compose/load balancer, no session
@Controller('health')
export class HealthController {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  @Get()
  health(): { ok: true; serverNow: string } {
    return { ok: true, serverNow: this.clock.now().toISOString() };
  }
}
