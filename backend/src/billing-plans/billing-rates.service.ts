import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

interface RateInput {
  planId: string;
  tenantId?: string | null;
  billingAccountId?: string | null;
  ratePerStudent: number;
  effectiveFrom: string;
}

function dayBefore(date: Date) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

function rateStatus(rate: { effectiveFrom: Date; effectiveTo: Date | null }, today: Date) {
  if (rate.effectiveFrom > today) return 'UPCOMING';
  if (rate.effectiveTo && rate.effectiveTo < today) return 'EXPIRED';
  return 'CURRENT';
}

@Injectable()
export class BillingRatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(options: { upcomingOnly?: boolean } = {}) {
    const rates = await this.prisma.billingRate.findMany({
      include: { plan: true, tenant: true, billingAccount: true },
      orderBy: { effectiveFrom: 'desc' },
    });

    const today = new Date();

    const mapped = rates.map((rate) => ({
      id: rate.id,
      planId: rate.planId,
      planName: rate.plan.name,
      scope: rate.tenantId ? 'SCHOOL' : rate.billingAccountId ? 'BILLING_ACCOUNT' : 'PLAN_WIDE',
      scopeName: rate.tenant?.name ?? rate.billingAccount?.name ?? 'All schools on this plan',
      ratePerStudent: rate.ratePerStudent,
      effectiveFrom: rate.effectiveFrom,
      effectiveTo: rate.effectiveTo,
      status: rateStatus(rate, today),
      createdAt: rate.createdAt,
    }));

    return options.upcomingOnly ? mapped.filter((r) => r.status === 'UPCOMING') : mapped;
  }

  async create(input: RateInput, adminId?: string) {
    if (!input.planId) throw new BadRequestException('A billing plan is required.');
    if (!input.ratePerStudent || Number(input.ratePerStudent) <= 0) {
      throw new BadRequestException('Rate per student must be greater than zero.');
    }
    if (!input.effectiveFrom) throw new BadRequestException('An effective-from date is required.');
    if (input.tenantId && input.billingAccountId) {
      throw new BadRequestException('A rate can be scoped to a school or a billing account, not both.');
    }

    const plan = await this.prisma.billingPlan.findUnique({ where: { id: input.planId } });
    if (!plan) throw new NotFoundException('Billing plan not found.');

    const effectiveFrom = new Date(input.effectiveFrom);
    if (Number.isNaN(effectiveFrom.getTime())) {
      throw new BadRequestException('Effective-from date is invalid.');
    }

    const scopeWhere = {
      planId: input.planId,
      tenantId: input.tenantId ?? null,
      billingAccountId: input.billingAccountId ?? null,
      effectiveTo: null,
    };

    return this.prisma.$transaction(async (tx) => {
      const openEnded = await tx.billingRate.findFirst({ where: scopeWhere });
      if (openEnded && openEnded.effectiveFrom < effectiveFrom) {
        await tx.billingRate.update({
          where: { id: openEnded.id },
          data: { effectiveTo: dayBefore(effectiveFrom) },
        });
      }

      return tx.billingRate.create({
        data: {
          planId: input.planId,
          tenantId: input.tenantId || null,
          billingAccountId: input.billingAccountId || null,
          ratePerStudent: input.ratePerStudent,
          effectiveFrom,
        },
      });
    }).then(async (rate) => {
      if (adminId) {
        await this.auditLog.record({
          actorId: adminId,
          action: 'PRICING_UPDATED',
          entityType: 'BillingRate',
          entityId: rate.id,
          tenantId: input.tenantId ?? null,
          after: { planId: input.planId, ratePerStudent: input.ratePerStudent, effectiveFrom: input.effectiveFrom },
        });
      }
      return rate;
    });
  }

  async update(
    id: string,
    input: { ratePerStudent?: number; effectiveFrom?: string; effectiveTo?: string | null },
    adminId?: string,
  ) {
    const existing = await this.prisma.billingRate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Rate not found.');

    const data: { ratePerStudent?: number; effectiveFrom?: Date; effectiveTo?: Date | null } = {};

    if (input.ratePerStudent !== undefined) {
      if (!input.ratePerStudent || Number(input.ratePerStudent) <= 0) {
        throw new BadRequestException('Rate per student must be greater than zero.');
      }
      data.ratePerStudent = input.ratePerStudent;
    }

    if (input.effectiveFrom !== undefined) {
      const effectiveFrom = new Date(input.effectiveFrom);
      if (Number.isNaN(effectiveFrom.getTime())) {
        throw new BadRequestException('Effective-from date is invalid.');
      }
      data.effectiveFrom = effectiveFrom;
    }

    if (input.effectiveTo !== undefined) {
      if (input.effectiveTo === null) {
        data.effectiveTo = null;
      } else {
        const effectiveTo = new Date(input.effectiveTo);
        if (Number.isNaN(effectiveTo.getTime())) {
          throw new BadRequestException('Effective-to date is invalid.');
        }
        data.effectiveTo = effectiveTo;
      }
    }

    const updated = await this.prisma.billingRate.update({ where: { id }, data });

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'PRICING_UPDATED',
        entityType: 'BillingRate',
        entityId: id,
        tenantId: existing.tenantId,
        before: {
          ratePerStudent: existing.ratePerStudent,
          effectiveFrom: existing.effectiveFrom,
          effectiveTo: existing.effectiveTo,
        },
        after: {
          ratePerStudent: updated.ratePerStudent,
          effectiveFrom: updated.effectiveFrom,
          effectiveTo: updated.effectiveTo,
        },
      });
    }

    return updated;
  }

  async delete(id: string, adminId?: string) {
    const existing = await this.prisma.billingRate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Rate not found.');

    await this.prisma.billingRate.delete({ where: { id } });

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'PRICING_UPDATED',
        entityType: 'BillingRate',
        entityId: id,
        tenantId: existing.tenantId,
        before: {
          ratePerStudent: existing.ratePerStudent,
          effectiveFrom: existing.effectiveFrom,
          effectiveTo: existing.effectiveTo,
        },
        after: null,
      });
    }
  }
}
