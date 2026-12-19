import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { DiscountType } from '@prisma/client';
import type { AuthUser } from '../auth/credentials.service.js';
import { ProformasService } from './proformas.service.js';

interface GenerateBody {
  tenantId?: string;
  planId?: string;
  engagementId?: string;
  additionalEngagementIds?: string[];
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

  @Patch(':id/number')
  updateNumber(@Param('id') id: string, @Body() body: { proformaNumber: string }, @CurrentUser() user: AuthUser) {
    return this.proformas.updateNumber(id, body?.proformaNumber, user.id);
  }

  @Patch(':id/edit')
  editProforma(
    @Param('id') id: string,
    @Body() body: { proformaNumber?: string; reason?: string; items?: { id: string; description?: string; quantity?: number; unitPrice?: number }[] },
    @CurrentUser() user: AuthUser,
  ) {
    return this.proformas.editProforma(id, body, user.id);
  }

  @Patch(':id/items/:itemId')
  updateItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: { description: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.proformas.updateItem(id, itemId, body?.description, user.id);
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
