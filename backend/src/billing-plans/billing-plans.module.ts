import { Module } from '@nestjs/common';
import { BillingPlansController, BillingRatesController } from './billing-plans.controller.js';
import { BillingPlansService } from './billing-plans.service.js';
import { BillingRatesService } from './billing-rates.service.js';
import { BillingOptionsController } from './billing-options.controller.js';
import { BillingOptionsService } from './billing-options.service.js';

@Module({
  controllers: [BillingPlansController, BillingRatesController, BillingOptionsController],
  providers: [BillingPlansService, BillingRatesService, BillingOptionsService],
})
export class BillingPlansModule {}
