import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { optionalText } from '../common/validation.js';

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async markOverdueInvoices() {
    // An invoice is overdue from the day after its due date, not on the date itself.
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
  }

  async list() {
    await this.markOverdueInvoices();

    const invoices = await this.prisma.invoice.findMany({
      include: { tenant: true },
      orderBy: { createdAt: 'desc' },
    });
    return invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      schoolName: inv.tenant?.name ?? '—',
      billingPeriod: inv.billingPeriod,
      status: inv.status,
      totalAmount: inv.totalAmount,
      amountPaid: inv.amountPaid,
      balanceDue: inv.balanceDue,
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
      await tx.proformaSchool.updateMany({ where: { proformaId: current.proformaId }, data: { activeKey: null } });
      await tx.proformaInvoice.update({ where: { id: current.proformaId }, data: { status: 'SUPERSEDED' } });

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
}
