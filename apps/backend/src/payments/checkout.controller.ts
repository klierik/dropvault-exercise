import type { CheckoutResponse } from '@dropvault/contracts';
import { Controller, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/token.js';
import { DomainError } from '../common/domain-error.js';
import { CheckoutService } from './checkout.service.js';

const Uuid = z.uuid();

@Controller('reservations')
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post(':id/checkout')
  checkout(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<CheckoutResponse> {
    // A malformed id is "not found" too, so ids cannot be probed by their shape.
    if (!Uuid.safeParse(id).success) throw new DomainError('RESERVATION_NOT_FOUND', 404, 'reservation not found');
    return this.checkoutService.checkout(user, id);
  }
}
