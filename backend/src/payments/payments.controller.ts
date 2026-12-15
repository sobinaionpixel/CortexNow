import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { VerificationDecision } from '@prisma/client';
import type { AuthUser } from '../auth/credentials.service.js';
import { PaymentsService } from './payments.service.js';

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('payments')
  list(@Query('status') status?: string) {
    return this.payments.list(status);
  }

  @Get('payment-methods')
  listPaymentMethods() {
    return this.payments.listPaymentMethods();
  }

  @Get('payments/:id')
  getById(@Param('id') id: string) {
    return this.payments.getById(id);
  }

  @Post('payments')
  record(@Body() body: Parameters<PaymentsService['record']>[0], @CurrentUser() user: AuthUser) {
    return this.payments.record(body, user.id);
  }

  @Post('payments/:id/verify')
  verify(
    @Param('id') id: string,
    @Body() body: { decision: VerificationDecision; verifiedAmount?: number; bankCreditDate?: string; bankReference?: string; notes?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.verify(id, body.decision, body, user.id);
  }
}
