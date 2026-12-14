import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from './mail.service.js';

@Injectable()
export class EmailLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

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
      schoolName: log.tenant?.name ?? '—',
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
    const invoices = await this.prisma.invoice.findMany({
      where: { status: 'OVERDUE', balanceDue: { gt: 0 } },
      include: { tenant: { include: { contacts: true } } },
      orderBy: { dueDate: 'asc' },
    });

    return invoices.map((inv) => {
      const contact = inv.tenant?.contacts.find((c) => c.receivesInvoices) ?? inv.tenant?.contacts[0] ?? null;
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        schoolName: inv.tenant?.name ?? '—',
        toEmail: contact?.email ?? null,
        dueDate: inv.dueDate,
        balanceDue: inv.balanceDue,
      };
    });
  }

  async sendReminder(invoiceId: string) {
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
    return this.mail.send({
      type: 'REMINDER',
      toEmail: contact.email,
      subject: `Overdue reminder — invoice ${invoice.invoiceNumber ?? ''}`,
      body: `This is a reminder that invoice ${invoice.invoiceNumber} with an outstanding balance of ₹${invoice.balanceDue} was due on ${invoice.dueDate?.toISOString().slice(0, 10)}. Please arrange payment at your earliest convenience.`,
      tenantId: invoice.tenantId,
      invoiceId: invoice.id,
      dedupeKey: `REMINDER-${invoice.id}-${today}`,
    });
  }
}
