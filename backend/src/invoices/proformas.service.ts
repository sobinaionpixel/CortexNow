import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { DiscountType, Subscription } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NumberSequenceService } from '../common/number-sequence.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { MailService } from '../emails/mail.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { InvoicePdfService } from './invoice-pdf.service.js';
import {
  MAX_MONEY,
  isBillingPeriod,
  isUniqueViolation,
  optionalText,
  positiveMoney,
  round2,
} from '../common/validation.js';

interface GenerateProformaInput {
  tenantId?: string;
  planId?: string;
  engagementId?: string;
  installmentNumber?: number;
  quantity?: number;
  billingPeriod: string;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
}

interface IssueInput {
  taxReviewed?: boolean;
  taxReviewNote?: string;
}

const GSTIN_PATTERN = /^\d{2}[A-Z0-9]{13}$/;

/** Two-digit GST state code from the school's state code field, else from its GSTIN. */
function gstStateCode(stateCode?: string | null, gstin?: string | null): string | null {
  const code = stateCode?.trim();
  if (code && /^\d{2}$/.test(code)) return code;
  const registration = gstin?.trim().toUpperCase();
  return registration && GSTIN_PATTERN.test(registration) ? registration.slice(0, 2) : null;
}

function periodBounds(billingPeriod: string, months = 1) {
  const [year, month] = billingPeriod.split('-').map(Number);
  const periodStart = new Date(Date.UTC(year, month - 1, 1));
  const periodEnd = new Date(Date.UTC(year, month - 1 + months, 0));
  return { periodStart, periodEnd };
}

function cycleMonths(cycle: string, customIntervalMonths?: number | null) {
  if (cycle === 'QUARTERLY') return 3;
  if (cycle === 'HALF_YEARLY') return 6;
  if (cycle === 'ANNUAL') return 12;
  if (cycle === 'CUSTOM') return customIntervalMonths ?? 0;
  return 1;
}

