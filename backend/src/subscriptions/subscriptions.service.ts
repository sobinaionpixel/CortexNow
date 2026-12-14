import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { BillingCycle, CountChangeScope } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

interface CountChangeInput {
  newCount: number;
  reason: string;
  appliesTo?: CountChangeScope;
}

interface CreateSubscriptionInput {
  tenantId: string;
  planId: string;
  agreementReference?: string;
  agreementStart: string;
  agreementEnd: string;
  billingCycle?: BillingCycle;
  agreedStudentCount: number;
  ratePerStudent?: number;
  notes?: string;
}

function currentBillingPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async create(input: CreateSubscriptionInput) {
    if (!input.tenantId) throw new BadRequestException('Select a school.');
    if (!input.planId) throw new BadRequestException('Select a billing plan.');
    if (!input.agreementStart || !input.agreementEnd) {
      throw new BadRequestException('Agreement start and end dates are required.');
    }
    if (!Number.isInteger(input.agreedStudentCount) || input.agreedStudentCount <= 0) {
      throw new BadRequestException('Agreed student count must be a whole number greater than zero.');
    }

    const tenant = await this.prisma.tenant.findUnique({ where: { id: input.tenantId } });
    if (!tenant) throw new NotFoundException('School not found.');

    const plan = await this.prisma.billingPlan.findUnique({ where: { id: input.planId } });
    if (!plan) throw new NotFoundException('Billing plan not found.');

    const existingActive = await this.prisma.subscription.findFirst({
      where: { tenantId: input.tenantId, status: 'ACTIVE' },
    });
    if (existingActive) {
      throw new BadRequestException('This school already has an active subscription.');
    }

    const ratePerStudent = input.ratePerStudent && input.ratePerStudent > 0 ? input.ratePerStudent : Number(plan.defaultRate);

    const subscription = await this.prisma.subscription.create({
      data: {
        tenantId: input.tenantId,
        planId: input.planId,
        agreementReference: input.agreementReference?.trim() || null,
        agreementStart: new Date(input.agreementStart),
        agreementEnd: new Date(input.agreementEnd),
        billingCycle: input.billingCycle ?? plan.billingCycle,
        agreedStudentCount: input.agreedStudentCount,
        currentStudentCount: input.agreedStudentCount,
        ratePerStudent,
        status: 'ACTIVE',
        notes: input.notes?.trim() || null,
      },
    });

    return this.getById(subscription.id);
  }

  async list() {
    const subscriptions = await this.prisma.subscription.findMany({
      include: { tenant: true, plan: true },
      orderBy: { tenant: { name: 'asc' } },
    });

    return subscriptions.map((sub) => ({
      id: sub.id,
      tenantId: sub.tenantId,
      schoolName: sub.tenant.name,
      schoolCode: sub.tenant.code,
      planName: sub.plan.name,
      billingCycle: sub.billingCycle,
      status: sub.status,
      agreedStudentCount: sub.agreedStudentCount,
      currentStudentCount: sub.currentStudentCount,
      ratePerStudent: sub.ratePerStudent,
      currentAmount: Number(sub.currentStudentCount) * Number(sub.ratePerStudent),
      agreementStart: sub.agreementStart,
      agreementEnd: sub.agreementEnd,
    }));
  }

  async getById(id: string) {
    const sub = await this.prisma.subscription.findUnique({
      where: { id },
      include: {
        tenant: true,
        plan: true,
        countChanges: { include: { changedBy: true }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!sub) throw new NotFoundException('Subscription not found.');

    return {
      id: sub.id,
      tenantId: sub.tenantId,
      schoolName: sub.tenant.name,
      schoolCode: sub.tenant.code,
      planName: sub.plan.name,
      billingCycle: sub.billingCycle,
      status: sub.status,
      agreementStart: sub.agreementStart,
      agreementEnd: sub.agreementEnd,
      agreedStudentCount: sub.agreedStudentCount,
      currentStudentCount: sub.currentStudentCount,
      ratePerStudent: sub.ratePerStudent,
      currentAmount: Number(sub.currentStudentCount) * Number(sub.ratePerStudent),
      countChanges: sub.countChanges.map((c) => ({
        id: c.id,
        previousCount: c.previousCount,
        newCount: c.newCount,
        difference: c.newCount - c.previousCount,
        reason: c.reason,
        appliesTo: c.appliesTo,
        billingPeriod: c.billingPeriod,
        status: c.status,
        changedBy: c.changedBy.name,
        createdAt: c.createdAt,
      })),
    };
  }

  async recordCountChange(subscriptionId: string, input: CountChangeInput, changedById: string) {
    if (!Number.isInteger(input.newCount) || input.newCount < 0) {
      throw new BadRequestException('Revised student count must be a non-negative whole number.');
    }
    if (!input.reason?.trim()) {
      throw new BadRequestException('A reason is required for every count change.');
    }

    const subscription = await this.prisma.subscription.findUnique({ where: { id: subscriptionId } });
    if (!subscription) throw new NotFoundException('Subscription not found.');

    const appliesTo = input.appliesTo ?? 'THIS_PERIOD';

    await this.prisma.subscriptionCountChange.create({
      data: {
        subscriptionId,
        billingPeriod: appliesTo === 'THIS_PERIOD' ? currentBillingPeriod() : null,
        appliesTo,
        previousCount: subscription.currentStudentCount,
        newCount: input.newCount,
        reason: input.reason.trim(),
        changedById,
        status: 'PENDING',
      },
    });

    return this.getById(subscriptionId);
  }

  async decideCountChange(changeId: string, decision: 'APPROVED' | 'REJECTED', decidedById: string, note?: string) {
    const change = await this.prisma.subscriptionCountChange.findUnique({ where: { id: changeId } });
    if (!change) throw new NotFoundException('Count change not found.');
    if (change.status !== 'PENDING') {
      throw new BadRequestException('This change has already been decided.');
    }

    if (decision === 'APPROVED') {
      await this.prisma.$transaction([
        this.prisma.subscriptionCountChange.update({
          where: { id: changeId },
          data: { status: 'APPROVED', decidedById, decidedAt: new Date(), decisionNote: note?.trim() || null },
        }),
        this.prisma.subscription.update({
          where: { id: change.subscriptionId },
          data: { currentStudentCount: change.newCount },
        }),
      ]);
    } else {
      await this.prisma.subscriptionCountChange.update({
        where: { id: changeId },
        data: { status: 'REJECTED', decidedById, decidedAt: new Date(), decisionNote: note?.trim() || null },
      });
    }

    const subscription = await this.prisma.subscription.findUnique({ where: { id: change.subscriptionId } });
    await this.auditLog.record({
      actorId: decidedById,
      action: decision === 'APPROVED' ? 'STUDENT_COUNT_CHANGED' : 'STUDENT_COUNT_CHANGE_REJECTED',
      entityType: 'SubscriptionCountChange',
      entityId: changeId,
      tenantId: subscription?.tenantId ?? null,
      before: { count: change.previousCount },
      after: { count: change.newCount },
      reason: note?.trim() || null,
    });

    return this.listCountChanges();
  }

  async listCountChanges() {
    const changes = await this.prisma.subscriptionCountChange.findMany({
      include: { subscription: { include: { tenant: true, plan: true } }, changedBy: true, decidedBy: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return changes.map((c) => ({
      id: c.id,
      subscriptionId: c.subscriptionId,
      schoolName: c.subscription.tenant.name,
      schoolCode: c.subscription.tenant.code,
      planName: c.subscription.plan.name,
      previousCount: c.previousCount,
      newCount: c.newCount,
      difference: c.newCount - c.previousCount,
      ratePerStudent: c.subscription.ratePerStudent,
      previousAmount: c.previousCount * Number(c.subscription.ratePerStudent),
      newAmount: c.newCount * Number(c.subscription.ratePerStudent),
      reason: c.reason,
      appliesTo: c.appliesTo,
      billingPeriod: c.billingPeriod,
      status: c.status,
      changedBy: c.changedBy.name,
      decidedBy: c.decidedBy?.name ?? null,
      decidedAt: c.decidedAt,
      decisionNote: c.decisionNote,
      createdAt: c.createdAt,
    }));
  }
}
