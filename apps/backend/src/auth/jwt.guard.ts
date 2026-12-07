import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { parseCookie } from 'cookie';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import type { AuthedRequest } from './current-user.decorator.js';
import { IS_PUBLIC } from './roles.decorator.js';
import { SESSION_COOKIE, verifySession } from './token.js';

/**
 * Global: every route needs a valid session cookie unless marked @Public().
 * Trusts the token's claims (no DB read): a demoted or deleted user keeps the old role
 * until exp (SESSION_TTL_SECONDS). Trade-off recorded in DECISIONS.md security.
 */
@Injectable()
export class JwtGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = parseCookie(req.headers.cookie ?? '')[SESSION_COOKIE];
    const user = token ? await verifySession(token, this.clock.now()) : null;
    if (!user) throw new DomainError('UNAUTHENTICATED', 401, 'login required');
    req.user = user;
    return true;
  }
}
