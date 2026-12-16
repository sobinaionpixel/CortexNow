import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

interface PlanInput {
  code: string;
  name: string;
  description?: string;
  catalogGroup?: string;
  sellType?: string;
  categoryLabel?: string;
  pricingBasis?: string;
  chargeType?: string;
  billingCycle?: string;
  customIntervalMonths?: number | null;
  defaultRate: number;
  dueDays?: number;
  sacCode?: string;
  gstRate?: number;
  isActive?: boolean;
}

const VALID_CYCLES = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM'];
const VALID_GROUPS = ['PRODUCT', 'SERVICE', 'RECURRING_OFFERING'];
const VALID_CHARGE_TYPES = ['ONE_TIME', 'RECURRING'];
const VALID_PRICING_BASES = ['FIXED_AMOUNT', 'PER_STUDENT', 'PER_UNIT', 'PER_SERVICE', 'OTHER'];

function blank(value?: string | null) {
  return value && value.trim() !== '' ? value.trim() : null;
}

function groupFromInput(value?: string) {
  return VALID_GROUPS.includes(value ?? '') ? (value as any) : 'SERVICE';
}

function chargeFromInput(value?: string, group?: string) {
  if (VALID_CHARGE_TYPES.includes(value ?? '')) return value as any;
  return group === 'RECURRING_OFFERING' ? 'RECURRING' : 'ONE_TIME';
}

function cycleFromInput(value?: string) {
  return VALID_CYCLES.includes(value ?? '') ? (value as any) : 'MONTHLY';
}

function intervalMonths(input: PlanInput, chargeType: string, billingCycle: string) {
  if (chargeType !== 'RECURRING') return null;
  if (billingCycle === 'CUSTOM') {
    const n = Number(input.customIntervalMonths);
    if (!Number.isInteger(n) || n <= 0 || n > 120) {
      throw new BadRequestException('Custom billing interval must be a whole number of months (1-120).');
    }
    return n;
  }
  return null;
}

@Injectable()
export class BillingPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(catalogGroup?: string) {
    const where = VALID_GROUPS.includes(catalogGroup ?? '')
      ? { catalogGroup: catalogGroup as any }
      : undefined;
    const plans = await this.prisma.billingPlan.findMany({
      where,
      orderBy: [{ catalogGroup: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { rates: true, subscriptions: true } } },
    });

