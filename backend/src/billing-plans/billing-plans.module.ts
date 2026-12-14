import { Module } from '@nestjs/common';
import { BillingPlansController, BillingRatesController } from './billing-plans.controller.js';
import { BillingPlansService } from './billing-plans.service.js';
import { BillingRatesService } from './billing-rates.service.js';

@Module({
  controllers: [BillingPlansController, BillingRatesController],
  providers: [BillingPlansService, BillingRatesService],
})
export class BillingPlansModule {}
