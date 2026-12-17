import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { DiscountType } from '@prisma/client';
import type { AuthUser } from '../auth/credentials.service.js';
import { ProformasService } from './proformas.service.js';

interface GenerateBody {
  tenantId?: string;
  planId?: string;
  engagementId?: string;
  installmentNumber?: number;
  quantity?: number;
  billingPeriod: string;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
}

@Controller('proformas')
export class ProformasController {
  constructor(private readonly proformas: ProformasService) {}

  @Get()
  list() {
    return this.proformas.list();
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.proformas.getById(id);
  }

  @Post()
  generate(@Body() body: GenerateBody, @CurrentUser() user: AuthUser) {
    return this.proformas.generate(body, user.id);
  }

  @Post(':id/confirm')
  confirm(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.proformas.confirm(id, user.id);
  }

  @Post(':id/send-email')
  sendEmail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.proformas.sendEmail(id, user.id);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Body() body: { reason?: string }, @CurrentUser() user: AuthUser) {
    return this.proformas.cancel(id, body?.reason, user.id);
  }

  @Post(':id/convert')
  async convert(
    @Param('id') id: string,
    @Body() body: { taxReviewed?: boolean; taxReviewNote?: string },
    @CurrentUser() user: AuthUser,
  ) {
    const invoiceId = await this.proformas.convertToInvoice(id, body, user.id);
    return { invoiceId };
  }
}
