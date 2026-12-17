import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';

const VALID_CHARGE_TYPES = ['ONE_TIME', 'INSTALLMENT', 'RECURRING', 'CUSTOM'];
const VALID_CYCLES = ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM'];

export interface BillingOptionInput {
  chargeType: string;
  // INSTALLMENT fields
  installmentCount?: number | null;
  installmentFrequency?: string | null;
  installmentIntervalMonths?: number | null;
  // RECURRING fields
  billingCycle?: string | null;
  subscriptionDurationMonths?: number | null;
  customIntervalMonths?: number | null;
  // Pricing (optional override — falls back to plan.defaultRate if omitted)
  rate?: number | null;
  gstRate?: number | null;
  isActive?: boolean;
  notes?: string | null;
}

@Injectable()
export class BillingOptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async listByPlan(planId: string) {
    const plan = await this.prisma.billingPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Plan not found.');
    return this.prisma.billingOption.findMany({
      where: { planId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getById(id: string) {
    const option = await this.prisma.billingOption.findUnique({ where: { id } });
    if (!option) throw new NotFoundException('Billing option not found.');
    return option;
  }

  async create(planId: string, input: BillingOptionInput, adminId: string) {
    const plan = await this.prisma.billingPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Plan not found.');

    const data = this.buildData(planId, input);
    const option = await this.prisma.billingOption.create({ data });

    await this.auditLog.record({
      actorId: adminId,
      action: 'BILLING_OPTION_CREATED',
      entityType: 'BillingOption',
      entityId: option.id,
      after: { planId, chargeType: option.chargeType },
    });

    return option;
  }

  async update(id: string, input: Partial<BillingOptionInput>, adminId: string) {
    const existing = await this.prisma.billingOption.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Billing option not found.');

    const data = this.buildData(existing.planId, { ...existing as any, ...input });
    const updated = await this.prisma.billingOption.update({ where: { id }, data });

    await this.auditLog.record({
      actorId: adminId,
      action: 'BILLING_OPTION_UPDATED',
      entityType: 'BillingOption',
      entityId: id,
      after: input,
    });

    return updated;
  }

  async remove(id: string, adminId: string) {
    const existing = await this.prisma.billingOption.findUnique({
      where: { id },
      include: { _count: { select: { engagements: true } } },
    });
    if (!existing) throw new NotFoundException('Billing option not found.');
    if (existing._count.engagements > 0) {
      throw new BadRequestException('Cannot delete a billing option that has existing engagements.');
    }

    await this.prisma.billingOption.delete({ where: { id } });

    await this.auditLog.record({
      actorId: adminId,
      action: 'BILLING_OPTION_DELETED',
      entityType: 'BillingOption',
      entityId: id,
    });
  }

  private buildData(planId: string, input: BillingOptionInput) {
    const chargeType = VALID_CHARGE_TYPES.includes(input.chargeType) ? input.chargeType as any : null;
    if (!chargeType) throw new BadRequestException('chargeType must be ONE_TIME, INSTALLMENT, RECURRING, or CUSTOM.');

    if (chargeType === 'INSTALLMENT') {
      const count = Number(input.installmentCount);
      if (!Number.isInteger(count) || count < 2 || count > 120) {
        throw new BadRequestException('installmentCount must be a whole number between 2 and 120.');
      }
      const freq = input.installmentFrequency;
      if (freq && !VALID_CYCLES.includes(freq)) {
        throw new BadRequestException('installmentFrequency must be a valid billing cycle.');
      }
    }

    if (chargeType === 'RECURRING' || chargeType === 'CUSTOM') {
      const cycle = input.billingCycle;
      if (cycle && !VALID_CYCLES.includes(cycle)) {
        throw new BadRequestException('billingCycle must be a valid billing cycle.');
      }
      if (cycle === 'CUSTOM') {
        const n = Number(input.customIntervalMonths);
        if (!Number.isInteger(n) || n < 1 || n > 120) {
          throw new BadRequestException('customIntervalMonths must be 1–120 for CUSTOM cycle.');
        }
      }
    }

    const useCycle = chargeType === 'RECURRING' || chargeType === 'CUSTOM';
    return {
      planId,
      chargeType,
      installmentCount: chargeType === 'INSTALLMENT' ? (Number(input.installmentCount) || null) : null,
      installmentFrequency: chargeType === 'INSTALLMENT' && input.installmentFrequency
        ? (input.installmentFrequency as any)
        : null,
      installmentIntervalMonths: chargeType === 'INSTALLMENT' && input.installmentFrequency === 'CUSTOM'
        ? (Number(input.installmentIntervalMonths) || null)
        : null,
      billingCycle: useCycle && input.billingCycle ? (input.billingCycle as any) : null,
      subscriptionDurationMonths: useCycle
        ? (input.subscriptionDurationMonths ? Number(input.subscriptionDurationMonths) : null)
        : null,
      customIntervalMonths: useCycle && input.billingCycle === 'CUSTOM'
        ? (Number(input.customIntervalMonths) || null)
        : null,
      rate: input.rate != null ? Number(input.rate) : null,
      gstRate: input.gstRate != null ? Number(input.gstRate) : null,
      isActive: input.isActive !== false,
      notes: input.notes?.trim() || null,
    };
  }
}
