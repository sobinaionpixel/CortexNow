import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { InvoicesService } from './invoices.service.js';
import { InvoicePdfService } from './invoice-pdf.service.js';

@Controller('invoices')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly invoicePdf: InvoicePdfService,
  ) {}

  @Get()
  list() {
    return this.invoices.list();
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.invoices.getById(id);
  }

  @Get(':id/pdf')
  async downloadPdf(@Param('id') id: string, @Query('inline') inline: string | undefined, @Res() response: Response) {
    const pdf = await this.invoicePdf.generate(id);
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${inline === '1' ? 'inline' : 'attachment'}; filename="${pdf.filename}"`,
      'Content-Length': pdf.buffer.length.toString(),
      'Cache-Control': 'private, no-store',
    });
    response.send(pdf.buffer);
  }

  @Post(':id/send-email')
  sendEmail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.invoices.sendEmail(id, user.id);
  }

  @Post(':id/send-reminder')
  sendReminder(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.invoices.sendReminder(id, user.id);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Body() body: { reason: string }, @CurrentUser() user: AuthUser) {
    return this.invoices.cancel(id, body?.reason, user.id);
  }
}
