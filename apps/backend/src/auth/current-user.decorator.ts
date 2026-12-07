import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from './token.js';

export type AuthedRequest = Request & { user?: AuthUser };

/** The session user set by JwtGuard. Player data is always filtered by this id, never by a URL id. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
  if (!user) throw new Error('CurrentUser used on a @Public() route');
  return user;
});

/** The session user on a @Public() route, or null for an anonymous (or invalid-cookie) visitor. */
export const OptionalUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser | null => ctx.switchToHttp().getRequest<AuthedRequest>().user ?? null,
);
