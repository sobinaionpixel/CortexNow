import { Injectable } from '@nestjs/common';
import type { EmailType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from './mail.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { listTemplateTypes, renderEmailTemplate } from './email-templates.js';
import { EmailTemplateDefinitionsService } from './email-templates.service.js';
import { companyVars, greetingName, payNowUrl } from './template-vars.js';

@Injectable()
export class EmailLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
  ) {}

  async listTemplates() {
    const raw = await this.settings.getRaw();
    const types = listTemplateTypes();
    const results = [];
    for (const t of types) {
      const lastLog = await this.prisma.emailLog.findFirst({
        where: { type: t.type },
        orderBy: { createdAt: 'desc' },
      });
      results.push({
        type: t.type,
        label: t.label,
        accent: t.accent,
        hasSentExample: Boolean(lastLog),
        lastSentAt: lastLog?.sentAt ?? null,
        lastSubject: lastLog?.subject ?? null,
        lastToEmail: lastLog?.toEmail ?? null,
        lastStatus: lastLog?.status ?? null,
      });
    }
    return { companyName: raw.companyName || 'CortexNow', templates: results };
  }

  async previewTemplate(type: EmailType) {
    const raw = await this.settings.getRaw();
    const lastLog = await this.prisma.emailLog.findFirst({
      where: { type },
      orderBy: { createdAt: 'desc' },
    });

    const subject = lastLog?.subject ?? '(No email of this type has been sent yet)';
    const body = lastLog
      ? 'This preview shows the real layout and branding used for every outgoing email. The subject and recipient above are from the most recently sent email of this type; each email’s message body is generated from live data at send time and is not stored afterward.'
      : 'No email of this type has been sent yet, so there is no real example to preview. The layout and branding below are the real template that will be used once one is sent.';

    const rendered = renderEmailTemplate({
      type,
      subject,
      body,
      toEmail: lastLog?.toEmail ?? '',
      companyName: raw.companyName,
    });

    return {
      ...rendered,
      hasSentExample: Boolean(lastLog),
      lastSentAt: lastLog?.sentAt ?? null,
      lastToEmail: lastLog?.toEmail ?? null,
      lastStatus: lastLog?.status ?? null,
    };
  }

  async list(status?: string) {
    const logs = await this.prisma.emailLog.findMany({
      where: { status: (status as never) || undefined },
      include: { tenant: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return logs.map((log) => ({
      id: log.id,
      type: log.type,
      schoolName: log.tenant?.name ?? '-',
      customerName: log.tenant?.name ?? '-',
      toEmail: log.toEmail,
      subject: log.subject,
      status: log.status,
      attempts: log.attempts,
      errorMessage: log.errorMessage,
      sentAt: log.sentAt,
      createdAt: log.createdAt,
    }));
  }

  async listOverdueForReminders() {
    // Ensure invoices past their due date are marked OVERDUE before querying.
    const now = new Date();
    const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    await this.prisma.invoice.updateMany({
      where: {
        status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        dueDate: { lt: today },
        balanceDue: { gt: 0 },
      },
      data: { status: 'OVERDUE' },
    });

    const invoices = await this.prisma.invoice.findMany({
      where: { status: 'OVERDUE', balanceDue: { gt: 0 } },
      include: { tenant: { include: { contacts: true } } },
      orderBy: { dueDate: 'asc' },
    });

    return invoices.map((inv) => {
      const contact = inv.tenant?.contacts.find((c) => c.receivesInvoices) ?? inv.tenant?.contacts[0] ?? null;
      const customerName = inv.tenant?.name ?? '-';
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        schoolName: customerName,
        customerName,
        toEmail: contact?.email ?? null,
        dueDate: inv.dueDate,
        balanceDue: inv.balanceDue,
      };
    });
  }

  /** Sends a payment reminder. dedupeKey makes it once-only; by default once per invoice per day. */
  async sendReminder(invoiceId: string, dedupeKey?: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { tenant: { include: { contacts: true } } },
    });
    if (!invoice) throw new Error('Invoice not found.');
    if (['DRAFT', 'PAID', 'CANCELLED'].includes(invoice.status) || Number(invoice.balanceDue) <= 0) {
      throw new Error('This invoice has nothing outstanding to remind about.');
    }

    const contact = invoice.tenant?.contacts.find((c) => c.receivesInvoices) ?? invoice.tenant?.contacts[0] ?? null;
    if (!contact?.email) throw new Error('This school has no contact email on file.');

    const today = new Date().toISOString().slice(0, 10);
    const reminderVars = {
      contactName: greetingName(contact, invoice.tenant?.name ?? '-'),
      invoiceNumber: invoice.invoiceNumber ?? '-',
      customerName: invoice.tenant?.name ?? '-',
      balanceDue: String(invoice.balanceDue),
      dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? '-',
      payNowUrl: payNowUrl(invoice.id),
      ...companyVars(await this.settings.get()),
    };
    const reminderTemplated = await this.templateDefinitions.render('PAYMENT_REMINDER', reminderVars);
    return this.mail.send({
      type: 'REMINDER',
      toEmail: contact.email,
      subject: reminderTemplated?.subject ?? `Overdue reminder - invoice ${invoice.invoiceNumber ?? ''}`,
      body:
        reminderTemplated?.body ??
        `This is a reminder that invoice ${invoice.invoiceNumber} with an outstanding balance of INR ${invoice.balanceDue} was due on ${invoice.dueDate?.toISOString().slice(0, 10)}. Please arrange payment at your earliest convenience using the bank details or QR code below.`,
      details: [
        { label: 'Invoice number', value: invoice.invoiceNumber ?? '-' },
        { label: 'Customer', value: invoice.tenant?.name ?? '-' },
        { label: 'Outstanding balance', value: `INR ${invoice.balanceDue}` },
        { label: 'Due date', value: invoice.dueDate?.toISOString().slice(0, 10) ?? '-' },
      ],
      amountDue: Number(invoice.balanceDue),
      tenantId: invoice.tenantId,
      invoiceId: invoice.id,
      dedupeKey: dedupeKey ?? `REMINDER-${invoice.id}-${today}`,
    });
  }
}
