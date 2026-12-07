import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { env } from '../config/env.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { HttpPaymentProvider, PAYMENT_PROVIDER } from './payment-provider.client.js';
import { PaymentsRepository } from './payments.repository.js';
import { RefundService } from './refund.service.js';
import { WebhookController } from './webhook.controller.js';
import { WebhookRepository } from './webhook.repository.js';
import { WebhookService } from './webhook.service.js';

@Module({
  imports: [InventoryModule],
  controllers: [CheckoutController, WebhookController],
  providers: [
    CheckoutService,
    PaymentsRepository,
    WebhookService,
    WebhookRepository,
    RefundService,
    { provide: PAYMENT_PROVIDER, useFactory: () => new HttpPaymentProvider(env.PAYMENT_MOCK_URL, env.PAYMENT_MOCK_API_KEY) },
  ],
  exports: [RefundService],
})
export class PaymentsModule {}
