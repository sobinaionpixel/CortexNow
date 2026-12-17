import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

interface PlanInput {
  code: string;
  name: string;
  description?: string;
  billingCycle?: string;
  defaultRate: number;
  dueDays?: number;
  sacCode?: string;
  gstRate?: number;
  isActive?: boolean;
}

const VALID_CYCLES = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'];

function blank(value?: string | null) {
  return value && value.trim() !== '' ? value.trim() : null;
}

@Injectable()
export class BillingPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list() {
    const plans = await this.prisma.billingPlan.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { rates: true, subscriptions: true } } },
    });

    return plans.map((plan) => ({
      id: plan.id,
      code: plan.code,
      name: plan.name,
      billingCycle: plan.billingCycle,
      defaultRate: plan.defaultRate,
      dueDays: plan.dueDays,
      gstRate: plan.gstRate,
      isActive: plan.isActive,
      rateCount: plan._count.rates,
      subscriptionCount: plan._count.subscriptions,
    }));
  }

  async getById(id: string) {
    const plan = await this.prisma.billingPlan.findUnique({
      where: { id },
      include: {
        rates: {
          include: { tenant: true, billingAccount: true },
          orderBy: { effectiveFrom: 'desc' },
        },
      },
    });
    if (!plan) throw new NotFoundException('Billing plan not found.');

    const today = new Date();

    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      billingCycle: plan.billingCycle,
      defaultRate: plan.defaultRate,
      currency: plan.currency,
      dueDays: plan.dueDays,
      sacCode: plan.sacCode,
      gstRate: plan.gstRate,
      isActive: plan.isActive,
      rates: plan.rates.map((rate) => ({
        id: rate.id,
        scope: rate.tenantId ? 'SCHOOL' : rate.billingAccountId ? 'BILLING_ACCOUNT' : 'PLAN_WIDE',
        scopeName: rate.tenant?.name ?? rate.billingAccount?.name ?? null,
        ratePerStudent: rate.ratePerStudent,
        effectiveFrom: rate.effectiveFrom,
        effectiveTo: rate.effectiveTo,
        status:
          rate.effectiveFrom > today
            ? 'UPCOMING'
            : rate.effectiveTo && rate.effectiveTo < today
              ? 'EXPIRED'
              : 'CURRENT',
      })),
    };
  }

  async create(input: PlanInput, adminId: string) {
    this.validate(input);

    const existing = await this.prisma.billingPlan.findUnique({ where: { code: input.code } });
    if (existing) throw new BadRequestException('A plan with this code already exists.');

    const created = await this.prisma.billingPlan.create({
      data: {
        code: input.code,
        name: input.name,
        description: blank(input.description),
        billingCycle: (input.billingCycle as any) ?? 'MONTHLY',
        defaultRate: input.defaultRate,
        dueDays: input.dueDays ?? 15,
        sacCode: blank(input.sacCode),
        gstRate: input.gstRate ?? null,
      },
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PLAN_CREATED',
      entityType: 'BillingPlan',
      entityId: created.id,
      after: { code: created.code, defaultRate: input.defaultRate, gstRate: input.gstRate ?? null },
    });

    return created;
  }

  async update(id: string, input: PlanInput, adminId: string) {
    this.validate(input);

    const plan = await this.prisma.billingPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Billing plan not found.');

    if (input.code !== plan.code) {
      const codeTaken = await this.prisma.billingPlan.findUnique({ where: { code: input.code } });
      if (codeTaken) throw new BadRequestException('A plan with this code already exists.');
    }

    const updated = await this.prisma.billingPlan.update({
      where: { id },
      data: {
        code: input.code,
        name: input.name,
        description: blank(input.description),
        billingCycle: (input.billingCycle as any) ?? plan.billingCycle,
        defaultRate: input.defaultRate,
        dueDays: input.dueDays ?? plan.dueDays,
        sacCode: blank(input.sacCode),
        gstRate: input.gstRate ?? null,
        isActive: input.isActive ?? plan.isActive,
      },
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PLAN_UPDATED',
      entityType: 'BillingPlan',
      entityId: id,
      before: { defaultRate: Number(plan.defaultRate), gstRate: plan.gstRate === null ? null : Number(plan.gstRate) },
      after: { defaultRate: input.defaultRate, gstRate: input.gstRate ?? null },
    });

    return updated;
  }

  async delete(id: string, adminId: string) {
    const plan = await this.prisma.billingPlan.findUnique({ where: { id }, include: { _count: { select: { subscriptions: true } } } });
    if (!plan) throw new NotFoundException('Billing plan not found.');
    if (plan._count.subscriptions > 0) throw new BadRequestException('Cannot delete a plan that has active subscriptions.');
    await this.prisma.billingPlan.delete({ where: { id } });
    await this.auditLog.record({ actorId: adminId, action: 'PLAN_DELETED', entityType: 'BillingPlan', entityId: id, before: plan });
  }

  private validate(input: PlanInput) {
    if (!input.code?.trim()) throw new BadRequestException('Plan code is required.');
    if (!input.name?.trim()) throw new BadRequestException('Plan name is required.');
    if (input.defaultRate === undefined || Number(input.defaultRate) <= 0) {
      throw new BadRequestException('Default rate per student must be greater than zero.');
    }
    const { gstRate, dueDays } = input;
    if (gstRate !== undefined && gstRate !== null && !(Number(gstRate) >= 0 && Number(gstRate) <= 100)) {
      throw new BadRequestException('GST rate must be between 0 and 100.');
    }
    if (dueDays !== undefined && dueDays !== null && !(Number.isInteger(dueDays) && dueDays >= 0)) {
      throw new BadRequestException('Due days must be a whole number of zero or more.');
    }
    if (input.billingCycle && !VALID_CYCLES.includes(input.billingCycle)) {
      throw new BadRequestException('Billing cycle must be MONTHLY, QUARTERLY, HALF_YEARLY or ANNUAL.');
    }
  }
}
