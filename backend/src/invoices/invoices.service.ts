import { BadRequestException, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { MailService } from '../emails/mail.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { companyVars, greetingName, payNowUrl } from '../emails/template-vars.js';
import { InvoicePdfService } from './invoice-pdf.service.js';
import { optionalText } from '../common/validation.js';
import { istToday } from '../common/dates.js';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  private overdueMarkedAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly mail: MailService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
    private readonly settings: SettingsService,
    private readonly invoicePdf: InvoicePdfService,
  ) {}

  async markOverdueInvoices() {
    // Lists call this on every load; once a minute is enough (status changes only at midnight IST).
    if (Date.now() - this.overdueMarkedAt < 60_000) return;
    this.overdueMarkedAt = Date.now();
    // An invoice is overdue from the day after its due date, not on the date itself.
    const today = istToday();
    await this.prisma.invoice.updateMany({
      where: {
        status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        dueDate: { lt: today },
        balanceDue: { gt: 0 },
      },
      data: { status: 'OVERDUE' },
    });
  }

  async list() {
    await this.markOverdueInvoices();

    const invoices = await this.prisma.invoice.findMany({
      include: { tenant: true },
      orderBy: { createdAt: 'desc' },
    });

    const sentInvoiceIds = new Set(
      (await this.prisma.emailLog.findMany({
        where: { invoiceId: { in: invoices.map((i) => i.id) }, type: 'INVOICE', status: { not: 'FAILED' } },
        select: { invoiceId: true },
      })).map((e) => e.invoiceId as string),
    );

    return invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      schoolName: inv.tenant?.name ?? '—',
      billingPeriod: inv.billingPeriod,
      status: inv.status,
      totalAmount: inv.totalAmount,
      amountPaid: inv.amountPaid,
      balanceDue: inv.balanceDue,
      emailSent: sentInvoiceIds.has(inv.id),
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
    }));
  }

  async getById(id: string) {
    await this.markOverdueInvoices();

    const inv = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        tenant: true,
        items: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { submittedAt: 'desc' } },
        receiptItems: { include: { receipt: true } },
      },
    });
    if (!inv) throw new NotFoundException('Invoice not found.');

    return {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      schoolName: inv.tenant?.name ?? '—',
      tenantId: inv.tenantId,
      billingPeriod: inv.billingPeriod,
      status: inv.status,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      grossAmount: inv.grossAmount,
      discountAmount: inv.discountAmount,
      taxableAmount: inv.taxableAmount,
      cgstAmount: inv.cgstAmount,
      sgstAmount: inv.sgstAmount,
      igstAmount: inv.igstAmount,
      totalAmount: inv.totalAmount,
      amountPaid: inv.amountPaid,
      balanceDue: inv.balanceDue,
      cancelReason: inv.cancelReason,
      items: inv.items.map((item) => ({
        id: item.id,
        itemType: item.itemType,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        amount: item.amount,
      })),
      payments: inv.payments.map((p) => ({
        id: p.id,
        status: p.status,
        amountSubmitted: p.amountSubmitted,
        amountVerified: p.amountVerified,
        transactionRef: p.transactionRef,
        paymentDate: p.paymentDate,
        submittedAt: p.submittedAt,
      })),
      receipts: inv.receiptItems.map((ri) => ({
        id: ri.receipt.id,
        receiptNumber: ri.receipt.receiptNumber,
        amount: ri.amount,
        receiptDate: ri.receipt.receiptDate,
      })),
    };
  }

  async cancel(id: string, reason: unknown, adminId: string) {
    const note = optionalText(reason, 'Cancellation reason', 500);
    if (!note) throw new BadRequestException('A cancellation reason is required.');

    const invoice = await this.prisma.$transaction(async (tx) => {
      // Same row lock as payment approval, so a payment cannot land while this cancels.
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR UPDATE`;
      const current = await tx.invoice.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Invoice not found.');
      if (current.status === 'CANCELLED') {
        throw new BadRequestException('This invoice is already cancelled.');
      }
      if (Number(current.amountPaid) > 0) {
        throw new BadRequestException('Cannot cancel an invoice that already has payments recorded against it.');
      }

      await tx.invoice.update({
        where: { id },
        data: { status: 'CANCELLED', balanceDue: 0, cancelledAt: new Date(), cancelReason: note },
      });

      // Release the period so a replacement can be billed.
      await tx.invoiceSchool.updateMany({ where: { invoiceId: id }, data: { activeKey: null } });
      await tx.proformaItem.updateMany({ where: { proformaId: current.proformaId }, data: { billingKey: null } });
      await tx.proformaSchool.updateMany({ where: { proformaId: current.proformaId }, data: { activeKey: null } });
      await tx.proformaInvoice.update({ where: { id: current.proformaId }, data: { status: 'SUPERSEDED', billingKey: null, installmentScheduleId: null } });

      return current;
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'INVOICE_CANCELLED',
      entityType: 'Invoice',
      entityId: id,
      tenantId: invoice.tenantId,
      before: { status: invoice.status },
      after: { status: 'CANCELLED' },
      reason: note,
    });

    return this.getById(id);
  }

  async sendReminder(id: string, adminId: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: { tenant: { include: { contacts: true } } },
    });
    if (!invoice || !invoice.tenant) throw new NotFoundException('Invoice not found.');
    if (Number(invoice.balanceDue) <= 0) {
      throw new BadRequestException('This invoice has no outstanding balance.');
    }

    const contact =
      invoice.tenant.contacts.find((c) => c.receivesInvoices) ?? invoice.tenant.contacts[0] ?? null;
    if (!contact?.email) {
      throw new BadRequestException('This customer has no contact email on file.');
    }

    const appSettings = await this.settings.get();
    const amountPaid = Number(invoice.amountPaid ?? 0);
    const balanceDue = Number(invoice.balanceDue);
    const dueDate = invoice.dueDate?.toISOString().slice(0, 10) ?? '—';
    const templated = await this.templateDefinitions.render('PAYMENT_REMINDER', {
      contactName: greetingName(contact, invoice.tenant.name),
      customerName: invoice.tenant.name,
      invoiceNumber: invoice.invoiceNumber ?? '—',
      balanceDue: String(balanceDue),
      dueDate,
      payNowUrl: payNowUrl(invoice.id),
      ...companyVars(appSettings),
    });

    const emailLog = await this.mail.send({
      type: 'REMINDER',
      toEmail: contact.email,
      subject: templated?.subject ?? `Payment reminder: Balance due on Invoice ${invoice.invoiceNumber} — ${invoice.tenant.name}`,
      body: templated?.body ?? `Dear ${invoice.tenant.name},\n\nThis is a reminder that invoice ${invoice.invoiceNumber} has an outstanding balance of ₹${balanceDue}.\n\nAmount paid so far: ₹${amountPaid}\nBalance remaining: ₹${balanceDue}\nDue date: ${dueDate}\n\nPlease arrange payment at your earliest convenience.\n\n${appSettings.companyName || 'CortexNow'}`,
      details: [
        { label: 'Invoice number', value: invoice.invoiceNumber ?? '—' },
        { label: 'Customer', value: invoice.tenant.name },
        { label: 'Total amount', value: `₹${invoice.totalAmount}` },
        { label: 'Amount paid', value: `₹${amountPaid}` },
        { label: 'Balance due', value: `₹${balanceDue}` },
        ...(invoice.dueDate ? [{ label: 'Due date', value: dueDate }] : []),
      ],
      amountDue: balanceDue,
      tenantId: invoice.tenantId,
      invoiceId: invoice.id,
      dedupeKey: `INVOICE-REMINDER-${invoice.id}-${Date.now()}`,
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'EMAIL_SENT',
      entityType: 'Invoice',
      entityId: invoice.id,
      tenantId: invoice.tenantId,
      after: { type: 'reminder', toEmail: contact.email, balanceDue, status: emailLog.status },
    });

    if (emailLog.status === 'FAILED') {
      throw new BadRequestException(emailLog.errorMessage ?? 'Could not send the reminder.');
    }

    return { status: emailLog.status, toEmail: contact.email };
  }

  async sendEmail(id: string, adminId: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: { tenant: { include: { contacts: true } } },
    });
    if (!invoice || !invoice.tenant) throw new NotFoundException('Invoice not found.');

    const contact =
      invoice.tenant.contacts.find((c) => c.receivesInvoices) ?? invoice.tenant.contacts[0] ?? null;
    if (!contact?.email) {
      throw new BadRequestException('This customer has no contact email on file.');
    }

    const appSettings = await this.settings.get();
    const vars = {
      contactName: greetingName(contact, invoice.tenant.name),
      invoiceNumber: invoice.invoiceNumber ?? '—',
      customerName: invoice.tenant.name,
      billingPeriod: invoice.billingPeriod,
      totalDue: String(invoice.totalAmount),
      dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? '—',
      payNowUrl: payNowUrl(invoice.id),
      ...companyVars(appSettings),
    };
    const templated = await this.templateDefinitions.render('INVOICE_ISSUED', vars);

    const pdf = await this.invoicePdf.generate(id).catch((error: unknown) => {
      // The email still goes, without the PDF; say so in the logs.
      this.logger.warn(`PDF for ${id} could not be generated: ${error instanceof Error ? error.message : error}`);
      return null;
    });

    const emailLog = await this.mail.send({
      type: 'INVOICE',
      toEmail: contact.email,
      subject: templated?.subject ?? `Invoice ${invoice.invoiceNumber} — ${invoice.tenant.name}`,
      body:
        templated?.body ??
        `Invoice ${invoice.invoiceNumber} for ${invoice.billingPeriod} has been issued to ${invoice.tenant.name}. Total due: ₹${invoice.totalAmount}.`,
      details: [
        { label: 'Invoice number', value: invoice.invoiceNumber ?? '—' },
        { label: 'Billing period', value: invoice.billingPeriod },
        { label: 'Customer', value: invoice.tenant.name },
        { label: 'Total due', value: `₹${invoice.totalAmount}` },
        ...(invoice.dueDate ? [{ label: 'Due date', value: invoice.dueDate.toISOString().slice(0, 10) }] : []),
      ],
      amountDue: Number(invoice.totalAmount),
      tenantId: invoice.tenantId,
      invoiceId: invoice.id,
      dedupeKey: `INVOICE-RESEND-${invoice.id}-${Date.now()}`,
      attachments: pdf ? [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }] : undefined,
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'EMAIL_SENT',
      entityType: 'Invoice',
      entityId: invoice.id,
      tenantId: invoice.tenantId,
      after: { toEmail: contact.email, status: emailLog.status },
    });

    if (emailLog.status === 'FAILED') {
      throw new BadRequestException(emailLog.errorMessage ?? 'Could not send the email.');
    }

    return { status: emailLog.status, toEmail: contact.email };
  }
}
