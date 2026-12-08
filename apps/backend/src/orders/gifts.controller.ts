import type { GiftView } from '@dropvault/contracts';
import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/token.js';
import { giftNotFound, GiftsService } from './gifts.service.js';

/** newGiftToken(): 32 random bytes, base64url. Anything else cannot be a token. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

// Login required (global JwtGuard): a claim is bound to the recipient's account, not to whoever holds the link.
@Controller('gifts')
export class GiftsController {
  constructor(private readonly gifts: GiftsService) {}

  @Get(':token')
  get(@CurrentUser() user: AuthUser, @Param('token') token: string): Promise<GiftView> {
    if (!TOKEN.test(token)) throw giftNotFound();
    return this.gifts.get(user, token);
  }

  @Post(':token/claim')
  @HttpCode(200)
  claim(@CurrentUser() user: AuthUser, @Param('token') token: string): Promise<GiftView> {
    if (!TOKEN.test(token)) throw giftNotFound();
    return this.gifts.claim(user, token);
  }
}
