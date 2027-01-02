import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/credentials.service.js';

@Injectable()
export class CustomerPortalService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every tenant this login is linked to (never another customer's login's tenants). */
  private async linkedTenantIds(userId: string): Promise<string[]> {
    const links = await this.prisma.customerTenantAccess.findMany({
      where: { adminUserId: userId },
      select: { tenantId: true },
    });
    return links.map((l) => l.tenantId);
  }

  /** This account's own invoices only, across every tenant it's linked to; never another login's. */
  async listInvoices(user: AuthUser) {
    if (user.role !== 'CUSTOMER') throw new ForbiddenException('Not a customer account.');
    const tenantIds = await this.linkedTenantIds(user.id);
    if (tenantIds.length === 0) return [];

    const invoices = await this.prisma.invoice.findMany({
      where: { tenantId: { in: tenantIds }, status: { not: 'CANCELLED' } },
      orderBy: { periodStart: 'desc' },
      select: {
        id: true,
        invoiceNumber: true,
        billingPeriod: true,
        status: true,
        totalAmount: true,
        balanceDue: true,
        dueDate: true,
        taxableAmount: true,
        cgstAmount: true,
        sgstAmount: true,
        igstAmount: true,
        items: {
          orderBy: { sortOrder: 'asc' },
          select: { description: true, quantity: true, unitPrice: true, amount: true },
        },
        payments: {
          where: { status: 'APPROVED' },
          orderBy: { submittedAt: 'desc' },
          take: 1,
          select: { transactionRef: true },
        },
      },
    });

    return invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      billingPeriod: inv.billingPeriod,
      status: inv.status,
      totalAmount: Number(inv.totalAmount),
      balanceDue: Number(inv.balanceDue),
      dueDate: inv.dueDate,
      taxableAmount: Number(inv.taxableAmount),
      taxAmount: Number(inv.cgstAmount) + Number(inv.sgstAmount) + Number(inv.igstAmount),
      items: inv.items.map((item) => ({
        description: item.description,
        quantity: Number(item.quantity),
        amount: Number(item.amount),
      })),
      reference: inv.payments[0]?.transactionRef ?? null,
    }));
  }
}
