import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { CLOCK, type Clock } from '../clock/clock.js';

/** Stamps every response with the server clock so clients derive countdowns from it, not from the browser. */
@Injectable()
export class ServerNowMiddleware implements NestMiddleware {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  use(_req: Request, res: Response, next: NextFunction): void {
    res.setHeader('X-Server-Now', this.clock.now().toISOString());
    next();
  }
}
