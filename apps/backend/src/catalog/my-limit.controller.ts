import type { MyLimitView } from '@dropvault/contracts';
import { Controller, Get, Param } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/token.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CatalogService } from './catalog.service.js';

/**
 * The caller's own numbers on an offer. Its own controller because CatalogController is @Public() at class level
 * and this route needs a session; kept out of GET /offers/:id so that response stays the same for every viewer.
 */
@Controller()
export class MyLimitController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('offers/:id/my-limit')
  myLimit(@Param('id', new ZodPipe(z.uuid())) id: string, @CurrentUser() user: AuthUser): Promise<MyLimitView> {
    return this.catalog.myLimit(id, user.id);
  }
}
