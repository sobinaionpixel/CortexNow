import { Body, Controller, Get, Param, Patch, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { ReceiptsService } from './receipts.service.js';
import { ReceiptPdfService } from './receipt-pdf.service.js';

@Controller('receipts')
export class ReceiptsController {
  constructor(
    private readonly receipts: ReceiptsService,
    private readonly receiptPdf: ReceiptPdfService,
  ) {}

  @Get()
  list() {
    return this.receipts.list();
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.receipts.getById(id);
  }

  @Post(':id/send-email')
  sendEmail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.receipts.sendEmail(id, user.id);
  }

  @Patch(':id/number')
  updateNumber(@Param('id') id: string, @Body() body: { receiptNumber: string }, @CurrentUser() _user: AuthUser) {
    return this.receipts.updateNumber(id, body?.receiptNumber);
  }

  @Patch(':id/payment-details')
  updatePaymentDetails(
    @Param('id') id: string,
    @Body() body: { transactionRef?: string; paymentDate?: string; amountReceived?: number },
    @CurrentUser() user: AuthUser,
  ) {
    return this.receipts.updatePaymentDetails(id, body, user.id);
  }

  @Get(':id/pdf')
  async downloadPdf(@Param('id') id: string, @Res() response: Response) {
    const pdf = await this.receiptPdf.generate(id);
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdf.filename}"`,
      'Content-Length': pdf.buffer.length.toString(),
      'Cache-Control': 'private, no-store',
    });
    response.send(pdf.buffer);
  }
}
