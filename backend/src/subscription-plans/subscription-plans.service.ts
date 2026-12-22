import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { BillingCycle } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

const VALID_CYCLES = ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM'];
const VALID_BASES = ['ONE_TIME', 'INSTALLMENT', 'FIXED_AMOUNT', 'PER_UNIT', 'PER_SERVICE'];

export interface PlanInput {
  planId: string;
  name: string;
  description?: string;
  pricingBasis?: string;
  billingCycle: string;
  customIntervalMonths?: number;
  installmentCount?: number;
  baseRate: number;
  gstRate?: number;
  dueDays?: number;
  defaultPaymentSchedule?: unknown;
  isDefault?: boolean;
  isActive?: boolean;
}

@Injectable()
export class SubscriptionPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async listByPlan(planId: string) {
    const plan = await this.prisma.billingPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Product/service not found.');

    const rows = await this.prisma.subscriptionPlan.findMany({
      where: { planId },
      orderBy: [{ createdAt: 'desc' }, { isDefault: 'desc' }, { name: 'asc' }],
    });

    return rows.map(this.format);
  }

  async listAll(isActive?: boolean) {
    const rows = await this.prisma.subscriptionPlan.findMany({
      where: isActive !== undefined ? { isActive } : undefined,
      include: { plan: { select: { id: true, name: true, code: true, catalogGroup: true } } },
      orderBy: [{ createdAt: 'desc' }, { isDefault: 'desc' }, { name: 'asc' }],
    });

    return rows.map((r) => ({
      ...this.format(r),
      plan: r.plan,
    }));
  }

  async getById(id: string) {
    const row = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      include: { plan: { select: { id: true, name: true, code: true, catalogGroup: true } } },
    });
    if (!row) throw new NotFoundException('Subscription plan not found.');
    return { ...this.format(row), plan: row.plan };
  }

  async getDefault(planId: string) {
    const row = await this.prisma.subscriptionPlan.findFirst({
      where: { planId, isDefault: true, isActive: true },
    });
    return row ? this.format(row) : null;
  }

  async create(input: PlanInput, adminId: string) {
    this.validate(input);

    const parentPlan = await this.prisma.billingPlan.findUnique({ where: { id: input.planId } });
    if (!parentPlan) throw new NotFoundException('Product/service not found.');

    if (input.isDefault) {
      await this.clearDefault(input.planId);
    }

    const created = await this.prisma.subscriptionPlan.create({
      data: { planId: input.planId, ...subscriptionFields(input) },
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'SUBSCRIPTION_PLAN_CREATED',
      entityType: 'SubscriptionPlan',
      entityId: created.id,
      after: { name: created.name, planId: created.planId },
    });

    return this.format(created);
  }

  async update(id: string, input: Partial<PlanInput>, adminId: string) {
    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Subscription plan not found.');

    const merged = {
      planId: existing.planId,
      name: input.name ?? existing.name,
      description: input.description !== undefined ? input.description : existing.description,
      pricingBasis: input.pricingBasis ?? existing.pricingBasis,
      billingCycle: input.billingCycle ?? existing.billingCycle,
      customIntervalMonths: input.customIntervalMonths !== undefined ? input.customIntervalMonths : existing.customIntervalMonths,
      installmentCount: input.installmentCount !== undefined ? input.installmentCount : existing.installmentCount,
      baseRate: input.baseRate ?? Number(existing.baseRate),
      gstRate: input.gstRate !== undefined ? input.gstRate : (existing.gstRate ? Number(existing.gstRate) : undefined),
      dueDays: input.dueDays ?? existing.dueDays,
      defaultPaymentSchedule: input.defaultPaymentSchedule !== undefined ? input.defaultPaymentSchedule : existing.defaultPaymentSchedule,
      isDefault: input.isDefault !== undefined ? input.isDefault : existing.isDefault,
      isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
    };
    this.validate(merged as PlanInput);

    if (merged.isDefault && !existing.isDefault) {
      await this.clearDefault(existing.planId, id);
    }

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        name: merged.name.trim(),
        description: merged.description?.trim() || null,
        pricingBasis: merged.pricingBasis,
        billingCycle: merged.billingCycle as any,
        customIntervalMonths: merged.billingCycle === 'CUSTOM' ? (merged.customIntervalMonths ?? null) : null,
        installmentCount: merged.pricingBasis === 'INSTALLMENT' ? merged.installmentCount : null,
        baseRate: merged.baseRate,
        gstRate: merged.gstRate ?? null,
        dueDays: merged.dueDays,
        defaultPaymentSchedule: merged.defaultPaymentSchedule as any,
        isDefault: merged.isDefault,
        isActive: merged.isActive,
      },
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'SUBSCRIPTION_PLAN_UPDATED',
      entityType: 'SubscriptionPlan',
      entityId: id,
      after: { name: updated.name },
    });

    return this.format(updated);
  }

  async delete(id: string, adminId: string) {
    const existing = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      include: { _count: { select: { engagements: true } } },
    });
    if (!existing) throw new NotFoundException('Subscription plan not found.');
    if (existing._count.engagements > 0) {
      throw new BadRequestException('Cannot delete a plan that has active customer agreements.');
    }

    await this.prisma.subscriptionPlan.delete({ where: { id } });
    await this.auditLog.record({
      actorId: adminId,
      action: 'SUBSCRIPTION_PLAN_DELETED',
      entityType: 'SubscriptionPlan',
      entityId: id,
      before: { name: existing.name },
    });
  }

  private async clearDefault(planId: string, excludeId?: string) {
    await this.prisma.subscriptionPlan.updateMany({
      where: { planId, isDefault: true, id: excludeId ? { not: excludeId } : undefined },
      data: { isDefault: false },
    });
  }

  private format(r: {
    id: string; planId: string; name: string; description: string | null;
    pricingBasis: string; billingCycle: string; customIntervalMonths: number | null; installmentCount: number | null;
    baseRate: any; gstRate: any; dueDays: number; isDefault: boolean; isActive: boolean;
    createdAt: Date; updatedAt: Date; defaultPaymentSchedule: unknown;
  }) {
    return {
      id: r.id,
      planId: r.planId,
      name: r.name,
      description: r.description,
      pricingBasis: r.pricingBasis,
      billingCycle: r.billingCycle,
      customIntervalMonths: r.customIntervalMonths,
      installmentCount: r.installmentCount,
      baseRate: Number(r.baseRate),
      gstRate: r.gstRate != null ? Number(r.gstRate) : null,
      dueDays: r.dueDays,
      defaultPaymentSchedule: r.defaultPaymentSchedule,
      isDefault: r.isDefault,
      isActive: r.isActive,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  private validate(input: PlanInput) {
    if (!input.planId) throw new BadRequestException('Product/service is required.');
    validateTerms(input);
  }
}

export type BasePlanInput = Omit<PlanInput, 'planId' | 'name'> & { name?: string };

function validateTerms(input: BasePlanInput) {
  if (!input.name?.trim()) throw new BadRequestException('Name is required.');
  if (!VALID_CYCLES.includes(input.billingCycle)) throw new BadRequestException('Invalid billing cycle.');
  if (input.pricingBasis && !VALID_BASES.includes(input.pricingBasis)) throw new BadRequestException('Invalid pricing basis.');
  if (!Number.isFinite(input.baseRate) || input.baseRate <= 0) throw new BadRequestException('Base rate must be greater than zero.');
  if (input.dueDays != null && (!Number.isInteger(input.dueDays) || input.dueDays < 0)) {
    throw new BadRequestException('Due days must be a whole number of zero or more.');
  }
  if (input.gstRate != null && (!Number.isFinite(input.gstRate) || input.gstRate < 0 || input.gstRate > 100)) {
    throw new BadRequestException('GST rate must be between 0 and 100.');
  }
  if (input.billingCycle === 'CUSTOM' && (!input.customIntervalMonths || input.customIntervalMonths < 1)) {
    throw new BadRequestException('Custom interval months is required for CUSTOM billing cycle.');
  }
  if (input.pricingBasis === 'INSTALLMENT') {
    const count = Number(input.installmentCount);
    if (!Number.isInteger(count) || count < 2 || count > 120) {
      throw new BadRequestException('Number of installments must be between 2 and 120.');
    }
  }
}

export function subscriptionFields(input: BasePlanInput) {
  validateTerms(input);
  return {
    name: input.name?.trim() || '',
    description: input.description?.trim() || null,
    pricingBasis: input.pricingBasis ?? 'ONE_TIME',
    billingCycle: input.billingCycle as BillingCycle,
    customIntervalMonths: input.billingCycle === 'CUSTOM' ? (input.customIntervalMonths ?? null) : null,
    installmentCount: input.pricingBasis === 'INSTALLMENT' ? Number(input.installmentCount) : null,
    baseRate: input.baseRate,
    gstRate: input.gstRate ?? null,
    dueDays: input.dueDays ?? 15,
    defaultPaymentSchedule: input.defaultPaymentSchedule ?? undefined,
    isDefault: input.isDefault ?? false,
    isActive: input.isActive ?? true,
  };
}
