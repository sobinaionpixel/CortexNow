import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

import { subscriptionFields, type BasePlanInput } from '../subscription-plans/subscription-plans.service.js';

interface PlanInput {
  basePlan?: BasePlanInput;
  code: string;
  name: string;
  description?: string;
  catalogGroup?: string;
  categoryLabel?: string;
  sacCode?: string;
  isActive?: boolean;
}

const VALID_GROUPS = ['PRODUCT', 'SERVICE'];

function blank(value?: string | null) {
  return value && value.trim() !== '' ? value.trim() : null;
}

function groupFromInput(value?: string) {
  return VALID_GROUPS.includes(value ?? '') ? (value as any) : 'SERVICE';
}

@Injectable()
export class BillingPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(catalogGroup?: string, _chargeType?: string, isActive?: boolean) {
    const where: Record<string, unknown> = {};
    if (VALID_GROUPS.includes(catalogGroup ?? '')) {
      where.catalogGroup = catalogGroup;
    } else {
      // Always exclude legacy RECURRING_OFFERING — now replaced by SubscriptionPlan
      where.catalogGroup = { in: VALID_GROUPS };
    }
    if (isActive !== undefined) where.isActive = isActive;

    const plans = await this.prisma.billingPlan.findMany({
      where: Object.keys(where).length ? where : undefined,
      orderBy: [{ catalogGroup: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { subscriptions: true, subscriptionPlans: true, engagements: true } } },
    });

    return plans.map((plan) => ({
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      catalogGroup: plan.catalogGroup,
      categoryLabel: plan.categoryLabel ?? null,
      sacCode: plan.sacCode ?? null,
      isActive: plan.isActive,
      subscriptionCount: plan._count.subscriptions,
      subscriptionPlanCount: plan._count.subscriptionPlans,
      engagementCount: (plan._count as any).engagements ?? 0,
    }));
  }

  async getById(id: string) {
    const plan = await this.prisma.billingPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException('Item not found.');

    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      catalogGroup: plan.catalogGroup,
      categoryLabel: plan.categoryLabel ?? null,
      sacCode: plan.sacCode ?? null,
      isActive: plan.isActive,
    };
  }

  async create(input: PlanInput, adminId: string) {
    this.validate(input);
    const catalogGroup = groupFromInput(input.catalogGroup);

    const existing = await this.prisma.billingPlan.findUnique({ where: { code: input.code } });
    if (existing) throw new BadRequestException('An item with this code already exists.');

    const created = await this.prisma.billingPlan.create({
      data: {
        code: input.code.trim(),
        name: input.name.trim(),
        description: blank(input.description),
        catalogGroup,
        categoryLabel: blank(input.categoryLabel),
        sacCode: blank(input.sacCode),
        ...(input.basePlan ? {
          subscriptionPlans: { create: subscriptionFields({
            ...input.basePlan,
            name: input.basePlan.name?.trim() || `${input.name.trim()} base plan`,
            isDefault: true,
            isActive: true,
          }) },
        } : {}),
      },
      include: { subscriptionPlans: true },
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PLAN_CREATED',
      entityType: 'BillingPlan',
      entityId: created.id,
      after: { code: created.code, catalogGroup },
    });

    const [base] = created.subscriptionPlans;
    if (base) await this.auditLog.record({
      actorId: adminId, action: 'SUBSCRIPTION_PLAN_CREATED', entityType: 'SubscriptionPlan',
      entityId: base.id, after: { name: base.name, planId: created.id },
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

    const catalogGroup = groupFromInput(input.catalogGroup ?? plan.catalogGroup);

    const updated = await this.prisma.billingPlan.update({
      where: { id },
      data: {
        code: input.code.trim(),
        name: input.name.trim(),
        description: blank(input.description),
        catalogGroup,
        categoryLabel: blank(input.categoryLabel),
        sacCode: blank(input.sacCode),
        isActive: input.isActive ?? plan.isActive,
      } as any,
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PLAN_UPDATED',
      entityType: 'BillingPlan',
      entityId: id,
      after: { catalogGroup },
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
    if (!input.code?.trim()) throw new BadRequestException('Code is required.');
    if (!input.name?.trim()) throw new BadRequestException('Name is required.');
    if (input.catalogGroup && !VALID_GROUPS.includes(input.catalogGroup)) {
      throw new BadRequestException('Catalog group is invalid.');
    }
  }
}
