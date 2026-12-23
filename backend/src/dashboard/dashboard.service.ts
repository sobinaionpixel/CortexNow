import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { InvoicesService } from '../invoices/invoices.service.js';
import type { AuthUser } from '../auth/credentials.service.js';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly invoices: InvoicesService,
  ) {}

  async getSummary(period?: string, user?: AuthUser) {
    const isSuperAdmin = user?.role === 'SUPER_ADMIN';
    const pagePermissions = new Set(user?.pagePermissions ?? []);
    const featurePermissions = new Set(user?.featurePermissions ?? []);
    const canInvoice = isSuperAdmin || (pagePermissions.has('billing-payments') && featurePermissions.has('route-invoices'));
    const canPayment = isSuperAdmin || (pagePermissions.has('billing-payments') && featurePermissions.has('route-payments'));
    const canVerification = isSuperAdmin || (pagePermissions.has('billing-payments') && featurePermissions.has('route-payment-verification'));
    await this.invoices.markOverdueInvoices();

    const resolvedPeriod = period ?? (await this.resolveLatestPeriod());

    const [statusGroups, paymentsAwaiting, overdueInvoices, trend] = await Promise.all([
      this.prisma.invoice.groupBy({
        by: ['status'],
        where: { billingPeriod: resolvedPeriod },
        _count: { _all: true },
        _sum: { totalAmount: true, amountPaid: true, balanceDue: true },
      }),
      this.prisma.payment.findMany({
        where: { status: { in: ['SUBMITTED', 'UNDER_VERIFICATION'] } },
        include: { tenant: true, invoice: true },
        orderBy: { submittedAt: 'asc' },
        take: 20,
      }),
      this.prisma.invoice.findMany({
        where: { status: 'OVERDUE' },
        include: { tenant: true },
        orderBy: { dueDate: 'asc' },
        take: 20,
      }),
      this.getTrend(),
    ]);

    const totals = statusGroups.reduce(
      (acc, g) => {
        if (g.status === 'CANCELLED') return acc;
        acc.billed += Number(g._sum.totalAmount ?? 0);
        acc.collected += Number(g._sum.amountPaid ?? 0);
        acc.outstanding += Number(g._sum.balanceDue ?? 0);
        acc.invoiceCount += g._count._all;
        return acc;
      },
      { billed: 0, collected: 0, outstanding: 0, invoiceCount: 0 },
    );

    return {
      period: resolvedPeriod,
      totals: { ...totals, collected: canPayment ? totals.collected : 0, billed: canInvoice ? totals.billed : 0, outstanding: canInvoice ? totals.outstanding : 0, invoiceCount: canInvoice ? totals.invoiceCount : 0 },
      statusBreakdown: canInvoice ? statusGroups.filter((g) => canPayment || !['PAID', 'PARTIALLY_PAID', 'PARTIALLY PAID'].includes(g.status)).map((g) => ({
        status: g.status,
        count: g._count._all,
        totalAmount: canPayment || !['PAID', 'PARTIALLY_PAID', 'PARTIALLY PAID'].includes(g.status) ? Number(g._sum.totalAmount ?? 0) : 0,
      })) : [],
      paymentsAwaitingVerification: canVerification ? paymentsAwaiting.map((p) => ({
        id: p.id,
        school: p.tenant?.name ?? '—',
        invoiceNumber: p.invoice?.invoiceNumber ?? '—',
        amountSubmitted: Number(p.amountSubmitted),
        transactionRef: p.transactionRef,
        status: p.status,
        submittedAt: p.submittedAt,
      })) : [],
      overdueInvoices: canInvoice ? overdueInvoices.map((i) => ({
        id: i.id,
        school: i.tenant?.name ?? '—',
        invoiceNumber: i.invoiceNumber,
        dueDate: i.dueDate,
        totalAmount: Number(i.totalAmount),
        balanceDue: Number(i.balanceDue),
      })) : [],
      trend: canInvoice || canPayment ? trend.map((point) => ({ ...point, billed: canInvoice ? point.billed : 0, collected: canPayment ? point.collected : 0, invoiceCount: canInvoice ? point.invoiceCount : 0 })) : [],
    };
  }

  private async resolveLatestPeriod() {
    const latest = await this.prisma.invoice.findFirst({
      orderBy: { billingPeriod: 'desc' },
      select: { billingPeriod: true },
    });
    if (latest) return latest.billingPeriod;
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  private async getTrend() {
    const periods = await this.prisma.invoice.findMany({
      distinct: ['billingPeriod'],
      select: { billingPeriod: true },
      orderBy: { billingPeriod: 'desc' },
      take: 6,
    });
    const periodList = periods.map((p) => p.billingPeriod).sort();
    if (periodList.length === 0) return [];

    const groups = await this.prisma.invoice.groupBy({
      by: ['billingPeriod'],
      _count: { _all: true },
      where: { billingPeriod: { in: periodList }, status: { not: 'CANCELLED' } },
      _sum: { totalAmount: true, amountPaid: true },
    });
    const byPeriod = new Map(groups.map((g) => [g.billingPeriod, g]));

    return periodList.map((p) => ({
      period: p,
      invoiceCount: byPeriod.get(p)?._count._all ?? 0,
      billed: Number(byPeriod.get(p)?._sum.totalAmount ?? 0),
      collected: Number(byPeriod.get(p)?._sum.amountPaid ?? 0),
    }));
  }
}
