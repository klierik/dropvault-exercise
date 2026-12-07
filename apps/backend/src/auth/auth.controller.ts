import { LoginRequest, type SessionUser } from '@dropvault/contracts';
import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { type SetCookie, stringifySetCookie } from 'cookie';
import type { Response } from 'express';
import { env } from '../config/env.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { Public } from './roles.decorator.js';
import { SESSION_COOKIE, SESSION_TTL_SECONDS, type AuthUser } from './token.js';

const cookieOptions: Omit<SetCookie, 'name' | 'value'> = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  secure: env.PUBLIC_API_URL.startsWith('https:'),
};

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() // the way in: no session exists yet
  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginRequest)) body: LoginRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { user, token } = await this.auth.login(body);
    res.setHeader('Set-Cookie', stringifySetCookie({ ...cookieOptions, name: SESSION_COOKIE, value: token, maxAge: SESSION_TTL_SECONDS }));
    return user;
  }

  @Public() // clearing the cookie must work even when the session already expired
  @Post('auth/logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    res.setHeader('Set-Cookie', stringifySetCookie({ ...cookieOptions, name: SESSION_COOKIE, value: '', maxAge: 0 }));
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<SessionUser> {
    return this.auth.me(user.id);
  }
}
