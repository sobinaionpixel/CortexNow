import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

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
  constructor(private readonly prisma: PrismaService) {}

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

  async create(input: PlanInput) {
    this.validate(input);

    const existing = await this.prisma.billingPlan.findUnique({ where: { code: input.code } });
    if (existing) throw new BadRequestException('A plan with this code already exists.');

    return this.prisma.billingPlan.create({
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
  }

  async update(id: string, input: PlanInput) {
    this.validate(input);

    const plan = await this.prisma.billingPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Billing plan not found.');

    if (input.code !== plan.code) {
      const codeTaken = await this.prisma.billingPlan.findUnique({ where: { code: input.code } });
      if (codeTaken) throw new BadRequestException('A plan with this code already exists.');
    }

    return this.prisma.billingPlan.update({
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
  }

  private validate(input: PlanInput) {
    if (!input.code?.trim()) throw new BadRequestException('Plan code is required.');
    if (!input.name?.trim()) throw new BadRequestException('Plan name is required.');
    if (input.defaultRate === undefined || Number(input.defaultRate) <= 0) {
      throw new BadRequestException('Default rate per student must be greater than zero.');
    }
    if (input.billingCycle && !VALID_CYCLES.includes(input.billingCycle)) {
      throw new BadRequestException('Billing cycle must be MONTHLY, QUARTERLY, HALF_YEARLY or ANNUAL.');
    }
  }
}
