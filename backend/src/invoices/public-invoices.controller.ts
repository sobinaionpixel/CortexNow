import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';

/** Unauthenticated endpoint backing the "Pay Now" page linked from invoice/reminder emails. */
@Controller('public/invoices')
export class PublicInvoicesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  @Public()
  @Get(':id')
  async getPayNowDetails(@Param('id') id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: { tenant: true },
    });
    if (!invoice) throw new NotFoundException('Invoice not found.');

    const raw = await this.settings.getRaw();
    const uploadedQrUrl = raw.qrCodeUrl?.trim() || undefined;
    const base = process.env.BACKEND_PUBLIC_URL?.trim() || 'http://localhost:3000';
    const qrCodeUrl = uploadedQrUrl
      ? uploadedQrUrl.startsWith('http')
        ? uploadedQrUrl
        : `${base}${uploadedQrUrl}`
      : undefined;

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
      payment: {
        upiVpa: raw.upiVpa?.trim() || undefined,
        bankName: raw.bankName?.trim() || undefined,
        bankBranch: raw.bankBranch?.trim() || undefined,
        accountName: raw.bankAccountName?.trim() || undefined,
        accountNumber: raw.bankAccountNumber?.trim() || undefined,
        ifsc: raw.bankIfsc?.trim() || undefined,
        qrCodeUrl,
      },
    };
  }
}
