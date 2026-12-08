import { type MyReservation, type ReservationView, ReserveRequest, type ReserveResponse } from '@dropvault/contracts';
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/token.js';
import { DomainError } from '../common/domain-error.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ReservationsService } from './reservations.service.js';

const Uuid = z.uuid();

// Any logged-in user may reserve, admins included (no @Roles).
@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Post()
  reserve(@CurrentUser() user: AuthUser, @Body(new ZodPipe(ReserveRequest)) body: ReserveRequest): Promise<ReserveResponse> {
    return this.reservations.reserve(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<ReservationView> {
    // A malformed id is "not found" too, so ids cannot be probed by their shape.
    if (!Uuid.safeParse(id).success) throw new DomainError('RESERVATION_NOT_FOUND', 404, 'reservation not found');
    return this.reservations.get(user, id);
  }
}

/** The caller's ongoing reservations (as buyer); any logged-in role. */
@Controller('me')
export class MeReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get('reservations')
  mine(@CurrentUser() user: AuthUser): Promise<MyReservation[]> {
    return this.reservations.mine(user);
  }
}
