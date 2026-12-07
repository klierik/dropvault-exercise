import { Controller, Headers, HttpCode, Post, type RawBodyRequest, Req } from '@nestjs/common';
import type { WebhookOutcome } from '@dropvault/contracts';
import type { Request } from 'express';
import { Public } from '../auth/roles.decorator.js';
import { WebhookService } from './webhook.service.js';

@Controller('webhooks')
export class WebhookController {
  constructor(private readonly webhooks: WebhookService) {}

  @Public() // server-to-server from the payment provider: trusted only through the HMAC signature
  @Post('payment')
  @HttpCode(200)
  receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-signature') signature: string | undefined,
  ): Promise<{ outcome: WebhookOutcome }> {
    return this.webhooks.handle(req.rawBody ?? Buffer.alloc(0), signature);
  }
}
