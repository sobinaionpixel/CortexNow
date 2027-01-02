import { Controller, ForbiddenException, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { ReceiptPdfService } from '../payments/receipt-pdf.service.js';
import { PaymentGatewaysService } from '../payment-gateways/payment-gateways.service.js';
import { publicUploadUrl } from '../common/urls.js';
import type { AuthUser } from '../auth/credentials.service.js';

const PAYABLE_STATUSES = new Set(['ISSUED', 'PARTIALLY_PAID', 'OVERDUE']);

/**
 * Backs the "Pay Now" page linked from invoice/reminder emails. Despite the
 * "public" path (kept so old emailed links keep working), every route here
 * requires a signed-in account: access-rules.ts lets any signed-in account in,
 * and a CUSTOMER is then checked below against its own linked tenants so it
 * can never read or pay another tenant's invoice.
 */
@Controller('public/invoices')
export class PublicInvoicesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly receiptPdf: ReceiptPdfService,
    private readonly gateways: PaymentGatewaysService,
  ) {}

  /** Throws unless this account may see the given tenant's invoices. */
  private async assertTenantAccess(user: AuthUser, tenantId: string | null) {
    if (user.role !== 'CUSTOMER') return; // other signed-in roles already see every tenant's invoices in the admin app
    if (!tenantId) throw new ForbiddenException('Not your invoice.');
    const link = await this.prisma.customerTenantAccess.findUnique({
      where: { adminUserId_tenantId: { adminUserId: user.id, tenantId } },
    });
    if (!link) throw new ForbiddenException('Not your invoice.');
  }

  @Get(':id')
  async getPayNowDetails(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        tenant: true,
        receiptItems: { include: { receipt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    // Drafts have never been sent to the customer.
    if (!invoice || invoice.status === 'DRAFT') throw new NotFoundException('Invoice not found.');
    await this.assertTenantAccess(user, invoice.tenantId);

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

  @Get(':invoiceId/receipt-pdf')
  async downloadReceiptPdf(@Param('invoiceId') invoiceId: string, @CurrentUser() user: AuthUser, @Res() res: Response) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId }, select: { tenantId: true } });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    await this.assertTenantAccess(user, invoice.tenantId);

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