@Injectable()
export class ProformasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequences: NumberSequenceService,
    private readonly auditLog: AuditLogService,
    private readonly mail: MailService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
    private readonly settings: SettingsService,
    private readonly invoicePdf: InvoicePdfService,
  ) {}

  async list() {
    const proformas = await this.prisma.proformaInvoice.findMany({
      include: { tenant: true },
      orderBy: { createdAt: 'desc' },
    });
    return proformas.map((p) => ({
      id: p.id,
      proformaNumber: p.proformaNumber,
      schoolName: p.tenant?.name ?? '—',
      billingPeriod: p.billingPeriod,
      status: p.status,
      estimatedTotal: p.estimatedTotal,
      createdAt: p.createdAt,
    }));
  }

  async getById(id: string) {
    const p = await this.prisma.proformaInvoice.findUnique({
      where: { id },
      include: { tenant: true, items: { orderBy: { sortOrder: 'asc' } }, invoice: true },
    });
    if (!p) throw new NotFoundException('Proforma not found.');

    return {
      id: p.id,
      proformaNumber: p.proformaNumber,
      schoolName: p.tenant?.name ?? '—',
      tenantId: p.tenantId,
      billingPeriod: p.billingPeriod,
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
      status: p.status,
      grossAmount: p.grossAmount,
      discountAmount: p.discountAmount,
      taxableAmount: p.taxableAmount,
      taxAmount: p.taxAmount,
      estimatedTotal: p.estimatedTotal,
      previousVersionData: p.previousVersionData ?? null,
      invoiceId: p.invoice?.id ?? null,
      invoiceNumber: p.invoice?.invoiceNumber ?? null,
      items: p.items.map((item) => ({
        id: item.id,
        itemType: item.itemType,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        amount: item.amount,
      })),
    };
  }

  async generate(input: GenerateProformaInput, adminId: string) {
    if (!isBillingPeriod(input.billingPeriod)) {
      throw new BadRequestException('Billing period must be in YYYY-MM format.');
    }

    // Engagement-based billing path (ONE_TIME, INSTALLMENT, RECURRING)
    if (input.engagementId) {
      return this.generateFromEngagement(input, adminId);
    }

    if (!input?.tenantId || typeof input.tenantId !== 'string') throw new BadRequestException('Select a school.');

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: input.tenantId },
      include: { contacts: true },
    });
    if (!tenant) throw new NotFoundException('School not found.');
    if (tenant.status !== 'ACTIVE') {
      throw new BadRequestException('Only an active school can be billed.');
    }

    if (input.planId) {
      const plan = await this.prisma.billingPlan.findUnique({ where: { id: input.planId } });
      if (!plan) throw new NotFoundException('Catalog item not found.');
      if (plan.chargeType !== 'ONE_TIME') {
        throw new BadRequestException('Recurring catalog items must be billed through a subscription.');
      }
      return this.generateOneTime(input as GenerateProformaInput & { tenantId: string }, tenant, plan, adminId);
    }

    const subscription = await this.prisma.subscription.findFirst({
      where: { tenantId: input.tenantId, status: 'ACTIVE' },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) throw new BadRequestException('This school has no active subscription.');
    if (subscription.plan.chargeType !== 'RECURRING') {
      throw new BadRequestException('One-time items cannot be billed through a recurring subscription.');
    }

    const months = cycleMonths(subscription.billingCycle, subscription.customIntervalMonths);
    if (!months) throw new BadRequestException('The subscription custom billing interval is invalid.');
    const { periodStart, periodEnd } = periodBounds(input.billingPeriod, months);
    if (periodEnd < subscription.agreementStart || periodStart > subscription.agreementEnd) {
      throw new BadRequestException('This billing period is outside the subscription agreement dates.');
    }

    // A proforma whose invoice was cancelled no longer blocks the period, so it can be billed again.
    const existing = await this.prisma.proformaInvoice.findFirst({
      where: {
        tenantId: input.tenantId,
        billingPeriod: input.billingPeriod,
        status: { notIn: ['CANCELLED', 'SUPERSEDED'] },
        NOT: { invoice: { is: { status: 'CANCELLED' } } },
      },
    });
    if (existing) {
      throw new BadRequestException(
        `A proforma already exists for this school and period (${existing.proformaNumber}).`,
      );
    }

    // A "this billing period only" adjustment applies to its own period and no other.
    const periodChange = await this.prisma.subscriptionCountChange.findFirst({
      where: {
        subscriptionId: subscription.id,
        appliesTo: 'THIS_PERIOD',
        billingPeriod: input.billingPeriod,
        status: 'APPROVED',
      },
      orderBy: { decidedAt: 'desc' },
    });
    const studentCount = periodChange?.newCount ?? subscription.currentStudentCount;
    const ratePerStudent = await this.resolveRate(subscription, periodStart);
    const grossAmount = round2(studentCount * ratePerStudent);
    if (grossAmount > MAX_MONEY) throw new BadRequestException('The billed amount is too large.');

    let discountAmount = 0;
    let discountReason: string | null = null;
    if (input.discountType || input.discountValue) {
      if (input.discountType !== 'PERCENTAGE' && input.discountType !== 'FIXED_AMOUNT') {
        throw new BadRequestException('Discount type must be PERCENTAGE or FIXED_AMOUNT.');
      }
      const value = positiveMoney(input.discountValue, 'Discount value');
      if (input.discountType === 'PERCENTAGE' && value > 100) {
        throw new BadRequestException('A percentage discount cannot be more than 100.');
      }
      if (input.discountType === 'FIXED_AMOUNT' && value > grossAmount) {
        throw new BadRequestException('A discount cannot be more than the gross amount.');
      }
      discountReason = optionalText(input.discountReason, 'Discount reason', 300);
      if (!discountReason) throw new BadRequestException('A reason is required for a discount.');
      discountAmount = input.discountType === 'PERCENTAGE' ? round2((grossAmount * value) / 100) : value;
    }

    const taxableAmount = round2(grossAmount - discountAmount);
    const gstRate = Number(subscription.plan.gstRate ?? 0);
    const taxAmount = round2((taxableAmount * gstRate) / 100);
    const estimatedTotal = round2(taxableAmount + taxAmount);

    const proforma = await this.createOnce(() => this.prisma.$transaction(async (tx) => {
      const seqValue = await this.sequences.next('PROFORMA', input.billingPeriod, tx);
      const proformaNumber = `PRO-${input.billingPeriod}-${String(seqValue).padStart(4, '0')}`;

      const created = await tx.proformaInvoice.create({
        data: {
          proformaNumber,
          billingAccountId: tenant.billingAccountId,
          tenantId: tenant.id,
          billingScope: 'SINGLE_SCHOOL',
          billingPeriod: input.billingPeriod,
          periodStart,
          periodEnd,
          status: 'GENERATED',
          grossAmount,
          discountAmount,
          taxableAmount,
          taxAmount,
          estimatedTotal,
          createdById: adminId,
        },
      });

      const proformaSchool = await tx.proformaSchool.create({
        data: {
          proformaId: created.id,
          tenantId: tenant.id,
          subscriptionId: subscription.id,
          studentCount,
          ratePerStudent,
          grossAmount,
          discountAmount,
          taxableAmount,
          taxAmount,
          totalAmount: estimatedTotal,
          // Unique while live: two simultaneous requests cannot bill the same period twice.
          activeKey: `${subscription.id}:${periodStart.toISOString().slice(0, 10)}`,
        },
      });

      await tx.proformaItem.create({
        data: {
          proformaId: created.id,
          proformaSchoolId: proformaSchool.id,
          itemType: 'SUBSCRIPTION',
          description: `Subscription fee — ${studentCount} users @ ₹${ratePerStudent}/user`,
          quantity: studentCount,
          unitPrice: ratePerStudent,
          amount: grossAmount,
          sortOrder: 0,
        },
      });

      if (discountAmount > 0) {
        await tx.proformaItem.create({
          data: {
            proformaId: created.id,
            proformaSchoolId: proformaSchool.id,
            itemType: 'DISCOUNT',
            description: discountReason!,
            quantity: 1,
            unitPrice: -discountAmount,
            amount: -discountAmount,
            sortOrder: 1,
          },
        });

        await tx.discountApproval.create({
          data: {
            proformaId: created.id,
            proformaSchoolId: proformaSchool.id,
            discountType: input.discountType!,
            value: input.discountValue!,
            computedAmount: discountAmount,
            reason: discountReason!,
            status: 'APPROVED',
            requestedById: adminId,
            decidedById: adminId,
            decidedAt: new Date(),
          },
        });
      }

      if (taxAmount > 0) {
        await tx.proformaItem.create({
          data: {
            proformaId: created.id,
            proformaSchoolId: proformaSchool.id,
            itemType: 'TAX',
            description: `GST @ ${gstRate}%`,
            quantity: 1,
            unitPrice: taxAmount,
            amount: taxAmount,
            sortOrder: 2,
          },
        });
      }

      return created;
    }));

    await this.auditLog.record({
      actorId: adminId,
      action: 'PROFORMA_GENERATED',
      entityType: 'ProformaInvoice',
      entityId: proforma.id,
      tenantId: tenant.id,
      after: { proformaNumber: proforma.proformaNumber, studentCount, ratePerStudent, estimatedTotal },
    });

    if (discountAmount > 0) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'DISCOUNT_APPLIED',
        entityType: 'ProformaInvoice',
        entityId: proforma.id,
        tenantId: tenant.id,
        after: { discountType: input.discountType, discountValue: input.discountValue, discountAmount },
        reason: discountReason,
      });
    }

    return this.getById(proforma.id);
  }

  private async generateFromEngagement(input: GenerateProformaInput, adminId: string) {
    const engagement = await this.prisma.productEngagement.findUnique({
      where: { id: input.engagementId! },
      include: {
        tenant: { include: { contacts: true } },
        billingOption: { include: { plan: true } },
      },
    });
    if (!engagement) throw new NotFoundException('Engagement not found.');
    if (engagement.status === 'CANCELLED') throw new BadRequestException('This engagement has been cancelled.');
    if (engagement.status === 'SUSPENDED') throw new BadRequestException('This engagement is currently paused.');
    if (engagement.status === 'COMPLETED') throw new BadRequestException('This engagement is already completed.');

    const option = engagement.billingOption;
    const plan = option.plan;
    const tenant = engagement.tenant;
    if (!tenant) throw new BadRequestException('This engagement has no customer attached.');

    const { periodStart, periodEnd } = periodBounds(input.billingPeriod);

    if (option.chargeType === 'INSTALLMENT') {
      return this.generateInstallmentProforma(engagement, option, plan, tenant, input, periodStart, periodEnd, adminId);
    }

    // ONE_TIME or RECURRING
    const existing = await this.prisma.proformaInvoice.findFirst({
      where: {
        engagementId: engagement.id,
        billingPeriod: input.billingPeriod,
        status: { notIn: ['CANCELLED', 'SUPERSEDED'] },
      },
    });
    if (existing) {
      throw new BadRequestException(`A proforma already exists for this engagement and period (${existing.proformaNumber}).`);
    }

    const grossAmount = round2(Number(engagement.agreedRate) * engagement.quantity);
    const gstRate = Number(engagement.agreedGstRate ?? plan.gstRate ?? 0);
    const taxAmount = round2((grossAmount * gstRate) / 100);
    const estimatedTotal = round2(grossAmount + taxAmount);

    const proforma = await this.createOnce(() => this.prisma.$transaction(async (tx) => {
      const seqValue = await this.sequences.next('PROFORMA', input.billingPeriod, tx);
      const created = await tx.proformaInvoice.create({
        data: {
          proformaNumber: `PRO-${input.billingPeriod}-${String(seqValue).padStart(4, '0')}`,
          billingAccountId: tenant.billingAccountId,
          tenantId: tenant.id,
          engagementId: engagement.id,
          planId: plan.id,
          billingScope: 'SINGLE_SCHOOL',
          billingPeriod: input.billingPeriod,
          periodStart,
          periodEnd,
          status: 'GENERATED',
          grossAmount,
          discountAmount: 0,
          taxableAmount: grossAmount,
          taxAmount,
          estimatedTotal,
          createdById: adminId,
        },
      });
      await tx.proformaItem.create({
        data: {
          proformaId: created.id,
          itemType: 'CATALOG_ITEM',
          description: `${plan.name}${engagement.quantity > 1 ? ` × ${engagement.quantity}` : ''}`,
          quantity: engagement.quantity,
          unitPrice: engagement.agreedRate,
          amount: grossAmount,
          sortOrder: 0,
        },
      });
      if (taxAmount > 0) {
        await tx.proformaItem.create({
          data: {
            proformaId: created.id, itemType: 'TAX',
            description: `GST @ ${gstRate}%`, quantity: 1,
            unitPrice: taxAmount, amount: taxAmount, sortOrder: 1,
          },
        });
      }
      return created;
    }));

    await this.auditLog.record({
      actorId: adminId, action: 'PROFORMA_GENERATED', entityType: 'ProformaInvoice',
      entityId: proforma.id, tenantId: tenant.id,
      after: { proformaNumber: proforma.proformaNumber, engagementId: engagement.id, estimatedTotal },
    });

    return this.getById(proforma.id);
  }

  private async generateInstallmentProforma(
    engagement: any, option: any, plan: any, tenant: any,
    input: GenerateProformaInput, periodStart: Date, periodEnd: Date, adminId: string,
  ) {
    const installmentNumber = input.installmentNumber;
    if (!installmentNumber || !Number.isInteger(installmentNumber) || installmentNumber < 1) {
      throw new BadRequestException('installmentNumber is required for INSTALLMENT billing.');
    }

    const schedule = await this.prisma.installmentSchedule.findUnique({
      where: { engagementId_installmentNumber: { engagementId: engagement.id, installmentNumber } },
    });
    if (!schedule) throw new NotFoundException(`Installment #${installmentNumber} not found for this engagement.`);
    if (schedule.status === 'PAID') throw new BadRequestException(`Installment #${installmentNumber} is already paid.`);
    if (schedule.status === 'WAIVED') throw new BadRequestException(`Installment #${installmentNumber} has been waived.`);

    // Duplicate check via unique constraint on installmentScheduleId
    const existing = await this.prisma.proformaInvoice.findFirst({
      where: { installmentScheduleId: schedule.id, status: { notIn: ['CANCELLED', 'SUPERSEDED'] } },
    });
    if (existing) {
      throw new BadRequestException(`A proforma already exists for installment #${installmentNumber} (${existing.proformaNumber}).`);
    }

    const grossAmount = round2(Number(schedule.amount));
    const gstRate = Number(engagement.agreedGstRate ?? plan.gstRate ?? 0);
    const taxAmount = round2((grossAmount * gstRate) / 100);
    const estimatedTotal = round2(grossAmount + taxAmount);

    const proforma = await this.createOnce(() => this.prisma.$transaction(async (tx) => {
      const seqValue = await this.sequences.next('PROFORMA', input.billingPeriod, tx);
      const created = await tx.proformaInvoice.create({
        data: {
          proformaNumber: `PRO-${input.billingPeriod}-${String(seqValue).padStart(4, '0')}`,
          billingAccountId: tenant.billingAccountId,
          tenantId: tenant.id,
          engagementId: engagement.id,
          installmentScheduleId: schedule.id,
          planId: plan.id,
          billingScope: 'SINGLE_SCHOOL',
          billingPeriod: input.billingPeriod,
          periodStart,
          periodEnd,
          status: 'GENERATED',
          grossAmount,
          discountAmount: 0,
          taxableAmount: grossAmount,
          taxAmount,
          estimatedTotal,
          createdById: adminId,
        },
      });
      await tx.proformaItem.create({
        data: {
          proformaId: created.id,
          itemType: 'CATALOG_ITEM',
          description: `${plan.name} — Installment ${installmentNumber} of ${option.installmentCount}`,
          quantity: 1,
          unitPrice: schedule.amount,
          amount: grossAmount,
          sortOrder: 0,
        },
      });
      if (taxAmount > 0) {
        await tx.proformaItem.create({
          data: {
            proformaId: created.id, itemType: 'TAX',
            description: `GST @ ${gstRate}%`, quantity: 1,
            unitPrice: taxAmount, amount: taxAmount, sortOrder: 1,
          },
        });
      }
      return created;
    }));

    await this.auditLog.record({
      actorId: adminId, action: 'PROFORMA_GENERATED', entityType: 'ProformaInvoice',
      entityId: proforma.id, tenantId: tenant.id,
      after: { proformaNumber: proforma.proformaNumber, engagementId: engagement.id, installmentNumber, estimatedTotal },
    });

    return this.getById(proforma.id);
  }

  private async generateOneTime(input: GenerateProformaInput & { tenantId: string }, tenant: any, plan: any, adminId: string) {
    const { periodStart, periodEnd } = periodBounds(input.billingPeriod);
    const existing = await this.prisma.proformaInvoice.findFirst({
      where: { tenantId: tenant.id, planId: plan.id, billingPeriod: input.billingPeriod, status: { notIn: ['CANCELLED', 'SUPERSEDED'] } },
    });
    if (existing) throw new BadRequestException(`A proforma already exists for this item and period (${existing.proformaNumber}).`);
    const quantity = input.quantity === undefined ? 1 : Number(input.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      throw new BadRequestException('Quantity must be greater than zero and no more than 1,000,000.');
    }
    const grossAmount = round2(quantity * Number(plan.defaultRate));
    const gstRate = Number(plan.gstRate ?? 0);
    const taxAmount = round2((grossAmount * gstRate) / 100);
    const estimatedTotal = round2(grossAmount + taxAmount);
    const proforma = await this.createOnce(() => this.prisma.$transaction(async (tx) => {
      const seqValue = await this.sequences.next('PROFORMA', input.billingPeriod, tx);
      const created = await tx.proformaInvoice.create({ data: {
        proformaNumber: `PRO-${input.billingPeriod}-${String(seqValue).padStart(4, '0')}`,
        billingAccountId: tenant.billingAccountId, tenantId: tenant.id, planId: plan.id,
        billingScope: 'SINGLE_SCHOOL', billingPeriod: input.billingPeriod, periodStart, periodEnd,
        status: 'GENERATED', grossAmount, discountAmount: 0, taxableAmount: grossAmount,
        taxAmount, estimatedTotal, createdById: adminId,
      }});
      await tx.proformaItem.create({ data: {
        proformaId: created.id, itemType: 'CATALOG_ITEM', description: plan.name,
        quantity, unitPrice: plan.defaultRate, amount: grossAmount, sortOrder: 0,
      }});
      if (taxAmount > 0) await tx.proformaItem.create({ data: {
        proformaId: created.id, itemType: 'TAX', description: `GST @ ${gstRate}%`,
        quantity: 1, unitPrice: taxAmount, amount: taxAmount, sortOrder: 1,
      }});
      return created;
    }));
    await this.auditLog.record({ actorId: adminId, action: 'PROFORMA_GENERATED', entityType: 'ProformaInvoice', entityId: proforma.id, tenantId: tenant.id, after: { proformaNumber: proforma.proformaNumber, planId: plan.id, estimatedTotal } });
    return this.getById(proforma.id);
  }

  async confirm(id: string, adminId: string) {
    const proforma = await this.prisma.proformaInvoice.findUnique({ where: { id } });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status !== 'GENERATED') {
      throw new BadRequestException('Only a generated proforma can be confirmed.');
    }

    const confirmed = await this.prisma.proformaInvoice.updateMany({
      where: { id, status: 'GENERATED' },
      data: { status: 'CONFIRMED', confirmedById: adminId, confirmedAt: new Date() },
    });
    if (confirmed.count === 0) throw new BadRequestException('Only a generated proforma can be confirmed.');

    await this.auditLog.record({
      actorId: adminId,
      action: 'PROFORMA_APPROVED',
      entityType: 'ProformaInvoice',
      entityId: id,
      tenantId: proforma.tenantId,
      after: { proformaNumber: proforma.proformaNumber },
    });

    return this.getById(id);
  }

  async updateNumber(id: string, proformaNumber: string, adminId: string) {
    const num = proformaNumber?.trim();
    if (!num) throw new BadRequestException('Proforma number is required.');

    const proforma = await this.prisma.proformaInvoice.findUnique({ where: { id } });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status === 'CANCELLED') throw new BadRequestException('Cannot edit a cancelled proforma.');

    if (num !== proforma.proformaNumber) {
      const taken = await this.prisma.proformaInvoice.findFirst({
        where: { proformaNumber: num, id: { not: id } },
      });
      if (taken) throw new BadRequestException(`Proforma number "${num}" is already in use.`);
    }

    await this.prisma.proformaInvoice.update({ where: { id }, data: { proformaNumber: num } });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PROFORMA_UPDATED',
      entityType: 'ProformaInvoice',
      entityId: id,
      tenantId: proforma.tenantId,
      before: { proformaNumber: proforma.proformaNumber },
      after: { proformaNumber: num },
    });

    return this.getById(id);
  }

  async editProforma(
    id: string,
    input: {
      proformaNumber?: string;
      reason?: string;
      items?: { id: string; description?: string; quantity?: number; unitPrice?: number }[];
    },
    adminId: string,
  ) {
    const proforma = await this.prisma.proformaInvoice.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status === 'CANCELLED') throw new BadRequestException('Cannot edit a cancelled proforma.');

    // Validate + update proforma number
    if (input.proformaNumber !== undefined) {
      const num = input.proformaNumber.trim();
      if (!num) throw new BadRequestException('Proforma number is required.');
      if (num !== proforma.proformaNumber) {
        const taken = await this.prisma.proformaInvoice.findFirst({ where: { proformaNumber: num, id: { not: id } } });
        if (taken) throw new BadRequestException(`Proforma number "${num}" is already in use.`);
        await this.prisma.proformaInvoice.update({ where: { id }, data: { proformaNumber: num } });
      }
    }

    // Update items
    if (input.items?.length) {
      // Snapshot current state before every edit — builds a full revision history
      const currentItems = await this.prisma.proformaItem.findMany({ where: { proformaId: id }, orderBy: { sortOrder: 'asc' } });
      const editor = await this.prisma.adminUser.findUnique({ where: { id: adminId }, select: { name: true } });
      const snapshot = {
        proformaNumber: proforma.proformaNumber,
        reason: input.reason?.trim() || undefined,
        editedAt: new Date().toISOString(),
        editedBy: editor?.name ?? 'Admin',
        grossAmount: Number(proforma.grossAmount),
        discountAmount: Number(proforma.discountAmount),
        taxableAmount: Number(proforma.taxableAmount),
        taxAmount: Number(proforma.taxAmount),
        estimatedTotal: Number(proforma.estimatedTotal),
        items: currentItems.map((i) => ({
          itemType: i.itemType,
          description: i.description,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
          amount: Number(i.amount),
        })),
      };
      const existingHistory = Array.isArray(proforma.previousVersionData) ? proforma.previousVersionData as object[] : [];
      await this.prisma.proformaInvoice.update({
        where: { id },
        data: { previousVersionData: [snapshot, ...existingHistory] }, // most recent first
      });

      // Load the proformaSchool to find the linked subscription
      const proformaSchool = await this.prisma.proformaSchool.findFirst({ where: { proformaId: id } });
      let itemsActuallyChanged = false;

      for (const change of input.items) {
        const existing = proforma.items.find((i) => i.id === change.id);
        if (!existing || existing.itemType === 'TAX') continue;

        const qty = change.quantity ?? Number(existing.quantity);
        const unitPrice = change.unitPrice ?? Number(existing.unitPrice);
        if (qty <= 0) throw new BadRequestException('Quantity must be greater than zero.');
        if (!Number.isFinite(unitPrice)) throw new BadRequestException('Unit price is invalid.');

        const description = change.description?.trim() ?? existing.description;
        const amount = round2(qty * unitPrice);

        const qtyChanged = qty !== Number(existing.quantity);
        const rateChanged = unitPrice !== Number(existing.unitPrice);
        const descChanged = description !== existing.description;
        if (qtyChanged || rateChanged || descChanged) itemsActuallyChanged = true;

        await this.prisma.proformaItem.update({
          where: { id: change.id },
          data: { description, quantity: qty, unitPrice, amount },
        });

        // Sync subscription student count and rate when SUBSCRIPTION line is changed
        if (existing.itemType === 'SUBSCRIPTION' && proformaSchool) {

          if (qtyChanged || rateChanged) {
            const newGross = round2(qty * unitPrice);
            await this.prisma.proformaSchool.update({
              where: { id: proformaSchool.id },
              data: {
                studentCount: qty,
                ratePerStudent: unitPrice,
                grossAmount: newGross,
              },
            });

            // Update the subscription so Customer page + Student Count Management reflect the change
            await this.prisma.subscription.update({
              where: { id: proformaSchool.subscriptionId },
              data: {
                ...(qtyChanged ? { currentStudentCount: qty } : {}),
                ...(rateChanged ? { ratePerStudent: unitPrice } : {}),
              },
            });
          }
        }
      }

      // Recalculate totals
      const updatedItems = await this.prisma.proformaItem.findMany({ where: { proformaId: id } });
      const grossAmount = round2(
        updatedItems
          .filter((i) => i.itemType !== 'DISCOUNT' && i.itemType !== 'TAX')
          .reduce((s, i) => s + Number(i.amount), 0),
      );
      const discountAmount = Number(proforma.discountAmount);
      const taxableAmount = round2(Math.max(0, grossAmount - discountAmount));
      const origTaxable = Number(proforma.taxableAmount);
      const gstRate = origTaxable > 0 ? round2((Number(proforma.taxAmount) / origTaxable) * 100) : 0;
      const taxAmount = round2((taxableAmount * gstRate) / 100);
      const estimatedTotal = round2(taxableAmount + taxAmount);

      // Update TAX line item if present
      const taxItem = updatedItems.find((i) => i.itemType === 'TAX');
      if (taxItem) {
        await this.prisma.proformaItem.update({
          where: { id: taxItem.id },
          data: { unitPrice: taxAmount, amount: taxAmount },
        });
      }

      // Auto-append revision letter to proforma number when items changed
      let finalNumber = proforma.proformaNumber;
      if (itemsActuallyChanged) {
        const current = proforma.proformaNumber;
        const lastChar = current[current.length - 1];
        if (lastChar >= 'A' && lastChar <= 'Z') {
          finalNumber = current.slice(0, -1) + String.fromCharCode(lastChar.charCodeAt(0) + 1);
        } else {
          finalNumber = current + 'A';
        }
        // Ensure uniqueness — skip if somehow already taken
        const taken = await this.prisma.proformaInvoice.findFirst({
          where: { proformaNumber: finalNumber, id: { not: id } },
        });
        if (taken) finalNumber = proforma.proformaNumber; // keep original if clash
      }

      await this.prisma.proformaInvoice.update({
        where: { id },
        data: { grossAmount, taxableAmount, taxAmount, estimatedTotal, proformaNumber: finalNumber },
      });
    }

    await this.auditLog.record({
      actorId: adminId,
      action: 'PROFORMA_UPDATED',
      entityType: 'ProformaInvoice',
      entityId: id,
      tenantId: proforma.tenantId,
      after: { edited: true },
    });

    return this.getById(id);
  }

  async updateItem(proformaId: string, itemId: string, description: string, adminId: string) {
    const desc = description?.trim();
    if (!desc) throw new BadRequestException('Description is required.');

    const proforma = await this.prisma.proformaInvoice.findUnique({ where: { id: proformaId } });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status === 'CANCELLED') throw new BadRequestException('Cannot edit a cancelled proforma.');

    const item = await this.prisma.proformaItem.findFirst({ where: { id: itemId, proformaId } });
    if (!item) throw new NotFoundException('Item not found.');

    await this.prisma.proformaItem.update({ where: { id: itemId }, data: { description: desc } });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PROFORMA_UPDATED',
      entityType: 'ProformaInvoice',
      entityId: proformaId,
      tenantId: proforma.tenantId,
      before: { itemDescription: item.description },
      after: { itemDescription: desc },
    });

    return this.getById(proformaId);
  }

  async sendEmail(id: string, adminId: string) {
    const proforma = await this.prisma.proformaInvoice.findUnique({
      where: { id },
      include: { tenant: { include: { contacts: true } } },
    });
    if (!proforma || !proforma.tenant) throw new NotFoundException('Proforma not found.');

    const contact =
      proforma.tenant.contacts.find((c) => c.receivesInvoices) ?? proforma.tenant.contacts[0] ?? null;
    if (!contact?.email) {
      throw new BadRequestException('This customer has no contact email on file.');
    }

    const resendVars = {
      proformaNumber: proforma.proformaNumber,
      customerName: proforma.tenant.name,
      billingPeriod: proforma.billingPeriod,
      estimatedTotal: String(proforma.estimatedTotal),
    };
    const resendTemplated = await this.templateDefinitions.render('PROFORMA_GENERATED', resendVars);

    const emailLog = await this.mail.send({
      type: 'PROFORMA',
      toEmail: contact.email,
      subject: resendTemplated?.subject ?? `Proforma invoice ${proforma.proformaNumber} — ${proforma.tenant.name}`,
      body:
        resendTemplated?.body ??
        `A proforma invoice for ${proforma.billingPeriod} has been generated for ${proforma.tenant.name}. Estimated total: ₹${proforma.estimatedTotal}.`,
      details: [
        { label: 'Proforma number', value: proforma.proformaNumber },
        { label: 'Billing period', value: proforma.billingPeriod },
        { label: 'Customer', value: proforma.tenant.name },
        { label: 'Estimated total', value: `₹${proforma.estimatedTotal}` },
      ],
      tenantId: proforma.tenantId,
      proformaId: proforma.id,
      dedupeKey: `PROFORMA-RESEND-${proforma.id}-${Date.now()}`,
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'EMAIL_SENT',
      entityType: 'ProformaInvoice',
      entityId: proforma.id,
      tenantId: proforma.tenantId,
      after: { toEmail: contact.email, status: emailLog.status },
    });

    if (emailLog.status === 'FAILED') {
      throw new BadRequestException(emailLog.errorMessage ?? 'Could not send the email.');
    }

    return { status: emailLog.status, toEmail: contact.email };
  }

  async cancel(id: string, reason: unknown, adminId: string) {
    const proforma = await this.prisma.proformaInvoice.findUnique({ where: { id } });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status === 'CONVERTED') {
      throw new BadRequestException('This proforma has already been converted to an invoice.');
    }

    const note = optionalText(reason, 'Cancellation reason', 500);
    await this.prisma.$transaction(async (tx) => {
      const cancelled = await tx.proformaInvoice.updateMany({
        where: { id, status: { in: ['DRAFT', 'GENERATED', 'CONFIRMED'] } },
        data: { status: 'CANCELLED', notes: note ? `Cancelled: ${note}` : proforma.notes },
      });
      if (cancelled.count === 0) throw new BadRequestException('This proforma can no longer be cancelled.');
      await tx.proformaSchool.updateMany({ where: { proformaId: id }, data: { activeKey: null } });
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PROFORMA_CANCELLED',
      entityType: 'ProformaInvoice',
      entityId: id,
      tenantId: proforma.tenantId,
      before: { status: proforma.status },
      after: { status: 'CANCELLED' },
      reason: note,
    });

    return this.getById(id);
  }

  async convertToInvoice(proformaId: string, input: IssueInput, adminId: string) {
    if (input?.taxReviewed !== true) {
      throw new BadRequestException('Confirm that the commercial and tax details have been reviewed.');
    }
    const taxReviewNote = optionalText(input.taxReviewNote, 'Tax review note', 500);

    const proforma = await this.prisma.proformaInvoice.findUnique({
      where: { id: proformaId },
      include: {
        tenant: { include: { contacts: true } },
        items: { orderBy: { sortOrder: 'asc' } },
        invoice: true,
        schools: true,
        plan: true,
      },
    });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status !== 'CONFIRMED') {
      throw new BadRequestException('Only a confirmed proforma can be issued as a final invoice.');
    }
    if (proforma.invoice) {
      throw new BadRequestException('This proforma has already been converted to an invoice.');
    }
    if (!proforma.tenant) {
      throw new BadRequestException('This proforma has no school attached.');
    }

    const proformaSchool = proforma.schools[0];
    const subscription = proformaSchool
      ? await this.prisma.subscription.findUnique({ where: { id: proformaSchool.subscriptionId }, include: { plan: true } })
      : null;
    const plan = proforma.plan ?? subscription?.plan;
    if (!plan) throw new BadRequestException('The catalog item for this proforma no longer exists.');

    const tenant = proforma.tenant;
    const issueDate = new Date();
    const dueDate = new Date(issueDate);
    dueDate.setUTCDate(dueDate.getUTCDate() + plan.dueDays);

    const company = await this.settings.getRaw();
    if (!company.companyName?.trim()) {
      throw new BadRequestException('Add your company name in Application Settings before issuing invoices.');
    }

    const taxAmount = Number(proforma.taxAmount);
    const sellerGstin = company.companyGstin?.trim().toUpperCase() ?? '';
    const sellerState = gstStateCode(null, sellerGstin);
    const placeOfSupply = gstStateCode(tenant.stateCode, tenant.gstin);
    if (taxAmount > 0) {
      if (!sellerState) {
        throw new BadRequestException('Add a valid 15-character company GSTIN in Application Settings.');
      }
      if (!placeOfSupply) {
        throw new BadRequestException("Add the school's 2-digit GST state code (or its GSTIN) before issuing.");
      }
    }
    // Same state: CGST + SGST. Different state: IGST.
    const interState = taxAmount > 0 && sellerState !== placeOfSupply;
    const igstAmount = interState ? taxAmount : 0;
    const cgstAmount = interState ? 0 : round2(taxAmount / 2);
    const sgstAmount = interState ? 0 : round2(taxAmount - cgstAmount);

    const invoiceId = await this.createOnce(() => this.prisma.$transaction(async (tx) => {
      // Claims the proforma first, so it cannot be issued or cancelled by another request meanwhile.
      const claimed = await tx.proformaInvoice.updateMany({
        where: { id: proforma.id, status: 'CONFIRMED' },
        data: { status: 'CONVERTED' },
      });
      if (claimed.count === 0) throw new BadRequestException('This proforma is no longer awaiting issue.');

      if (!proforma.planId) {
        const alreadyBilled = await tx.invoice.findFirst({
          where: { tenantId: proforma.tenantId, billingPeriod: proforma.billingPeriod, status: { not: 'CANCELLED' } },
        });
        if (alreadyBilled) {
          throw new BadRequestException(`This period is already billed on invoice ${alreadyBilled.invoiceNumber}.`);
        }
      }

      const yearMonth = `${issueDate.getUTCFullYear()}${String(issueDate.getUTCMonth() + 1).padStart(2, '0')}`.slice(
        2,
      );
      const seqValue = await this.sequences.next('INVOICE', yearMonth, tx);
      const prefix = company.invoicePrefix?.trim() || 'INV';
      const yr = issueDate.getUTCFullYear();
      const mo = String(issueDate.getUTCMonth() + 1).padStart(2, '0');
      const invoiceNumber = `${prefix}-${yr}-${mo}-${String(seqValue).padStart(4, '0')}`;

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          billingAccountId: proforma.billingAccountId,
          tenantId: proforma.tenantId,
          billingScope: proforma.billingScope,
          proformaId: proforma.id,
          billingPeriod: proforma.billingPeriod,
          periodStart: proforma.periodStart,
          periodEnd: proforma.periodEnd,
          status: Number(proforma.estimatedTotal) === 0 ? 'PAID' : 'ISSUED',
          issueDate,
          dueDate,
          grossAmount: proforma.grossAmount,
          discountAmount: proforma.discountAmount,
          taxableAmount: proforma.taxableAmount,
          cgstAmount,
          sgstAmount,
          igstAmount,
          totalAmount: proforma.estimatedTotal,
          balanceDue: proforma.estimatedTotal,
          billToNameSnapshot: tenant.name,
          billToGstinSnapshot: tenant.gstin,
          billingAddressSnapshot: {
            addressLine1: tenant.addressLine1,
            addressLine2: tenant.addressLine2,
            city: tenant.city,
            state: tenant.state,
            postalCode: tenant.postalCode,
          },
          sellerSnapshot: {
            name: company.companyName.trim(),
            gstin: sellerGstin || null,
            pan: company.companyPan?.trim() || null,
            address: company.companyAddress?.trim() || null,
            state: company.companyState?.trim() || null,
            bankAccountName: company.bankAccountName?.trim() || null,
            bankName: company.bankName?.trim() || null,
            bankAccountNumber: company.bankAccountNumber?.trim() || null,
            bankIfsc: company.bankIfsc?.trim() || null,
            upiVpa: company.upiVpa?.trim() || null,
            logoUrl: company.logoUrl?.trim() || null,
          },
          placeOfSupply,
          sacCode: plan.sacCode,
          taxReviewedAt: issueDate,
          taxReviewNote,
          issuedById: adminId,
          issuedAt: issueDate,
        },
      });

      const invoiceSchool = proformaSchool && subscription ? await tx.invoiceSchool.create({
        data: {
          invoiceId: invoice.id,
          tenantId: tenant.id,
          subscriptionId: subscription.id,
          schoolNameSnapshot: tenant.name,
          periodStart: proforma.periodStart,
          periodEnd: proforma.periodEnd,
          studentCount: proformaSchool.studentCount,
          ratePerStudent: proformaSchool.ratePerStudent,
          grossAmount: proforma.grossAmount,
          discountAmount: proforma.discountAmount,
          taxableAmount: proforma.taxableAmount,
          cgstAmount,
          sgstAmount,
          igstAmount,
          totalAmount: proforma.estimatedTotal,
          activeKey: `${subscription.id}:${proforma.periodStart.toISOString().slice(0, 10)}`,
        },
      }) : null;

      for (const item of proforma.items) {
        await tx.invoiceItem.create({
          data: {
            invoiceId: invoice.id,
            invoiceSchoolId: invoiceSchool?.id ?? null,
            itemType: item.itemType,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            amount: item.amount,
            sortOrder: item.sortOrder,
          },
        });
      }

      return invoice.id;
    }));

    await this.auditLog.record({
      actorId: adminId,
      action: 'INVOICE_ISSUED',
      entityType: 'Invoice',
      entityId: invoiceId,
      tenantId: proforma.tenantId,
      after: { fromProforma: proforma.proformaNumber, totalAmount: proforma.estimatedTotal },
    });

    return invoiceId;
  }

  /** Turns a unique-key clash from a simultaneous request into a readable error. */
  private async createOnce<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new BadRequestException('This school and period is already being billed. Refresh and check.');
      }
      throw error;
    }
  }

  /**
   * The rate agreed on the subscription applies. Only a rate set for this school
   * after the subscription was created replaces it; plan and account rates only
   * pre-fill new subscriptions.
   */
  private async resolveRate(subscription: Subscription, periodStart: Date): Promise<number> {
    const tenantRate = await this.prisma.billingRate.findFirst({
      where: {
        planId: subscription.planId,
        tenantId: subscription.tenantId,
        createdAt: { gt: subscription.createdAt },
        effectiveFrom: { lte: periodStart },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (tenantRate) return Number(tenantRate.ratePerStudent);

    return Number(subscription.ratePerStudent);
  }
}
