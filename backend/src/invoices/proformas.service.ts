import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { DiscountType, Subscription, Prisma, ProductEngagement, BillingPlan, Tenant } from '@prisma/client';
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
import { MAX_INVOICE_NUMBER, MAX_INVOICE_PREFIX } from '../common/document-numbers.js';
import { istToday } from '../common/dates.js';

interface GenerateProformaInput {
  tenantId?: string;
  planId?: string;
  engagementId?: string;
  additionalEngagementIds?: string[];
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

// Allocate the invoice discount proportionally before applying each product's own GST.
function lineTax(lines: { amount: unknown; taxRate: unknown }[], gross: number, discount: number) {
  if (!gross) return 0;
  let subtotal = 0;
  let allocated = 0;
  let tax = 0;
  for (const line of lines) {
    const amount = Number(line.amount);
    subtotal = round2(subtotal + amount);
    const cumulative = round2(discount * subtotal / gross);
    const share = round2(cumulative - allocated);
    allocated = cumulative;
    tax += round2((amount - share) * Number(line.taxRate) / 100);
  }
  return round2(tax);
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
      include: {
        tenant: true, items: { orderBy: { sortOrder: 'asc' } }, invoice: true,
        discounts: { where: { status: 'APPROVED' }, take: 1 },
      },
    });
    if (!p) throw new NotFoundException('Proforma not found.');

    return {
      id: p.id,
      proformaNumber: p.proformaNumber,
      schoolName: p.tenant?.name ?? '—',
      tenantId: p.tenantId,
      updatesEngagement: !!p.engagementId && !p.installmentScheduleId,
      billingPeriod: p.billingPeriod,
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
      status: p.status,
      grossAmount: p.grossAmount,
      discountAmount: p.discountAmount,
      discountPercent: p.discounts?.[0]?.discountType === 'PERCENTAGE' ? Number(p.discounts[0].value) : null,
      taxableAmount: p.taxableAmount,
      taxAmount: p.taxAmount,
      estimatedTotal: p.estimatedTotal,

      invoiceId: p.invoice?.id ?? null,
      invoiceNumber: p.invoice?.invoiceNumber ?? null,
      previousVersionData: p.previousVersionData ?? null,
      items: p.items.map((item) => ({
        id: item.id,
        taxRate: item.taxRate,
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

    const extra = input.additionalEngagementIds ?? [];
    if (!Array.isArray(extra) || extra.some(id => typeof id !== 'string' || !id.trim()) ||
        (extra.length && (!input.engagementId || input.planId || input.installmentNumber != null)) ||
        new Set([input.engagementId, ...extra]).size !== extra.length + 1) {
      throw new BadRequestException('Select distinct purchases for one customer.');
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
      if (plan.catalogGroup === 'RECURRING_OFFERING') {
        throw new BadRequestException('Recurring catalog items must be billed through a subscription.');
      }
      return this.generateOneTime(input as GenerateProformaInput & { tenantId: string }, tenant, plan, adminId);
    }

    const subscription = await this.prisma.subscription.findFirst({
      where: { tenantId: input.tenantId, status: 'ACTIVE' },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });

    // Fall back to the most recent active engagement when no traditional subscription exists.
    if (!subscription) {
      const engagement = await this.prisma.productEngagement.findFirst({
        where: { tenantId: input.tenantId, status: 'ACTIVE' },
        orderBy: { startDate: 'desc' },
      });
      if (!engagement) throw new BadRequestException('This school has no active subscription or engagement.');
      return this.generateFromEngagement({ ...input, engagementId: engagement.id }, adminId);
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
    const ratePerStudent = this.resolveRate(subscription);
    const grossAmount = round2(studentCount * ratePerStudent);
    const gstRate = 0;
    const { discountAmount, discountReason, taxableAmount, taxAmount, estimatedTotal } =
      this.totals(input, grossAmount, gstRate);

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

      await this.saveDiscount(tx, created.id, input, adminId, discountAmount, discountReason, proformaSchool.id);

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

    await this.auditDiscount(proforma.id, tenant.id, input, adminId, discountAmount, discountReason);
    return this.getById(proforma.id);
  }

  private totals(input: GenerateProformaInput, grossAmount: number, gstRate: number) {
    if (grossAmount > MAX_MONEY) throw new BadRequestException('The billed amount is too large.');
    let discountAmount = 0;
    let discountReason: string | null = null;
    if (input.discountType != null || input.discountValue != null) {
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
    const taxAmount = round2((taxableAmount * gstRate) / 100);
    const estimatedTotal = round2(taxableAmount + taxAmount);

    return { discountAmount, discountReason, taxableAmount, taxAmount, estimatedTotal };
  }

  private async saveDiscount(tx: Prisma.TransactionClient, proformaId: string, input: GenerateProformaInput,
    adminId: string, discountAmount: number, discountReason: string | null, proformaSchoolId?: string, sortOrder = 1) {
    if (discountAmount > 0) {
      await tx.proformaItem.create({
        data: {
          proformaId,
          proformaSchoolId,
          itemType: 'DISCOUNT',
          description: discountReason!,
          quantity: 1,
          unitPrice: -discountAmount,
          amount: -discountAmount,
          sortOrder,
        },
      });

      await tx.discountApproval.create({
        data: {
          proformaId,
          proformaSchoolId,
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
  }

  private async auditDiscount(proformaId: string, tenantId: string, input: GenerateProformaInput,
    adminId: string, discountAmount: number, discountReason: string | null) {
    if (discountAmount > 0) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'DISCOUNT_APPLIED',
        entityType: 'ProformaInvoice',
        entityId: proformaId,
        tenantId: tenantId,
        after: { discountType: input.discountType, discountValue: input.discountValue, discountAmount },
        reason: discountReason,
      });
    }
  }

  private async generateFromEngagement(input: GenerateProformaInput, adminId: string) {
    const ids = [input.engagementId!, ...(input.additionalEngagementIds ?? [])];
    const purchases = await this.prisma.productEngagement.findMany({
      where: { id: { in: ids } },
      include: {
        tenant: true, plan: true,
        countChanges: {
          where: { appliesTo: 'THIS_PERIOD', billingPeriod: input.billingPeriod, status: 'APPROVED' },
          orderBy: { decidedAt: 'desc' }, take: 1,
        },
      },
    });
    const engagement = purchases.find(e => e.id === input.engagementId);
    if (!engagement) throw new NotFoundException('Engagement not found.');
    if (engagement.status === 'CANCELLED') throw new BadRequestException('This engagement has been cancelled.');
    if (engagement.status === 'SUSPENDED') throw new BadRequestException('This engagement is currently paused.');
    if (engagement.status === 'COMPLETED') throw new BadRequestException('This engagement is already completed.');

    const plan = engagement.plan;
    const tenant = engagement.tenant;
    if (!tenant) throw new BadRequestException('This engagement has no customer attached.');

    const { periodStart, periodEnd } = periodBounds(input.billingPeriod);

    if (tenant.status !== 'ACTIVE' || (input.tenantId && tenant.id !== input.tenantId)) {
      throw new BadRequestException('Select an active customer matching this subscription.');
    }
    if (purchases.length !== ids.length || purchases.some(e => e.tenantId !== tenant.id || e.status !== 'ACTIVE')) {
      throw new BadRequestException('Every purchase must be active and belong to the selected customer.');
    }
    if (ids.length > 1 && purchases.some(e => e.chargeType === 'INSTALLMENT' || e.chargeType === 'CUSTOM')) {
      throw new BadRequestException('Bill scheduled payments individually by installment.');
    }
    if (engagement.chargeType === 'INSTALLMENT' || engagement.chargeType === 'CUSTOM') {
      return this.generateInstallmentProforma(engagement, plan, tenant, input, periodStart, periodEnd, adminId);
    }

    if (input.installmentNumber != null) throw new BadRequestException('This subscription has no installments.');

    const existing = await this.prisma.proformaInvoice.findFirst({
      where: {
        OR: [{ engagementId: { in: ids } }, { items: { some: { engagementId: { in: ids } } } }],
        billingPeriod: input.billingPeriod,
        status: { notIn: ['CANCELLED', 'SUPERSEDED'] },
      },
    });
    if (existing) {
      throw new BadRequestException(`A proforma already exists for a selected purchase and period (${existing.proformaNumber}).`);
    }

    const lines = ids.map((id, sortOrder) => {
      const e = purchases.find(row => row.id === id)!;
      const quantity = e.countChanges[0]?.newCount ?? e.quantity;
      return {
        engagementId: e.id, billingKey: `eng:${e.id}:${input.billingPeriod}`,
        description: e.plan.name + (quantity > 1 ? ` \u00d7 ${quantity}` : ''),
        quantity, unitPrice: e.agreedRate, amount: round2(Number(e.agreedRate) * quantity),
        taxRate: Number(e.agreedGstRate ?? 0), sacCode: e.plan.sacCode, sortOrder,
      };
    });
    const grossAmount = round2(lines.reduce((sum, item) => sum + item.amount, 0));
    const { discountAmount, discountReason, taxableAmount } = this.totals(input, grossAmount, 0);
    const taxAmount = lineTax(lines, grossAmount, discountAmount);
    const estimatedTotal = round2(taxableAmount + taxAmount);

    const proforma = await this.createOnce(() => this.prisma.$transaction(async (tx) => {
      const seqValue = await this.sequences.next('PROFORMA', input.billingPeriod, tx);
      const created = await tx.proformaInvoice.create({
        data: {
          proformaNumber: `PRO-${input.billingPeriod}-${String(seqValue).padStart(4, '0')}`,
          billingAccountId: tenant.billingAccountId,
          tenantId: tenant.id,
          engagementId: engagement.id,
          billingKey: `eng:${engagement.id}:${input.billingPeriod}`,
          planId: plan.id,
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
      await tx.proformaItem.createMany({
        data: lines.map(line => ({ ...line, proformaId: created.id, itemType: 'CATALOG_ITEM' as const })),
      });
      await this.saveDiscount(tx, created.id, input, adminId, discountAmount, discountReason, undefined, lines.length);
      if (taxAmount > 0) {
        await tx.proformaItem.create({
          data: {
            proformaId: created.id, itemType: 'TAX',
            description: lines.length === 1 ? `GST @ ${lines[0].taxRate}%` : 'GST',
            quantity: 1, unitPrice: taxAmount, amount: taxAmount, sortOrder: lines.length + 1,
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

    await this.auditDiscount(proforma.id, tenant.id, input, adminId, discountAmount, discountReason);
    return this.getById(proforma.id);
  }

  private async generateInstallmentProforma(
    engagement: ProductEngagement, plan: BillingPlan, tenant: Tenant,
    input: GenerateProformaInput, periodStart: Date, periodEnd: Date, adminId: string,
  ) {
    let installmentNumber = input.installmentNumber;
    if (installmentNumber == null && engagement.chargeType === 'CUSTOM') {
      const count = await this.prisma.installmentSchedule.count({ where: { engagementId: engagement.id } });
      if (count === 1) installmentNumber = 1;
    }
    if (!installmentNumber || !Number.isInteger(installmentNumber) || installmentNumber < 1) {
      throw new BadRequestException('Select the subscription and installment to bill.');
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
    const gstRate = Number(engagement.agreedGstRate ?? 0);
    const { discountAmount, discountReason, taxableAmount, taxAmount, estimatedTotal } =
      this.totals(input, grossAmount, gstRate);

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
          discountAmount,
          taxableAmount,
          taxAmount,
          estimatedTotal,
          createdById: adminId,
        },
      });
      await tx.proformaItem.create({
        data: {
          proformaId: created.id,
          itemType: 'CATALOG_ITEM',
          description: `${plan.name} — Installment ${installmentNumber}`,
          quantity: 1,
          unitPrice: schedule.amount,
          amount: grossAmount,
          sortOrder: 0,
        },
      });
      await this.saveDiscount(tx, created.id, input, adminId, discountAmount, discountReason);
      if (taxAmount > 0) {
        await tx.proformaItem.create({
          data: {
            proformaId: created.id, itemType: 'TAX',
            description: `GST @ ${gstRate}%`, quantity: 1,
            unitPrice: taxAmount, amount: taxAmount, sortOrder: 2,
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

    await this.auditDiscount(proforma.id, tenant.id, input, adminId, discountAmount, discountReason);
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

    const defaultSubPlan = await this.prisma.subscriptionPlan.findFirst({
      where: { planId: plan.id, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    const unitRate = Number(defaultSubPlan?.baseRate ?? 0);
    if (unitRate <= 0) throw new BadRequestException('No subscription plan with a base rate exists for this item. Create one first.');
    const grossAmount = round2(quantity * unitRate);
    const gstRate = Number(defaultSubPlan?.gstRate ?? 0);
    const { discountAmount, discountReason, taxableAmount, taxAmount, estimatedTotal } =
      this.totals(input, grossAmount, gstRate);
    const proforma = await this.createOnce(() => this.prisma.$transaction(async (tx) => {
      const seqValue = await this.sequences.next('PROFORMA', input.billingPeriod, tx);
      const created = await tx.proformaInvoice.create({ data: {
        proformaNumber: `PRO-${input.billingPeriod}-${String(seqValue).padStart(4, '0')}`,
        billingAccountId: tenant.billingAccountId, tenantId: tenant.id, planId: plan.id,
        billingKey: `item:${tenant.id}:${plan.id}:${input.billingPeriod}`,
        billingScope: 'SINGLE_SCHOOL', billingPeriod: input.billingPeriod, periodStart, periodEnd,
        status: 'GENERATED', grossAmount, discountAmount, taxableAmount,
        taxAmount, estimatedTotal, createdById: adminId,
      }});
      await tx.proformaItem.create({ data: {
        proformaId: created.id, itemType: 'CATALOG_ITEM', description: plan.name,
        quantity, unitPrice: unitRate, amount: grossAmount, sortOrder: 0,
      }});
      await this.saveDiscount(tx, created.id, input, adminId, discountAmount, discountReason);
      if (taxAmount > 0) await tx.proformaItem.create({ data: {
        proformaId: created.id, itemType: 'TAX', description: `GST @ ${gstRate}%`,
        quantity: 1, unitPrice: taxAmount, amount: taxAmount, sortOrder: 2,
      }});
      return created;
    }));
    await this.auditLog.record({ actorId: adminId, action: 'PROFORMA_GENERATED', entityType: 'ProformaInvoice', entityId: proforma.id, tenantId: tenant.id, after: { proformaNumber: proforma.proformaNumber, planId: plan.id, estimatedTotal } });
    await this.auditDiscount(proforma.id, tenant.id, input, adminId, discountAmount, discountReason);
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
    const tenantId = await this.prisma.$transaction(async (tx) => {
      const proforma = await tx.proformaInvoice.findUnique({
        where: { id },
        include: { items: true, discounts: { where: { status: 'APPROVED' } } },
      });
      if (!proforma) throw new NotFoundException('Proforma not found.');
      if (proforma.status === 'CANCELLED') throw new BadRequestException('Cannot edit a cancelled proforma.');

      // Validate + update proforma number
      if (input.proformaNumber !== undefined) {
        const num = input.proformaNumber.trim();
        if (!num) throw new BadRequestException('Proforma number is required.');
        if (num !== proforma.proformaNumber) {
          const taken = await tx.proformaInvoice.findFirst({ where: { proformaNumber: num, id: { not: id } } });
          if (taken) throw new BadRequestException(`Proforma number "${num}" is already in use.`);
          await tx.proformaInvoice.update({ where: { id }, data: { proformaNumber: num } });
        }
      }

      // Update items
      if (input.items?.length) {
        // Snapshot current state before every edit — builds a full revision history
        const currentItems = await tx.proformaItem.findMany({ where: { proformaId: id }, orderBy: { sortOrder: 'asc' } });
        const editor = await tx.adminUser.findUnique({ where: { id: adminId }, select: { name: true } });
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
        // Prepend snapshot to revision history (most-recent first)
        const existingHistory = Array.isArray(proforma.previousVersionData) ? proforma.previousVersionData as object[] : [];
        await tx.proformaInvoice.update({
          where: { id },
          data: { previousVersionData: [snapshot, ...existingHistory] },
        });

        // Load the proformaSchool to find the linked subscription
        const proformaSchool = await tx.proformaSchool.findFirst({ where: { proformaId: id } });
        let itemsActuallyChanged = false;

        for (const change of input.items) {
          const existing = proforma.items.find((i) => i.id === change.id);
          if (!existing || existing.itemType === 'TAX' || existing.itemType === 'DISCOUNT') continue;

          const qty = change.quantity ?? Number(existing.quantity);
          const unitPrice = change.unitPrice ?? Number(existing.unitPrice);
          if (qty <= 0) throw new BadRequestException('Quantity must be greater than zero.');
          if (!Number.isFinite(unitPrice)) throw new BadRequestException('Unit price is invalid.');

          let description = change.description?.trim() ?? existing.description;
          const amount = round2(qty * unitPrice);

          const qtyChanged = qty !== Number(existing.quantity);
          const rateChanged = unitPrice !== Number(existing.unitPrice);
          // An installment line represents one payment, not the subscription terms.
          const sourceId = existing.engagementId ?? proforma.engagementId;
          if (sourceId && !proforma.installmentScheduleId &&
              existing.itemType === 'CATALOG_ITEM' && (qtyChanged || rateChanged)) {
            if (!Number.isInteger(qty) || qty > 1_000_000) {
              throw new BadRequestException('Quantity must be a whole number between 1 and 1,000,000.');
            }
            positiveMoney(unitPrice, 'Unit price');
            if (description === existing.description) {
              const name = description.replace(/ × \d+$/, '');
              description = qty > 1 ? `${name} × ${qty}` : name;
            }
            // Editing the price of a temporary count must not make that count permanent.
            const temporaryCount = proforma.billingPeriod && await tx.subscriptionCountChange.findFirst({
              where: { engagementId: sourceId, appliesTo: 'THIS_PERIOD', billingPeriod: proforma.billingPeriod, status: 'APPROVED' },
              select: { id: true },
            });
            await tx.productEngagement.update({
              where: { id: sourceId },
              data: {
                ...(change.quantity !== undefined && !temporaryCount ? { quantity: qty } : {}),
                ...(change.unitPrice !== undefined ? { agreedRate: unitPrice } : {}),
              },
            });
          }
          const descChanged = description !== existing.description;
          if (qtyChanged || rateChanged || descChanged) itemsActuallyChanged = true;

          await tx.proformaItem.update({
            where: { id: change.id },
            data: { description, quantity: qty, unitPrice, amount },
          });

          // Sync subscription student count and rate when SUBSCRIPTION line is changed
          if (existing.itemType === 'SUBSCRIPTION' && proformaSchool) {

            if (qtyChanged || rateChanged) {
              const newGross = round2(qty * unitPrice);
              await tx.proformaSchool.update({
                where: { id: proformaSchool.id },
                data: {
                  studentCount: qty,
                  ratePerStudent: unitPrice,
                  grossAmount: newGross,
                },
              });

              // Update the subscription so Customer page + Student Count Management reflect the change
              await tx.subscription.update({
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
        const updatedItems = await tx.proformaItem.findMany({ where: { proformaId: id }, orderBy: { sortOrder: 'asc' } });
        const grossAmount = round2(
          updatedItems
            .filter((i) => i.itemType !== 'DISCOUNT' && i.itemType !== 'TAX')
            .reduce((s, i) => s + Number(i.amount), 0),
        );
        const approval = proforma.discounts?.[0];
        const discountAmount = approval?.discountType === 'PERCENTAGE'
          ? round2(grossAmount * Number(approval.value) / 100)
          : Number(proforma.discountAmount);
        if (discountAmount > grossAmount) throw new BadRequestException('Discount exceeds the revised amount.');
        if (approval && discountAmount !== Number(proforma.discountAmount)) {
          await tx.discountApproval.update({ where: { id: approval.id }, data: { computedAmount: discountAmount } });
          await tx.proformaItem.updateMany({
            where: { proformaId: id, itemType: 'DISCOUNT' },
            data: { amount: -discountAmount, unitPrice: -discountAmount },
          });
        }
        const taxableAmount = round2(Math.max(0, grossAmount - discountAmount));
        const origTaxable = Number(proforma.taxableAmount);
        const gstRate = origTaxable > 0 ? round2((Number(proforma.taxAmount) / origTaxable) * 100) : 0;
        const taxedLines = updatedItems.filter(i => i.itemType === 'CATALOG_ITEM' && i.taxRate != null);
        const taxAmount = taxedLines.length ? lineTax(taxedLines, grossAmount, discountAmount) : round2((taxableAmount * gstRate) / 100);
        const estimatedTotal = round2(taxableAmount + taxAmount);

        // Update TAX line item if present
        const taxItem = updatedItems.find((i) => i.itemType === 'TAX');
        if (taxItem) {
          await tx.proformaItem.update({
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
          const taken = await tx.proformaInvoice.findFirst({
            where: { proformaNumber: finalNumber, id: { not: id } },
          });
          if (taken) finalNumber = proforma.proformaNumber; // keep original if clash
        }

        await tx.proformaInvoice.update({
          where: { id },
          data: { grossAmount, discountAmount, taxableAmount, taxAmount, estimatedTotal, proformaNumber: finalNumber },
        });
      }
      return proforma.tenantId;
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PROFORMA_UPDATED',
      entityType: 'ProformaInvoice',
      entityId: id,
      tenantId,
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
      throw new ServiceUnavailableException(emailLog.errorMessage ?? 'Email delivery is unavailable. Check the SMTP/ZeptoMail configuration.');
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
        data: { status: 'CANCELLED', billingKey: null, installmentScheduleId: null, notes: note ? `Cancelled: ${note}` : proforma.notes },
      });
      if (cancelled.count === 0) throw new BadRequestException('This proforma can no longer be cancelled.');
      await tx.proformaItem.updateMany({ where: { proformaId: id }, data: { billingKey: null } });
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
        items: { orderBy: { sortOrder: 'asc' }, include: { engagement: { select: { dueDays: true } } } },
        invoice: true,
        schools: true,
        engagement: { select: { dueDays: true } },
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
    // Today in India, so an invoice issued after midnight IST carries that date and month.
    const issueDate = istToday();
    const dueDate = new Date(issueDate);
    const terms = proforma.items.flatMap(item => item.engagement ? [item.engagement.dueDays] : []);
    dueDate.setUTCDate(dueDate.getUTCDate() + (terms.length ? Math.min(...terms) : proforma.engagement?.dueDays ?? 30));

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
      if (invoiceNumber.length > MAX_INVOICE_NUMBER) {
        throw new BadRequestException(
          `The invoice number ${invoiceNumber} is longer than ${MAX_INVOICE_NUMBER} characters. Shorten the invoice prefix in Application Settings to ${MAX_INVOICE_PREFIX} characters or fewer.`,
        );
      }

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
          sacCode: terms.length > 1 ? null : plan.sacCode,
          taxReviewedAt: new Date(),
          taxReviewNote,
          issuedById: adminId,
          issuedAt: new Date(),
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
            taxRate: item.taxRate,
            sacCode: item.sacCode,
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
  private resolveRate(subscription: Subscription): number {
    return Number(subscription.ratePerStudent);
  }
}
