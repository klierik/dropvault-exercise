import { Module } from '@nestjs/common';
import { env } from '../config/env.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { HttpPaymentProvider, PAYMENT_PROVIDER } from './payment-provider.client.js';
import { PaymentsRepository } from './payments.repository.js';

@Module({
  controllers: [CheckoutController],
  providers: [
    CheckoutService,
    PaymentsRepository,
    { provide: PAYMENT_PROVIDER, useFactory: () => new HttpPaymentProvider(env.PAYMENT_MOCK_URL, env.PAYMENT_MOCK_API_KEY) },
  ],
})
export class PaymentsModule {}
