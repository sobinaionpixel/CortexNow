import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { BillingCycle, CountChangeScope } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import {
  calendarDate,
  isBillingPeriod,
  isUniqueViolation,
  optionalText,
  positiveMoney,
} from '../common/validation.js';

interface CountChangeInput {
  newCount: number;
  reason: string;
  appliesTo?: CountChangeScope;
  billingPeriod?: string;
}

const MAX_STUDENTS = 10_000_000;

interface CreateSubscriptionInput {
  tenantId: string;
  planId: string;
  agreementReference?: string;
  agreementStart: string;
  agreementEnd: string;
  billingCycle?: BillingCycle;
  customIntervalMonths?: number | null;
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

  async create(input: CreateSubscriptionInput, adminId: string) {
    if (!input.tenantId) throw new BadRequestException('Select a school.');
    if (!input.planId) throw new BadRequestException('Select a billing plan.');
    if (!input.agreementStart || !input.agreementEnd) {
      throw new BadRequestException('Agreement start and end dates are required.');
    }
    if (
      !Number.isInteger(input.agreedStudentCount) ||
      input.agreedStudentCount <= 0 ||
      input.agreedStudentCount > MAX_STUDENTS
    ) {
      throw new BadRequestException('Agreed user count must be a whole number greater than zero.');
    }
    const agreementStart = calendarDate(input.agreementStart, 'Agreement start');
    const agreementEnd = calendarDate(input.agreementEnd, 'Agreement end');
    if (agreementEnd <= agreementStart) {
      throw new BadRequestException('Agreement end must be after the agreement start.');
    }

    const tenant = await this.prisma.tenant.findUnique({ where: { id: input.tenantId } });
    if (!tenant) throw new NotFoundException('School not found.');

    const plan = await this.prisma.billingPlan.findUnique({ where: { id: input.planId } });
    if (!plan) throw new NotFoundException('Billing plan not found.');
    if (!plan.isActive) {
      throw new BadRequestException('This billing plan is inactive and cannot be used for new subscriptions.');
    }
    if (plan.catalogGroup !== 'RECURRING_OFFERING') {
      throw new BadRequestException('Only Recurring Offering plans can be used for school subscriptions.');
    }

    const existingActive = await this.prisma.subscription.findFirst({
      where: { tenantId: input.tenantId, status: 'ACTIVE' },
    });
    if (existingActive) {
      throw new BadRequestException('This school already has an active subscription.');
    }

    if (!input.ratePerStudent || Number(input.ratePerStudent) <= 0) {
      throw new BadRequestException('Rate per user is required and must be greater than zero.');
    }
    const ratePerStudent = positiveMoney(input.ratePerStudent, 'Rate per user');

    const subscription = await this.prisma.subscription
      .create({
      data: {
        // Unique while active: blocks two simultaneous requests creating two subscriptions.
        activeKey: input.tenantId,
        tenantId: input.tenantId,
        planId: input.planId,
        agreementReference: input.agreementReference?.trim() || null,
        agreementStart,
        agreementEnd,
        billingCycle: input.billingCycle ?? 'MONTHLY',
        customIntervalMonths: input.customIntervalMonths ?? null,
        agreedStudentCount: input.agreedStudentCount,
        currentStudentCount: input.agreedStudentCount,
        ratePerStudent,
        status: 'ACTIVE',
        notes: input.notes?.trim() || null,
      },
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) {
          throw new BadRequestException('This school already has an active subscription.');
        }
        throw error;
      });

    await this.auditLog.record({
      actorId: adminId,
      action: 'SUBSCRIPTION_CREATED',
      entityType: 'Subscription',
      entityId: subscription.id,
      tenantId: tenant.id,
      after: { agreedStudentCount: input.agreedStudentCount, ratePerStudent },
    });