    return plans.map((plan) => ({
      id: plan.id,
      code: plan.code,
      name: plan.name,
      catalogGroup: (plan as any).catalogGroup ?? 'SERVICE',
      sellType: (plan as any).sellType ?? null,
      categoryLabel: (plan as any).categoryLabel ?? null,
      pricingBasis: (plan as any).pricingBasis ?? 'FIXED_AMOUNT',
      chargeType: (plan as any).chargeType ?? 'RECURRING',
      billingCycle: plan.billingCycle,
      customIntervalMonths: (plan as any).customIntervalMonths ?? null,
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
    if (!plan) throw new NotFoundException('Item not found.');

    const today = new Date();

    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      catalogGroup: (plan as any).catalogGroup ?? 'SERVICE',
      sellType: (plan as any).sellType ?? null,
      categoryLabel: (plan as any).categoryLabel ?? null,
      pricingBasis: (plan as any).pricingBasis ?? 'FIXED_AMOUNT',
      chargeType: (plan as any).chargeType ?? 'RECURRING',
      billingCycle: plan.billingCycle,
      customIntervalMonths: (plan as any).customIntervalMonths ?? null,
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
    const catalogGroup = groupFromInput(input.catalogGroup);
    const chargeType = chargeFromInput(input.chargeType, catalogGroup);
    const billingCycle = chargeType === 'ONE_TIME' ? 'MONTHLY' : cycleFromInput(input.billingCycle);

    const existing = await this.prisma.billingPlan.findUnique({ where: { code: input.code } });
    if (existing) throw new BadRequestException('An item with this code already exists.');

    const created = await this.prisma.billingPlan.create({
      data: {
        code: input.code.trim(),
        name: input.name.trim(),
        description: blank(input.description),
        catalogGroup,
        sellType: blank(input.sellType),
        categoryLabel: blank(input.categoryLabel),
        pricingBasis: input.pricingBasis ?? 'FIXED_AMOUNT',
        chargeType,
        billingCycle,
        customIntervalMonths: intervalMonths(input, chargeType, billingCycle),
        defaultRate: input.defaultRate,
        dueDays: input.dueDays ?? 15,
        sacCode: blank(input.sacCode),
        gstRate: input.gstRate ?? null,
      } as any,
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PLAN_CREATED',
      entityType: 'BillingPlan',
      entityId: created.id,
      after: { code: created.code, catalogGroup, chargeType, defaultRate: input.defaultRate },
    });

    return created;
  }

  async update(id: string, input: PlanInput, adminId: string) {
    this.validate(input);

    const plan = await this.prisma.billingPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Item not found.');

    if (input.code.trim() !== plan.code) {
      const codeTaken = await this.prisma.billingPlan.findUnique({ where: { code: input.code.trim() } });
      if (codeTaken) throw new BadRequestException('An item with this code already exists.');
    }

    const catalogGroup = groupFromInput(input.catalogGroup ?? (plan as any).catalogGroup);
    const chargeType = chargeFromInput(input.chargeType ?? (plan as any).chargeType, catalogGroup);
    const billingCycle = chargeType === 'ONE_TIME' ? 'MONTHLY' : cycleFromInput(input.billingCycle ?? (plan.billingCycle as any));

    const updated = await this.prisma.billingPlan.update({
      where: { id },
      data: {
        code: input.code.trim(),
        name: input.name.trim(),
        description: blank(input.description),
        catalogGroup,
        sellType: blank(input.sellType),
        categoryLabel: blank(input.categoryLabel),
        pricingBasis: input.pricingBasis ?? (plan as any).pricingBasis ?? 'FIXED_AMOUNT',
        chargeType,
        billingCycle,
        customIntervalMonths: intervalMonths(input, chargeType, billingCycle),
        defaultRate: input.defaultRate,
        dueDays: input.dueDays ?? plan.dueDays,
        sacCode: blank(input.sacCode),
        gstRate: input.gstRate ?? null,
        isActive: input.isActive ?? plan.isActive,
      } as any,
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PLAN_UPDATED',
      entityType: 'BillingPlan',
      entityId: id,
      before: { defaultRate: Number(plan.defaultRate), gstRate: plan.gstRate === null ? null : Number(plan.gstRate) },
      after: { defaultRate: input.defaultRate, gstRate: input.gstRate ?? null, catalogGroup, chargeType },
    });

    return updated;
  }

  private validate(input: PlanInput) {
    if (!input.code?.trim()) throw new BadRequestException('Code is required.');
    if (!input.name?.trim()) throw new BadRequestException('Name is required.');
    if (input.defaultRate === undefined || Number(input.defaultRate) <= 0) {
      throw new BadRequestException('Price must be greater than zero.');
    }
    const { gstRate, dueDays } = input;
    if (gstRate !== undefined && gstRate !== null && !(Number(gstRate) >= 0 && Number(gstRate) <= 100)) {
      throw new BadRequestException('GST rate must be between 0 and 100.');
    }
    if (dueDays !== undefined && dueDays !== null && !(Number.isInteger(dueDays) && dueDays >= 0)) {
      throw new BadRequestException('Due days must be a whole number of zero or more.');
    }
    if (input.billingCycle && !VALID_CYCLES.includes(input.billingCycle)) {
      throw new BadRequestException('Billing cycle is invalid.');
    }
    if (input.catalogGroup && !VALID_GROUPS.includes(input.catalogGroup)) {
      throw new BadRequestException('Catalog group is invalid.');
    }
    if (input.chargeType && !VALID_CHARGE_TYPES.includes(input.chargeType)) {
      throw new BadRequestException('Charge type is invalid.');
    }
    if (input.pricingBasis && !VALID_PRICING_BASES.includes(input.pricingBasis)) {
      throw new BadRequestException('Pricing basis is invalid.');
    }
    if (input.chargeType === 'ONE_TIME' && input.billingCycle && input.billingCycle !== 'MONTHLY') {
      throw new BadRequestException('One-time items cannot have a recurring billing cycle.');
    }
  }
}
