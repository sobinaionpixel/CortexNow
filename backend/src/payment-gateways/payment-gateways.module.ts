import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PaymentsModule } from '../payments/payments.module.js';
import { PaymentGatewaysController } from './payment-gateways.controller.js';
import { PublicCheckoutController } from './public-checkout.controller.js';
import { PaymentGatewaysService } from './payment-gateways.service.js';
import { GatewayCheckoutService } from './gateway-checkout.service.js';

@Module({
  imports: [
    PaymentsModule,
    // Public checkout routes: 30 requests per minute per IP address.
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 30 }],
      errorMessage: 'Too many requests. Wait a minute and try again.',
    }),
  ],
  controllers: [PaymentGatewaysController, PublicCheckoutController],
  providers: [PaymentGatewaysService, GatewayCheckoutService],
  exports: [PaymentGatewaysService],
})
export class PaymentGatewaysModule {}