    return this.getById(subscription.id);
  }

  // Only recurring per-unit agreements bill from a changeable user count.
  private async countEngagements(id?: string) {
    const rows = await this.prisma.productEngagement.findMany({
      where: { id, tenantId: { not: null }, chargeType: 'RECURRING', pricingBasis: 'PER_UNIT' },
      include: {
        tenant: true, plan: true,
        countChanges: {
          orderBy: { createdAt: 'desc' },
          include: { changedBy: true, decidedBy: true },
        },
      },
    });
    return rows.map((e) => ({
      ...e, tenant: e.tenant!, tenantId: e.tenantId!,
      agreedStudentCount: e.countChanges.find((change) => change.status === 'APPROVED')?.previousCount ?? e.quantity,
      currentStudentCount: e.countChanges.find((change) => change.status === 'APPROVED')?.newCount ?? e.quantity,
      ratePerStudent: e.agreedRate,
      agreementStart: e.startDate, agreementEnd: e.endDate,
    }));
  }

  async list() {
    const subscriptions = await this.prisma.subscription.findMany({
      include: {
        tenant: true,
        plan: true,
        countChanges: { orderBy: { createdAt: 'desc' }, select: { previousCount: true, newCount: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return [...subscriptions, ...await this.countEngagements()].map((sub) => ({
      id: sub.id,
      tenantId: sub.tenantId,
      schoolName: sub.tenant.name,
      schoolCode: sub.tenant.code,
      planName: sub.plan.name,
      billingCycle: sub.billingCycle,
      status: sub.status,
      agreedStudentCount: sub.countChanges?.find((change) => change.status === 'APPROVED')?.previousCount ?? sub.agreedStudentCount,
      currentStudentCount:
        sub.countChanges?.find((change) => change.status === 'APPROVED')?.newCount ?? sub.currentStudentCount,
      ratePerStudent: sub.ratePerStudent,
      currentAmount:
        Number(sub.countChanges?.find((change) => change.status === 'APPROVED')?.newCount ?? sub.currentStudentCount) *
        Number(sub.ratePerStudent),
      agreementStart: sub.agreementStart,
      agreementEnd: sub.agreementEnd,
    }));
  }

  async getById(id: string) {
    const legacy = await this.prisma.subscription.findUnique({
      where: { id },
      include: {
        tenant: true,
        plan: true,
        countChanges: { include: { changedBy: true, decidedBy: true }, orderBy: { createdAt: 'desc' } },
      },
    });
    const sub = legacy ?? (await this.countEngagements(id))[0];
    if (!sub) throw new NotFoundException('Subscription not found.');

    const latestApprovedChange = sub.countChanges?.find((change) => change.status === 'APPROVED');
    const agreedCount = latestApprovedChange?.previousCount ?? sub.agreedStudentCount;
    const effectiveCount = latestApprovedChange?.newCount ?? sub.currentStudentCount;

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
      agreedStudentCount: agreedCount,
      currentStudentCount: effectiveCount,
      ratePerStudent: sub.ratePerStudent,
      currentAmount: Number(effectiveCount) * Number(sub.ratePerStudent),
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
        decidedBy: c.decidedBy?.name ?? null,
        decidedAt: c.decidedAt,
        createdAt: c.createdAt,
      })),
    };
  }

  async recordCountChange(subscriptionId: string, input: CountChangeInput, changedById: string) {
    if (!Number.isInteger(input.newCount) || input.newCount < 0 || input.newCount > MAX_STUDENTS) {
      throw new BadRequestException('Revised user count must be a non-negative whole number.');
    }
    const reason = optionalText(input.reason, 'Reason', 500);
    if (!reason) {
      throw new BadRequestException('A reason is required for every count change.');
    }

    const legacy = await this.prisma.subscription.findUnique({ where: { id: subscriptionId } });
    const subscription = legacy ?? (await this.countEngagements(subscriptionId))[0];
    if (!subscription) throw new NotFoundException('Subscription not found.');

    if (subscription.status !== 'ACTIVE') {
      throw new BadRequestException('Counts can only be changed on an active subscription.');
    }

    const appliesTo = input.appliesTo ?? 'THIS_PERIOD';
    if (appliesTo !== 'THIS_PERIOD' && appliesTo !== 'ONGOING') {
      throw new BadRequestException('Applies-to must be THIS_PERIOD or ONGOING.');
    }
    const billingPeriod = appliesTo === 'THIS_PERIOD' ? (input.billingPeriod ?? currentBillingPeriod()) : null;
    if (billingPeriod !== null && !isBillingPeriod(billingPeriod)) {
      throw new BadRequestException('Billing period must be in YYYY-MM format.');
    }

    const change = await this.prisma.subscriptionCountChange.create({
      data: {
        ...(legacy ? { subscriptionId } : { engagementId: subscriptionId }),
        billingPeriod,
        appliesTo,
        previousCount: subscription.currentStudentCount,
        newCount: input.newCount,
        reason,
        changedById,
        status: 'PENDING',
      },
    });

    await this.auditLog.record({
      actorId: changedById,
      action: 'STUDENT_COUNT_CHANGE_REQUESTED',
      entityType: 'SubscriptionCountChange',
      entityId: change.id,
      tenantId: subscription.tenantId,
      before: { count: change.previousCount },
      after: { count: change.newCount, appliesTo, billingPeriod },
      reason,
    });

    return this.getById(subscriptionId);
  }

  async decideCountChange(changeId: string, decision: 'APPROVED' | 'REJECTED', decidedById: string, note?: string) {
    const change = await this.prisma.subscriptionCountChange.findUnique({ where: { id: changeId } });
    if (!change) throw new NotFoundException('Count change not found.');
    if (change.status !== 'PENDING') {
      throw new BadRequestException('This change has already been decided.');
    }

    const decisionNote = optionalText(note, 'Note', 500);
    await this.prisma.$transaction(async (tx) => {
      // Only one request can decide a pending change.
      const claimed = await tx.subscriptionCountChange.updateMany({
        where: { id: changeId, status: 'PENDING' },
        data: { status: decision, decidedById, decidedAt: new Date(), decisionNote },
      });
      if (claimed.count === 0) throw new BadRequestException('This change has already been decided.');

      // An approved count is the effective count everywhere in the application.
      // The appliesTo/billingPeriod fields remain audit/billing metadata, but the
      // subscription summary and all corresponding user-count views must reflect
      // the approved value immediately.
      if (decision === 'APPROVED') {
        const updated = change.engagementId
          ? await tx.productEngagement.updateMany({
              where: { id: change.engagementId, status: 'ACTIVE', quantity: change.previousCount },
              data: { quantity: change.newCount },
            })
          : await tx.subscription.updateMany({
              where: { id: change.subscriptionId!, status: 'ACTIVE', currentStudentCount: change.previousCount },
              data: { currentStudentCount: change.newCount },
            });
        if (!updated.count) throw new BadRequestException('Subscription or count changed. Refresh and review the request.');
      }
    });

    const subscription = change.engagementId
      ? await this.prisma.productEngagement.findUnique({ where: { id: change.engagementId } })
      : await this.prisma.subscription.findUnique({ where: { id: change.subscriptionId! } });
    await this.auditLog.record({
      actorId: decidedById,
      action: decision === 'APPROVED' ? 'STUDENT_COUNT_CHANGED' : 'STUDENT_COUNT_CHANGE_REJECTED',
      entityType: 'SubscriptionCountChange',
      entityId: changeId,
      tenantId: subscription?.tenantId ?? null,
      before: { count: change.previousCount },
      after: { count: change.newCount },
      reason: decisionNote,
    });

    return this.listCountChanges();
  }

  async listCountChanges() {
    const changes = await this.prisma.subscriptionCountChange.findMany({
      include: {
        subscription: { include: { tenant: true, plan: true } },
        engagement: { include: { tenant: true, plan: true } },
        changedBy: true, decidedBy: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return changes.map((c) => ({
      id: c.id,
      subscriptionId: c.subscriptionId ?? c.engagementId,
      schoolName: c.subscription?.tenant.name ?? c.engagement?.tenant?.name,
      schoolCode: c.subscription?.tenant.code ?? c.engagement?.tenant?.code,
      planName: c.subscription?.plan.name ?? c.engagement?.plan.name,
      previousCount: c.previousCount,
      newCount: c.newCount,
      difference: c.newCount - c.previousCount,
      ratePerStudent: c.subscription?.ratePerStudent ?? c.engagement?.agreedRate,
      previousAmount: c.previousCount * Number(c.subscription?.ratePerStudent ?? c.engagement?.agreedRate),
      newAmount: c.newCount * Number(c.subscription?.ratePerStudent ?? c.engagement?.agreedRate),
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
