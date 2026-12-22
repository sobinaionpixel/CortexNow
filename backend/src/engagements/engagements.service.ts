import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { BillingCycle, EngagementStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { calendarDate, optionalText, positiveMoney, round2 } from '../common/validation.js';

const VALID_PRICING_BASES = ['FIXED_AMOUNT', 'PER_UNIT', 'PER_SERVICE', 'CUSTOM'];
const VALID_CHARGE_TYPES = ['ONE_TIME', 'INSTALLMENT', 'RECURRING', 'CUSTOM'];
const VALID_CYCLES = ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM'];

export interface CreateEngagementInput {
  tenantId?: string;
  planId: string;
  subscriptionPlanId?: string | null;
  billingOptionId?: string | null;
  // Commercial terms
  pricingBasis: string;
  unitDescription?: string | null;
  chargeType: string;
  billingCycle?: string | null;
  customIntervalMonths?: number | null;
  agreedRate: number;
  agreedGstRate?: number | null;
  quantity?: number;
  dueDays?: number;
  startDate: string;
  endDate?: string | null;
  notes?: string | null;
  // INSTALLMENT schedule parameters
  installmentCount?: number | null;
  installmentFrequency?: string | null;
  installmentIntervalMonths?: number | null;
  customInstallmentAmounts?: number[] | null;
  // CUSTOM flexible schedule
  customPaymentSchedule?: Array<{ amount: number; dueDate: string; milestone?: string }> | null;
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  // A January 31 start should bill in February even when that month has fewer days.
  d.setUTCMonth(d.getUTCMonth() + months + 1, 0);
  d.setUTCDate(Math.min(date.getUTCDate(), d.getUTCDate()));
  return d;
}

function cycleMonths(cycle: string, customMonths?: number | null): number {
  if (cycle === 'QUARTERLY') return 3;
  if (cycle === 'HALF_YEARLY') return 6;
  if (cycle === 'ANNUAL') return 12;
  if (cycle === 'CUSTOM') return customMonths ?? 1;
  return 1; // MONTHLY or ONE_TIME
}

@Injectable()
export class EngagementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(filters: { tenantId?: string; chargeType?: string; status?: string } = {}) {
    const engagements = await this.prisma.productEngagement.findMany({
      where: {
        tenantId: filters.tenantId || undefined,
        status: filters.status as EngagementStatus | undefined,
        chargeType: filters.chargeType ? (filters.chargeType as any) : undefined,
      },
      include: {
        tenant: true,
        plan: { include: { subscriptionPlans: true } },
        subscriptionPlan: true,
        _count: { select: { installments: true } },
        proformas: { select: { id: true } },
        proformaItems: { select: { proformaId: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return engagements.map((e) => {
      const ea = e as any;
      const effectivePlan = ea.subscriptionPlan ?? ea.plan?.subscriptionPlans?.find((sp: any) => sp.isDefault && sp.isActive) ?? null;
      return ({
      id: e.id,
      customerName: e.tenant?.name ?? '—',
      tenantId: e.tenantId,
      planName: ea.plan?.name ?? '—',
      planCode: ea.plan?.code ?? '—',
      catalogGroup: ea.plan?.catalogGroup ?? null,
      pricingBasis: (e as any).pricingBasis,
      chargeType: (e as any).chargeType,
      billingCycle: (e as any).chargeType === 'RECURRING' && (e as any).billingCycle === 'ONE_TIME'
        ? 'MONTHLY'
        : (e as any).billingCycle ?? null,
      agreedRate: e.agreedRate,
      agreedGstRate: e.agreedGstRate,
      quantity: e.quantity,
      status: e.status,
      startDate: e.startDate,
      endDate: e.endDate,
      installmentCount: e._count.installments,
      subscriptionPlanId: ea.subscriptionPlanId ?? effectivePlan?.id ?? null,
      subscriptionPlanName: effectivePlan?.name ?? null,
      proformaCount: new Set([...e.proformas.map(p => p.id), ...e.proformaItems.map(i => i.proformaId)]).size,
      createdAt: e.createdAt,
      });
    });
  }

  async getById(id: string) {
    const e = await this.prisma.productEngagement.findUnique({
      where: { id },
      include: {
        tenant: true,
        plan: { include: { subscriptionPlans: true } },
        subscriptionPlan: true,
        installments: {
          include: { proforma: { select: { id: true, proformaNumber: true, status: true } } },
          orderBy: { installmentNumber: 'asc' },
        },
        proformaItems: { select: { proforma: { include: { invoice: true } } } },
        proformas: {
          include: { invoice: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!e) throw new NotFoundException('Engagement not found.');
    const ea = e as any;
    const effectivePlan = ea.subscriptionPlan ?? ea.plan?.subscriptionPlans?.find((sp: any) => sp.isDefault && sp.isActive) ?? null;
    const linked = new Map(e.proformas.map(p => [p.id, p]));
    for (const { proforma } of e.proformaItems) linked.set(proforma.id, proforma);

    return {
      id: e.id,
      tenantId: e.tenantId,
      customerName: e.tenant?.name ?? '—',
      planId: ea.planId,
      planName: ea.plan?.name ?? '—',
      planCode: ea.plan?.code ?? '—',
      subscriptionPlanId: ea.subscriptionPlanId ?? effectivePlan?.id ?? null,
      subscriptionPlan: effectivePlan ? {
        id: effectivePlan.id,
        name: effectivePlan.name,
        baseRate: Number(effectivePlan.baseRate),
        billingCycle: (e as any).chargeType === 'RECURRING' && effectivePlan.billingCycle === 'ONE_TIME'
          ? 'MONTHLY'
          : effectivePlan.billingCycle,
        pricingBasis: effectivePlan.pricingBasis,
        gstRate: effectivePlan.gstRate != null ? Number(effectivePlan.gstRate) : null,
        dueDays: effectivePlan.dueDays,
        isDefault: effectivePlan.isDefault,
      } : null,
      billingOptionId: e.billingOptionId,
      pricingBasis: (e as any).pricingBasis,
      unitDescription: (e as any).unitDescription ?? null,
      chargeType: (e as any).chargeType,
      billingCycle: (e as any).chargeType === 'RECURRING' && (e as any).billingCycle === 'ONE_TIME'
        ? 'MONTHLY'
        : (e as any).billingCycle ?? null,
      customIntervalMonths: (e as any).customIntervalMonths ?? null,
      agreedRate: e.agreedRate,
      agreedGstRate: e.agreedGstRate,
      quantity: e.quantity,
      dueDays: (e as any).dueDays ?? 15,
      status: e.status,
      startDate: e.startDate,
      endDate: e.endDate,
      notes: e.notes,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      installments: e.installments.map((inst) => ({
        id: inst.id,
        installmentNumber: inst.installmentNumber,
        dueDate: inst.dueDate,
        amount: inst.amount,
        status: inst.status,
        paidAt: inst.paidAt,
        paidAmount: inst.paidAmount,
        notes: inst.notes,
        proforma: inst.proforma ?? null,
      })),
      proformas: [...linked.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((p) => ({
        id: p.id,
        proformaNumber: p.proformaNumber,
        billingPeriod: p.billingPeriod,
        status: p.status,
        estimatedTotal: p.estimatedTotal,
        installmentScheduleId: p.installmentScheduleId,
        invoiceId: p.invoice?.id ?? null,
        invoiceNumber: p.invoice?.invoiceNumber ?? null,
        createdAt: p.createdAt,
      })),
    };
  }

  async create(input: CreateEngagementInput, adminId: string) {
    // Validate plan
    const plan = await this.prisma.billingPlan.findUnique({ where: { id: input.planId } });
    if (!plan) throw new NotFoundException('Catalog item not found.');
    if (!plan.isActive) throw new BadRequestException('The catalog item is not active.');

    // Validate subscription plan if provided
    if (input.subscriptionPlanId) {
      const sp = await this.prisma.subscriptionPlan.findUnique({ where: { id: input.subscriptionPlanId } });
      if (!sp || !sp.isActive || sp.planId !== plan.id) {
        throw new BadRequestException('Subscription plan does not belong to the selected product/service.');
      }
    }

    // Validate billing option if provided
    if (input.billingOptionId) {
      const opt = await this.prisma.billingOption.findUnique({ where: { id: input.billingOptionId } });
      if (!opt || opt.planId !== plan.id) {
        throw new BadRequestException('Billing option does not belong to the selected plan.');
      }
    }

    // Validate tenant
    let tenant: { id: string; billingAccountId: string; name: string } | null = null;
    if (input.tenantId) {
      tenant = await this.prisma.tenant.findUnique({
        where: { id: input.tenantId },
        select: { id: true, billingAccountId: true, name: true },
      });
      if (!tenant) throw new NotFoundException('Customer not found.');
    }

    // Validate commercial terms
    if (!VALID_PRICING_BASES.includes(input.pricingBasis)) {
      throw new BadRequestException('pricingBasis must be FIXED_AMOUNT, PER_UNIT, PER_SERVICE, or CUSTOM.');
    }
    if (!VALID_CHARGE_TYPES.includes(input.chargeType)) {
      throw new BadRequestException('chargeType must be ONE_TIME, INSTALLMENT, RECURRING, or CUSTOM.');
    }

    const billingCycle = input.billingCycle && VALID_CYCLES.includes(input.billingCycle)
      ? input.billingCycle as BillingCycle
      : null;

    if (input.chargeType === 'RECURRING' && billingCycle === 'ONE_TIME') {
      throw new BadRequestException('Recurring payments cannot use a one-time billing cycle. Select monthly, quarterly, half-yearly, annual, or custom.');
    }

    if (billingCycle === 'CUSTOM') {
      const n = Number(input.customIntervalMonths);
      if (!Number.isInteger(n) || n < 1 || n > 120) {
        throw new BadRequestException('customIntervalMonths must be 1–120 for custom billing cycle.');
      }
    }

    const agreedRate = positiveMoney(input.agreedRate, 'Agreed rate');
    if (input.agreedGstRate != null) {
      const r = Number(input.agreedGstRate);
      if (!Number.isFinite(r) || r < 0 || r > 100) {
        throw new BadRequestException('GST rate must be between 0 and 100.');
      }
    }

    const quantity = input.quantity !== undefined ? Number(input.quantity) : 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
      throw new BadRequestException('Quantity must be a whole number between 1 and 1,000,000.');
    }

    const dueDays = input.dueDays !== undefined ? Number(input.dueDays) : 15;
    if (!Number.isInteger(dueDays) || dueDays < 0) {
      throw new BadRequestException('Due days must be a whole number of zero or more.');
    }

    const startDate = calendarDate(input.startDate, 'Start date');
    const endDate = input.endDate ? calendarDate(input.endDate, 'End date') : null;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException('End date must be after the start date.');
    }

    const notes = optionalText(input.notes, 'Notes', 500);
    const chargeType = input.chargeType;

    if (chargeType === 'RECURRING' && input.subscriptionPlanId) {
      const selectedPlan = await this.prisma.subscriptionPlan.findUnique({
        where: { id: input.subscriptionPlanId },
        select: { pricingBasis: true },
      });
      if (selectedPlan?.pricingBasis === 'ONE_TIME') {
        throw new BadRequestException('A recurring payment must use a recurring subscription plan, not a one-time plan.');
      }
    }

    const engagement = await this.prisma.$transaction(async (tx) => {
      const created = await tx.productEngagement.create({
        data: {
          tenantId: input.tenantId ?? null,
          planId: input.planId,
          subscriptionPlanId: input.subscriptionPlanId ?? null,
          billingOptionId: input.billingOptionId ?? null,
          pricingBasis: input.pricingBasis,
          unitDescription: input.unitDescription?.trim() || null,
          chargeType: chargeType as any,
          billingCycle: billingCycle as any,
          customIntervalMonths: billingCycle === 'CUSTOM' ? Number(input.customIntervalMonths) : null,
          agreedRate,
          agreedGstRate: input.agreedGstRate ?? null,
          quantity,
          dueDays,
          startDate,
          endDate,
          notes,
          createdById: adminId,
          status: 'ACTIVE',
        } as any,
      });

      // INSTALLMENT: auto-generate schedule from installmentCount + frequency
      if (chargeType === 'INSTALLMENT') {
        const count = Number(input.installmentCount);
        if (!Number.isInteger(count) || count < 2 || count > 120) {
          throw new BadRequestException('installmentCount must be a whole number between 2 and 120.');
        }
        const freq = input.installmentFrequency ?? 'MONTHLY';
        const months = cycleMonths(freq, input.installmentIntervalMonths);
        const totalGross = round2(agreedRate * quantity);
        const amounts = this.buildInstallmentAmounts(totalGross, count, input.customInstallmentAmounts);

        for (let i = 0; i < count; i++) {
          const dueDate = addMonths(startDate, i * months);
          await tx.installmentSchedule.create({
            data: {
              engagementId: created.id,
              installmentNumber: i + 1,
              dueDate,
              amount: amounts[i],
              status: 'PENDING',
            },
          });
        }
      }

      // CUSTOM: admin-defined flexible schedule
      if (chargeType === 'CUSTOM') {
        const schedule = input.customPaymentSchedule;
        if (schedule && schedule.length > 0) {
          const totalGross = round2(agreedRate * quantity);
          const scheduleTotal = round2(schedule.reduce((s, e) => s + round2(Number(e.amount)), 0));
          if (scheduleTotal !== totalGross) {
            throw new BadRequestException(
              `Payment schedule total (${scheduleTotal}) must equal agreed total (${totalGross}).`,
            );
          }
          for (let i = 0; i < schedule.length; i++) {
            const entry = schedule[i];
            const entryAmount = round2(Number(entry.amount));
            if (!Number.isFinite(entryAmount) || entryAmount <= 0) {
              throw new BadRequestException(`Schedule entry ${i + 1}: amount must be a positive number.`);
            }
            const entryDate = calendarDate(entry.dueDate, `Schedule entry ${i + 1} due date`);
            const milestone = entry.milestone ? String(entry.milestone).slice(0, 200) : null;
            await tx.installmentSchedule.create({
              data: {
                engagementId: created.id,
                installmentNumber: i + 1,
                dueDate: entryDate,
                amount: entryAmount,
                status: 'PENDING',
                ...(milestone ? { notes: milestone } : {}),
              },
            });
          }
        } else {
          // Single payment on start date
          await tx.installmentSchedule.create({
            data: {
              engagementId: created.id,
              installmentNumber: 1,
              dueDate: startDate,
              amount: round2(agreedRate * quantity),
              status: 'PENDING',
            },
          });
        }
      }

      return created;
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'ENGAGEMENT_CREATED',
      entityType: 'ProductEngagement',
      entityId: engagement.id,
      tenantId: input.tenantId ?? null,
      after: { planId: input.planId, chargeType, pricingBasis: input.pricingBasis, agreedRate, quantity, startDate: input.startDate },
    });

    return this.getById(engagement.id);
  }

  async cancel(id: string, reason: unknown, adminId: string) {
    const e = await this.prisma.productEngagement.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Engagement not found.');
    if (e.status === 'CANCELLED') throw new BadRequestException('This engagement is already cancelled.');
    if (e.status === 'COMPLETED') throw new BadRequestException('A completed engagement cannot be cancelled.');
    const note = optionalText(reason, 'Cancellation reason', 500);
    if (!note) throw new BadRequestException('A cancellation reason is required.');

    await this.prisma.productEngagement.update({
      where: { id },
      data: { status: 'CANCELLED', notes: e.notes ? `${e.notes} | Cancelled: ${note}` : `Cancelled: ${note}` },
    });

    await this.auditLog.record({ actorId: adminId, action: 'ENGAGEMENT_CANCELLED', entityType: 'ProductEngagement', entityId: id, tenantId: e.tenantId, before: { status: e.status }, after: { status: 'CANCELLED' }, reason: note });
    return this.getById(id);
  }

  async pause(id: string, adminId: string) {
    const e = await this.prisma.productEngagement.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Engagement not found.');
    if (e.status !== 'ACTIVE') throw new BadRequestException('Only an active engagement can be paused.');
    await this.prisma.productEngagement.update({ where: { id }, data: { status: 'SUSPENDED' } });
    await this.auditLog.record({ actorId: adminId, action: 'ENGAGEMENT_PAUSED', entityType: 'ProductEngagement', entityId: id, tenantId: e.tenantId });
    return this.getById(id);
  }

  async resume(id: string, adminId: string) {
    const e = await this.prisma.productEngagement.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Engagement not found.');
    if (e.status !== 'SUSPENDED') throw new BadRequestException('Only a suspended engagement can be resumed.');
    await this.prisma.productEngagement.update({ where: { id }, data: { status: 'ACTIVE' } });
    await this.auditLog.record({ actorId: adminId, action: 'ENGAGEMENT_RESUMED', entityType: 'ProductEngagement', entityId: id, tenantId: e.tenantId });
    return this.getById(id);
  }

  async complete(id: string, adminId: string) {
    const e = await this.prisma.productEngagement.findUnique({ where: { id }, include: { installments: true } });
    if (!e) throw new NotFoundException('Engagement not found.');
    if (e.status !== 'ACTIVE') throw new BadRequestException('Only an active engagement can be marked complete.');

    const chargeType = (e as any).chargeType;
    if (chargeType === 'INSTALLMENT') {
      const outstanding = e.installments.filter((i) => i.status !== 'PAID' && i.status !== 'WAIVED');
      if (outstanding.length > 0) {
        throw new BadRequestException(`${outstanding.length} installment(s) are still outstanding.`);
      }
    }

    await this.prisma.productEngagement.update({ where: { id }, data: { status: 'COMPLETED' } });
    await this.auditLog.record({ actorId: adminId, action: 'ENGAGEMENT_COMPLETED', entityType: 'ProductEngagement', entityId: id, tenantId: e.tenantId });
    return this.getById(id);
  }

  async checkAndAutoComplete(engagementId: string, adminId: string) {
    const e = await this.prisma.productEngagement.findUnique({ where: { id: engagementId }, include: { installments: true } });
    if (!e || e.status !== 'ACTIVE' || (e as any).chargeType !== 'INSTALLMENT') return;
    const outstanding = e.installments.filter((i) => i.status !== 'PAID' && i.status !== 'WAIVED');
    if (outstanding.length === 0) {
      await this.prisma.productEngagement.update({ where: { id: engagementId }, data: { status: 'COMPLETED' } });
      await this.auditLog.record({ actorId: adminId, action: 'ENGAGEMENT_AUTO_COMPLETED', entityType: 'ProductEngagement', entityId: engagementId, tenantId: e.tenantId });
    }
  }

  async triggerRecurring(billingPeriod: string, adminId: string) {
    const [year, month] = billingPeriod.split('-').map(Number);
    const periodStart = new Date(Date.UTC(year, month - 1, 1));
    const periodEnd = new Date(Date.UTC(year, month, 0));

    const engagements = await this.prisma.productEngagement.findMany({
      where: {
        status: 'ACTIVE',
        chargeType: 'RECURRING' as any,
        startDate: { lte: periodEnd },
      },
      include: { plan: true, tenant: true },
    });

    const results: { engagementId: string; proformaId: string | null; skipped: string | null }[] = [];
    for (const e of engagements) {
      if (e.endDate && e.endDate < periodStart) {
        results.push({ engagementId: e.id, proformaId: null, skipped: 'Engagement expired' });
        continue;
      }
      const existing = await this.prisma.proformaInvoice.findFirst({
        where: { OR: [{ engagementId: e.id }, { items: { some: { engagementId: e.id } } }], billingPeriod, status: { notIn: ['CANCELLED', 'SUPERSEDED'] } },
      });
      if (existing) {
        results.push({ engagementId: e.id, proformaId: null, skipped: `Already billed: ${existing.proformaNumber}` });
        continue;
      }
      results.push({ engagementId: e.id, proformaId: null, skipped: 'Pending — call POST /proformas with engagementId' });
    }

    return { billingPeriod, engagements: results };
  }

  private buildInstallmentAmounts(total: number, count: number, custom?: number[] | null): number[] {
    if (custom?.length) {
      if (custom.length !== count) throw new BadRequestException('Provide an amount for each installment.');
      const amounts = custom.map((value) => positiveMoney(value, 'Installment amount'));
      const sum = round2(amounts.reduce((a, b) => a + b, 0));
      if (sum !== total) {
        throw new BadRequestException(`Custom installment amounts must sum to the total (${total}).`);
      }
      return amounts;
    }
    const each = Math.floor(Math.round(total * 100) / count) / 100;
    if (each <= 0) throw new BadRequestException('Each installment must be at least 0.01.');
    const amounts = Array(count - 1).fill(each);
    amounts.push(round2(total - each * (count - 1)));
    return amounts;
  }
}
