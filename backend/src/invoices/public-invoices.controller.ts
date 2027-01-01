import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { ReceiptPdfService } from '../payments/receipt-pdf.service.js';
import { PaymentGatewaysService } from '../payment-gateways/payment-gateways.service.js';
import { publicUploadUrl } from '../common/urls.js';

const PAYABLE_STATUSES = new Set(['ISSUED', 'PARTIALLY_PAID', 'OVERDUE']);

/** Unauthenticated endpoint backing the "Pay Now" page linked from invoice/reminder emails. */
@Controller('public/invoices')
export class PublicInvoicesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly receiptPdf: ReceiptPdfService,
    private readonly gateways: PaymentGatewaysService,
  ) {}

  @Public()
  @Get(':id')
  async getPayNowDetails(@Param('id') id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        tenant: true,
        receiptItems: { include: { receipt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    // Drafts have never been sent to the customer.
    if (!invoice || invoice.status === 'DRAFT') throw new NotFoundException('Invoice not found.');

    const latestReceipt = invoice.receiptItems[0]?.receipt ?? null;
    const payable = PAYABLE_STATUSES.has(invoice.status) && Number(invoice.balanceDue) > 0;

    const raw = await this.settings.getRaw();
    const uploadedQrUrl = raw.qrCodeUrl?.trim() || undefined;
    const qrCodeUrl = uploadedQrUrl ? publicUploadUrl(uploadedQrUrl) : undefined;

    return {
      invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.tenant?.name ?? invoice.billToNameSnapshot,
      billingPeriod: invoice.billingPeriod,
      status: invoice.status,
      totalAmount: Number(invoice.totalAmount),
      balanceDue: Number(invoice.balanceDue),
      dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? null,
      companyName: raw.companyName,
      companyAddress: raw.companyAddress,
      // Bank and UPI details only while there is something to pay.
      payment: !payable ? {} : {
        upiVpa: raw.upiVpa?.trim() || undefined,
        bankName: raw.bankName?.trim() || undefined,
        bankBranch: raw.bankBranch?.trim() || undefined,
        accountName: raw.bankAccountName?.trim() || undefined,
        accountNumber: raw.bankAccountNumber?.trim() || undefined,
        ifsc: raw.bankIfsc?.trim() || undefined,
        qrCodeUrl,
      },
      receipt: latestReceipt
        ? { id: latestReceipt.id, receiptNumber: latestReceipt.receiptNumber }
        : null,
      payable,
      // When a gateway is on, the pay page sends the customer to it instead of showing bank details.
      gateway: await this.gateways.activeSummary(),
    };
  }

  @Public()
  @Get(':invoiceId/receipt-pdf')
  async downloadReceiptPdf(@Param('invoiceId') invoiceId: string, @Res() res: Response) {
    const item = await this.prisma.receiptItem.findFirst({
      where: { invoiceId },
      include: { receipt: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!item) throw new NotFoundException('No receipt found for this invoice.');

    const pdf = await this.receiptPdf.generate(item.receipt.id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${pdf.filename}"`,
      'Content-Length': pdf.buffer.length.toString(),
      'Cache-Control': 'private, no-store',
    });
    res.send(pdf.buffer);
  }
}
