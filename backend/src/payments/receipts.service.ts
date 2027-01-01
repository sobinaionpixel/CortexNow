import { BadRequestException, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from '../emails/mail.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { ReceiptPdfService } from './receipt-pdf.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { companyVars, greetingName } from '../emails/template-vars.js';
import { calendarDate, optionalText, positiveMoney } from '../common/validation.js';

@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly auditLog: AuditLogService,
    private readonly receiptPdf: ReceiptPdfService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
    private readonly settings: SettingsService,
  ) {}

  async list() {
    const receipts = await this.prisma.receipt.findMany({
      include: { tenant: true, items: { include: { invoice: true } } },
      orderBy: { issuedAt: 'desc' },
    });

    const sentReceiptIds = new Set(
      (await this.prisma.emailLog.findMany({
        where: { receiptId: { in: receipts.map((r) => r.id) }, type: 'RECEIPT', status: { not: 'FAILED' } },
        select: { receiptId: true },
      })).map((e) => e.receiptId as string),
    );

    return receipts.map((r) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      originalReceiptNumber: r.originalReceiptNumber ?? null,
      schoolName: r.tenant?.name ?? '—',
      amountReceived: r.amountReceived,
      receiptDate: r.receiptDate,
      invoiceNumbers: r.items.map((i) => i.invoice.invoiceNumber).join(', '),
      issuedAt: r.issuedAt,
      emailSent: sentReceiptIds.has(r.id),
    }));
  }

  async getById(id: string) {
    const r = await this.prisma.receipt.findUnique({
      where: { id },
      include: { tenant: true, payment: true, issuedBy: true, items: { include: { invoice: true } } },
    });
    if (!r) throw new NotFoundException('Receipt not found.');

    return {
      id: r.id,
      receiptNumber: r.receiptNumber,
      originalReceiptNumber: r.originalReceiptNumber ?? null,
      schoolName: r.tenant?.name ?? '—',
      amountReceived: r.amountReceived,
      receiptDate: r.receiptDate,
      issuedBy: r.issuedBy.name,
      transactionRef: r.payment.transactionRef,
      paymentDate: r.payment.paymentDate,
      items: r.items.map((i) => ({
        invoiceNumber: i.invoice.invoiceNumber,
        amount: i.amount,
        balanceAfter: i.balanceAfter,
        // invoice.balanceDue + item.amount = balance before this receipt was applied
        invoiceBalanceBefore: Number(i.invoice.balanceDue) + Number(i.amount),
      })),
    };
  }

  async updateNumber(id: string, receiptNumber: string) {
    const num = receiptNumber?.trim();
    if (!num) throw new BadRequestException('Receipt number is required.');

    const receipt = await this.prisma.receipt.findUnique({ where: { id } });
    if (!receipt) throw new NotFoundException('Receipt not found.');

    if (num !== receipt.receiptNumber) {
      const taken = await this.prisma.receipt.findFirst({ where: { receiptNumber: num, id: { not: id } } });
      if (taken) throw new BadRequestException(`Receipt number "${num}" is already in use.`);
    }

    await this.prisma.receipt.update({
      where: { id },
      data: {
        receiptNumber: num,
        originalReceiptNumber: receipt.originalReceiptNumber ?? receipt.receiptNumber,
      },
    });

    return this.getById(id);
  }

  async updatePaymentDetails(
    id: string,
    input: { transactionRef?: string; paymentDate?: string; amountReceived?: number },
    adminId: string,
  ) {
    const receipt = await this.prisma.receipt.findUnique({
      where: { id },
      include: { payment: true, items: { include: { invoice: true } } },
    });
    if (!receipt) throw new NotFoundException('Receipt not found.');

    const before = {
      transactionRef: receipt.payment.transactionRef,
      paymentDate: receipt.payment.paymentDate,
      amountReceived: Number(receipt.amountReceived),
    };

    const transactionRef = input.transactionRef !== undefined
      ? optionalText(input.transactionRef, 'Transaction reference', 100) ?? before.transactionRef
      : before.transactionRef;
    if (!transactionRef) throw new BadRequestException('Transaction reference is required.');

    const paymentDate = input.paymentDate !== undefined
      ? calendarDate(input.paymentDate, 'Payment date')
      : receipt.payment.paymentDate;

    const amountReceived = input.amountReceived !== undefined
      ? positiveMoney(input.amountReceived, 'Amount received')
      : before.amountReceived;

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: receipt.paymentId },
        data: { transactionRef, paymentDate, amountSubmitted: amountReceived },
      });

      await tx.receipt.update({
        where: { id },
        data: { amountReceived },
      });

      // Recalculate allocation for each invoice line
      for (const item of receipt.items) {
        const oldAmount = Number(item.amount);
        const oldBalanceAfter = Number(item.balanceAfter);
        // Balance that was available before this receipt was applied
        const invoiceBalanceBefore = oldAmount + oldBalanceAfter;

        const newAmount = Math.min(amountReceived, invoiceBalanceBefore);
        const newBalanceAfter = invoiceBalanceBefore - newAmount;

        await tx.receiptItem.update({
          where: { id: item.id },
          data: { amount: newAmount, balanceAfter: newBalanceAfter },
        });

        // Adjust invoice paid/balance/status
        const invoice = item.invoice;
        const newAmountPaid = Number(invoice.amountPaid) - oldAmount + newAmount;
        const newBalanceDue = Number(invoice.totalAmount) - newAmountPaid;
        const newStatus =
          newBalanceDue <= 0 ? 'PAID'
          : newAmountPaid > 0 ? 'PARTIALLY_PAID'
          : 'ISSUED';

        await tx.invoice.update({
          where: { id: invoice.id },
          data: { amountPaid: newAmountPaid, balanceDue: newBalanceDue, status: newStatus },
        });
      }
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'RECEIPT_UPDATED',
      entityType: 'Receipt',
      entityId: id,
      tenantId: receipt.tenantId,
      before,
      after: { transactionRef, paymentDate, amountReceived },
    });

    return this.getById(id);
  }

  async sendEmail(id: string, adminId: string) {
    const receipt = await this.prisma.receipt.findUnique({
      where: { id },
      include: { tenant: { include: { contacts: true } }, items: { include: { invoice: true } } },
    });
    if (!receipt || !receipt.tenant) throw new NotFoundException('Receipt not found.');

    const contact =
      receipt.tenant.contacts.find((c) => c.receivesInvoices) ?? receipt.tenant.contacts[0] ?? null;
    if (!contact?.email) {
      throw new BadRequestException('This customer has no contact email on file.');
    }

    const invoiceNumbers = receipt.items.map((i) => i.invoice.invoiceNumber).join(', ');
    const pdf = await this.receiptPdf.generate(id).catch((error: unknown) => {
      // The email still goes, without the PDF; say so in the logs.
      this.logger.warn(`PDF for ${id} could not be generated: ${error instanceof Error ? error.message : error}`);
      return null;
    });
    const templated = await this.templateDefinitions.render('PAYMENT_RECEIPT', {
      contactName: greetingName(contact, receipt.tenant.name),
      customerName: receipt.tenant.name,
      receiptNumber: receipt.receiptNumber,
      invoiceNumber: invoiceNumbers,
      amountReceived: String(receipt.amountReceived),
      ...companyVars(await this.settings.get()),
    });

    const emailLog = await this.mail.send({
      type: 'RECEIPT',
      toEmail: contact.email,
      subject: templated?.subject ?? `Receipt ${receipt.receiptNumber} — ${receipt.tenant.name}`,
      body: templated?.body ?? `Receipt ${receipt.receiptNumber} for payment against ${invoiceNumbers} has been issued to ${receipt.tenant.name}. Amount received: ₹${receipt.amountReceived}.`,
      details: [
        { label: 'Receipt number', value: receipt.receiptNumber },
        { label: 'Invoice(s)', value: invoiceNumbers },
        { label: 'Customer', value: receipt.tenant.name },
        { label: 'Amount received', value: `₹${receipt.amountReceived}` },
      ],
      tenantId: receipt.tenantId,
      receiptId: receipt.id,
      dedupeKey: `RECEIPT-RESEND-${receipt.id}-${Date.now()}`,
      attachments: pdf ? [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }] : undefined,
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'EMAIL_SENT',
      entityType: 'Receipt',
      entityId: receipt.id,
      tenantId: receipt.tenantId,
      after: { toEmail: contact.email, status: emailLog.status },
    });

    if (emailLog.status === 'FAILED') {
      throw new BadRequestException(emailLog.errorMessage ?? 'Could not send the email.');
    }

    return { status: emailLog.status, toEmail: contact.email };
  }
}
