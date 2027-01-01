import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

interface ReportFilters {
  from?: string;
  to?: string;
  tenantId?: string;
}

function dateRange(filters: ReportFilters) {
  const where: { gte?: Date; lte?: Date } = {};
  if (filters.from) where.gte = new Date(filters.from);
  if (filters.to) where.lte = new Date(`${filters.to}T23:59:59.999Z`);
  if (Object.values(where).some((d) => Number.isNaN(d.getTime()))) {
    throw new BadRequestException('Enter report dates as YYYY-MM-DD.');
  }
  return Object.keys(where).length ? where : undefined;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async schoolBilling(filters: ReportFilters) {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId: filters.tenantId || undefined,
        issueDate: dateRange(filters),
        status: { not: 'CANCELLED' },
      },
      include: { tenant: true },
    });

    const byTenant = new Map<string, { schoolName: string; invoiceCount: number; totalAmount: number }>();
    for (const inv of invoices) {
      const key = inv.tenantId ?? 'unknown';
      const row = byTenant.get(key) ?? { schoolName: inv.tenant?.name ?? '—', invoiceCount: 0, totalAmount: 0 };
      row.invoiceCount += 1;
      row.totalAmount += Number(inv.totalAmount);
      byTenant.set(key, row);
    }
    return Array.from(byTenant.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  }

  async collection(filters: ReportFilters) {
    const payments = await this.prisma.payment.findMany({
      where: {
        tenantId: filters.tenantId || undefined,
        status: 'APPROVED',
        paymentDate: dateRange(filters),
      },
      include: { tenant: true },
    });

    const byTenant = new Map<string, { schoolName: string; paymentCount: number; amountCollected: number }>();
    for (const p of payments) {
      const key = p.tenantId ?? 'unknown';
      const row = byTenant.get(key) ?? { schoolName: p.tenant?.name ?? '—', paymentCount: 0, amountCollected: 0 };
      row.paymentCount += 1;
      row.amountCollected += Number(p.amountVerified ?? p.amountSubmitted);
      byTenant.set(key, row);
    }
    return Array.from(byTenant.values()).sort((a, b) => b.amountCollected - a.amountCollected);
  }

  async pending(filters: ReportFilters) {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId: filters.tenantId || undefined,
        balanceDue: { gt: 0 },
        status: { notIn: ['CANCELLED', 'PAID'] },
        dueDate: dateRange(filters),
      },
      include: { tenant: true },
      orderBy: { dueDate: 'asc' },
    });
    return invoices.map((inv) => ({
      invoiceNumber: inv.invoiceNumber,
      schoolName: inv.tenant?.name ?? '—',
      status: inv.status,
      dueDate: inv.dueDate,
      totalAmount: Number(inv.totalAmount),
      balanceDue: Number(inv.balanceDue),
    }));
  }

  async overdue(filters: ReportFilters) {
    const invoices = await this.prisma.invoice.findMany({
      where: { tenantId: filters.tenantId || undefined, status: 'OVERDUE', dueDate: dateRange(filters) },
      include: { tenant: true },
      orderBy: { dueDate: 'asc' },
    });
    const now = Date.now();
    return invoices.map((inv) => ({
      invoiceNumber: inv.invoiceNumber,
      schoolName: inv.tenant?.name ?? '—',
      dueDate: inv.dueDate,
      daysOverdue: inv.dueDate ? Math.floor((now - inv.dueDate.getTime()) / 86400000) : 0,
      balanceDue: Number(inv.balanceDue),
    }));
  }

  async studentCount(filters: ReportFilters) {
    const changes = await this.prisma.subscriptionCountChange.findMany({
      where: {
        createdAt: dateRange(filters),
        OR: filters.tenantId ? [
          { subscription: { tenantId: filters.tenantId } },
          { engagement: { tenantId: filters.tenantId } },
        ] : undefined,
      },
      include: { engagement: { include: { tenant: true } }, subscription: { include: { tenant: true } }, changedBy: true, decidedBy: true },
      orderBy: { createdAt: 'desc' },
    });
    return changes.map((c) => ({
      schoolName: c.subscription?.tenant.name ?? c.engagement?.tenant?.name,
      previousCount: c.previousCount,
      newCount: c.newCount,
      status: c.status,
      changedBy: c.changedBy.name,
      decidedBy: c.decidedBy?.name ?? null,
      createdAt: c.createdAt,
    }));
  }

  async discount(filters: ReportFilters) {
    const discounts = await this.prisma.discountApproval.findMany({
      where: {
        status: 'APPROVED',
        createdAt: dateRange(filters),
        proforma: filters.tenantId ? { tenantId: filters.tenantId } : undefined,
      },
      include: { proforma: { include: { tenant: true } }, requestedBy: true },
      orderBy: { createdAt: 'desc' },
    });
    return discounts.map((d) => ({
      schoolName: d.proforma.tenant?.name ?? '—',
      proformaNumber: d.proforma.proformaNumber,
      discountType: d.discountType,
      value: Number(d.value),
      computedAmount: Number(d.computedAmount),
      reason: d.reason,
      requestedBy: d.requestedBy.name,
      createdAt: d.createdAt,
    }));
  }

  async subscription(filters: ReportFilters) {
    // Agreements that were running at any time within the chosen dates.
    const range = dateRange(filters);
    const subs = await this.prisma.subscription.findMany({
      where: {
        tenantId: filters.tenantId || undefined,
        agreementStart: range?.lte && { lte: range.lte },
        agreementEnd: range?.gte && { gte: range.gte },
      },
      include: { tenant: true, plan: true },
      orderBy: { tenant: { name: 'asc' } },
    });
    return subs.map((s) => ({
      schoolName: s.tenant.name,
      planName: s.plan.name,
      status: s.status,
      agreedStudentCount: s.agreedStudentCount,
      currentStudentCount: s.currentStudentCount,
      agreementStart: s.agreementStart,
      agreementEnd: s.agreementEnd,
    }));
  }

  async tax(filters: ReportFilters) {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId: filters.tenantId || undefined,
        issueDate: dateRange(filters),
        status: { not: 'CANCELLED' },
      },
      include: { tenant: true },
    });
    return invoices.map((inv) => ({
      invoiceNumber: inv.invoiceNumber,
      schoolName: inv.tenant?.name ?? '—',
      taxableAmount: Number(inv.taxableAmount),
      cgstAmount: Number(inv.cgstAmount),
      sgstAmount: Number(inv.sgstAmount),
      igstAmount: Number(inv.igstAmount),
      totalAmount: Number(inv.totalAmount),
    }));
  }

  async payment(filters: ReportFilters) {
    const payments = await this.prisma.payment.findMany({
      where: {
        tenantId: filters.tenantId || undefined,
        paymentDate: dateRange(filters),
      },
      include: { tenant: true, paymentMethod: true, invoice: true },
      orderBy: { paymentDate: 'desc' },
    });
    return payments.map((p) => ({
      schoolName: p.tenant?.name ?? '—',
      invoiceNumber: p.invoice?.invoiceNumber ?? '—',
      paymentMode: p.paymentMethod?.label ?? '—',
      transactionRef: p.transactionRef,
      status: p.status,
      amount: Number(p.amountVerified ?? p.amountSubmitted),
      paymentDate: p.paymentDate,
    }));
  }
}
