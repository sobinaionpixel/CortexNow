import { Module } from '@nestjs/common';
import { BillingPlansController } from './billing-plans.controller.js';
import { BillingPlansService } from './billing-plans.service.js';

@Module({
  controllers: [BillingPlansController],
  providers: [BillingPlansService],
})
export class BillingPlansModule {}
