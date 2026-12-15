import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { DiscountType, Subscription, BillingPlan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NumberSequenceService } from '../common/number-sequence.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { MailService } from '../emails/mail.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';

interface GenerateProformaInput {
  tenantId: string;
  billingPeriod: string;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function periodBounds(billingPeriod: string) {
  const [year, month] = billingPeriod.split('-').map(Number);
  const periodStart = new Date(Date.UTC(year, month - 1, 1));
  const periodEnd = new Date(Date.UTC(year, month, 0));
  return { periodStart, periodEnd };
}

@Injectable()
export class ProformasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequences: NumberSequenceService,
    private readonly auditLog: AuditLogService,
    private readonly mail: MailService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
  ) {}

  async list() {
    const proformas = await this.prisma.proformaInvoice.findMany({
      include: { tenant: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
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
    if (!input.tenantId) throw new BadRequestException('Select a school.');
    if (!/^\d{4}-\d{2}$/.test(input.billingPeriod ?? '')) {
      throw new BadRequestException('Billing period must be in YYYY-MM format.');
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: input.tenantId },
      include: { contacts: true },
    });
    if (!tenant) throw new NotFoundException('School not found.');

    const subscription = await this.prisma.subscription.findFirst({
      where: { tenantId: input.tenantId, status: 'ACTIVE' },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) throw new BadRequestException('This school has no active subscription.');

    const existing = await this.prisma.proformaInvoice.findFirst({
      where: { tenantId: input.tenantId, billingPeriod: input.billingPeriod, status: { not: 'CANCELLED' } },
    });
    if (existing) {
      throw new BadRequestException(
        `A proforma already exists for this school and period (${existing.proformaNumber}).`,
      );
    }

    const { periodStart, periodEnd } = periodBounds(input.billingPeriod);
    const studentCount = subscription.currentStudentCount;
    const ratePerStudent = await this.resolveRate(subscription, periodStart);
    const grossAmount = round2(studentCount * ratePerStudent);

    let discountAmount = 0;
    const hasDiscount = Boolean(input.discountType && input.discountValue);
    if (hasDiscount) {
      discountAmount =
        input.discountType === 'PERCENTAGE'
          ? round2((grossAmount * input.discountValue!) / 100)
          : round2(Math.min(input.discountValue!, grossAmount));
    }

    const taxableAmount = round2(grossAmount - discountAmount);
    const gstRate = Number(subscription.plan.gstRate ?? 0);
    const taxAmount = round2((taxableAmount * gstRate) / 100);
    const estimatedTotal = round2(taxableAmount + taxAmount);

    const proforma = await this.prisma.$transaction(async (tx) => {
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
        },
      });

      await tx.proformaItem.create({
        data: {
          proformaId: created.id,
          proformaSchoolId: proformaSchool.id,
          itemType: 'SUBSCRIPTION',
          description: `Subscription fee — ${studentCount} students @ ₹${ratePerStudent}/student`,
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
            description: input.discountReason?.trim() || 'Discount',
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
            reason: input.discountReason?.trim() || 'Discount approved at proforma generation.',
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
    });

    if (discountAmount > 0) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'DISCOUNT_APPLIED',
        entityType: 'ProformaInvoice',
        entityId: proforma.id,
        tenantId: tenant.id,
        after: { discountType: input.discountType, discountValue: input.discountValue, discountAmount },
        reason: input.discountReason?.trim() || null,
      });
    }

    const proformaContact = tenant.contacts.find((c) => c.receivesInvoices) ?? tenant.contacts[0] ?? null;
    if (proformaContact?.email) {
      const vars = {
        proformaNumber: proforma.proformaNumber,
        customerName: tenant.name,
        billingPeriod: input.billingPeriod,
        estimatedTotal: String(estimatedTotal),
      };
      const templated = await this.templateDefinitions.render('PROFORMA_GENERATED', vars);
      await this.mail.send({
        type: 'PROFORMA',
        toEmail: proformaContact.email,
        subject: templated?.subject ?? `Proforma invoice ${proforma.proformaNumber} — ${tenant.name}`,
        body:
          templated?.body ??
          `A proforma invoice for ${input.billingPeriod} has been generated for ${tenant.name}. Estimated total: ₹${estimatedTotal}.`,
        details: [
          { label: 'Proforma number', value: proforma.proformaNumber },
          { label: 'Billing period', value: input.billingPeriod },
          { label: 'Customer', value: tenant.name },
          { label: 'Estimated total', value: `₹${estimatedTotal}` },
        ],
        tenantId: tenant.id,
        proformaId: proforma.id,
        dedupeKey: `PROFORMA-${proforma.id}`,
      });
    }

    return this.getById(proforma.id);
  }

  async confirm(id: string, adminId: string) {
    const proforma = await this.prisma.proformaInvoice.findUnique({ where: { id } });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status !== 'GENERATED') {
      throw new BadRequestException('Only a generated proforma can be confirmed.');
    }

    await this.prisma.proformaInvoice.update({
      where: { id },
      data: { status: 'CONFIRMED', confirmedById: adminId, confirmedAt: new Date() },
    });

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

  async cancel(id: string, reason: string) {
    const proforma = await this.prisma.proformaInvoice.findUnique({ where: { id } });
    if (!proforma) throw new NotFoundException('Proforma not found.');
    if (proforma.status === 'CONVERTED') {
      throw new BadRequestException('This proforma has already been converted to an invoice.');
    }

    await this.prisma.proformaInvoice.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        notes: reason?.trim() ? `Cancelled: ${reason.trim()}` : proforma.notes,
      },
    });

    return this.getById(id);
  }

  async convertToInvoice(proformaId: string, adminId: string) {
    const proforma = await this.prisma.proformaInvoice.findUnique({
      where: { id: proformaId },
      include: {
        tenant: { include: { contacts: true } },
        items: { orderBy: { sortOrder: 'asc' } },
        invoice: true,
        schools: true,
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
    if (!proformaSchool) throw new BadRequestException('This proforma has no school line to convert.');

    const subscription = await this.prisma.subscription.findUnique({
      where: { id: proformaSchool.subscriptionId },
      include: { plan: true },
    });
    if (!subscription) throw new BadRequestException('The subscription for this proforma no longer exists.');

    const tenant = proforma.tenant;
    const issueDate = new Date();
    const dueDate = new Date(issueDate);
    dueDate.setUTCDate(dueDate.getUTCDate() + subscription.plan.dueDays);

    // GST split placeholder: the seller's registered state isn't configured yet
    // (Settings module), so we split evenly as CGST+SGST. A real deployment should
    // compare the seller's state to the school's place of supply and use IGST when
    // they differ.
    const taxAmount = Number(proforma.taxAmount);
    const cgstAmount = round2(taxAmount / 2);
    const sgstAmount = round2(taxAmount - cgstAmount);

    const invoiceId = await this.prisma.$transaction(async (tx) => {
      const yearMonth = `${issueDate.getUTCFullYear()}${String(issueDate.getUTCMonth() + 1).padStart(2, '0')}`.slice(
        2,
      );
      const seqValue = await this.sequences.next('INVOICE', yearMonth, tx);
      const invoiceNumber = `INV${yearMonth}${String(seqValue).padStart(4, '0')}`;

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
          status: 'ISSUED',
          issueDate,
          dueDate,
          grossAmount: proforma.grossAmount,
          discountAmount: proforma.discountAmount,
          taxableAmount: proforma.taxableAmount,
          cgstAmount,
          sgstAmount,
          igstAmount: 0,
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
          sellerSnapshot: { name: 'Cortex IOS', note: 'Configure company details in Settings.' },
          issuedById: adminId,
          issuedAt: issueDate,
        },
      });

      const invoiceSchool = await tx.invoiceSchool.create({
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
          igstAmount: 0,
          totalAmount: proforma.estimatedTotal,
        },
      });

      for (const item of proforma.items) {
        await tx.invoiceItem.create({
          data: {
            invoiceId: invoice.id,
            invoiceSchoolId: invoiceSchool.id,
            itemType: item.itemType,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            amount: item.amount,
            sortOrder: item.sortOrder,
          },
        });
      }

      await tx.proformaInvoice.update({ where: { id: proforma.id }, data: { status: 'CONVERTED' } });

      return invoice.id;
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'INVOICE_ISSUED',
      entityType: 'Invoice',
      entityId: invoiceId,
      tenantId: proforma.tenantId,
      after: { fromProforma: proforma.proformaNumber, totalAmount: proforma.estimatedTotal },
    });

    const invoiceContact =
      proforma.tenant.contacts.find((c) => c.receivesInvoices) ?? proforma.tenant.contacts[0] ?? null;
    if (invoiceContact?.email) {
      const issuedInvoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId } });
      const invoiceVars = {
        invoiceNumber: issuedInvoice?.invoiceNumber ?? '—',
        customerName: proforma.tenant.name,
        billingPeriod: proforma.billingPeriod,
        totalDue: String(proforma.estimatedTotal),
        dueDate: issuedInvoice?.dueDate?.toISOString().slice(0, 10) ?? '—',
      };
      const invoiceTemplated = await this.templateDefinitions.render('INVOICE_ISSUED', invoiceVars);
      await this.mail.send({
        type: 'INVOICE',
        toEmail: invoiceContact.email,
        subject: invoiceTemplated?.subject ?? `Invoice ${issuedInvoice?.invoiceNumber} — ${proforma.tenant.name}`,
        body:
          invoiceTemplated?.body ??
          `Invoice ${issuedInvoice?.invoiceNumber} for ${proforma.billingPeriod} has been issued to ${proforma.tenant.name}. Total due: ₹${proforma.estimatedTotal}.`,
        details: [
          { label: 'Invoice number', value: issuedInvoice?.invoiceNumber ?? '—' },
          { label: 'Billing period', value: proforma.billingPeriod },
          { label: 'Customer', value: proforma.tenant.name },
          { label: 'Total due', value: `₹${proforma.estimatedTotal}` },
          ...(issuedInvoice?.dueDate
            ? [{ label: 'Due date', value: issuedInvoice.dueDate.toISOString().slice(0, 10) }]
            : []),
        ],
        amountDue: Number(issuedInvoice?.totalAmount ?? proforma.estimatedTotal),
        tenantId: proforma.tenantId,
        invoiceId,
        dedupeKey: `INVOICE-${invoiceId}`,
      });
    }

    return invoiceId;
  }

  private async resolveRate(
    subscription: Subscription & { plan: BillingPlan },
    periodStart: Date,
  ): Promise<number> {
    const tenantRate = await this.prisma.billingRate.findFirst({
      where: {
        planId: subscription.planId,
        tenantId: subscription.tenantId,
        effectiveFrom: { lte: periodStart },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (tenantRate) return Number(tenantRate.ratePerStudent);

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: subscription.tenantId },
      select: { billingAccountId: true },
    });
    const accountRate = tenant
      ? await this.prisma.billingRate.findFirst({
          where: {
            planId: subscription.planId,
            billingAccountId: tenant.billingAccountId,
            tenantId: null,
            effectiveFrom: { lte: periodStart },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
          },
          orderBy: { effectiveFrom: 'desc' },
        })
      : null;
    if (accountRate) return Number(accountRate.ratePerStudent);

    const planRate = await this.prisma.billingRate.findFirst({
      where: {
        planId: subscription.planId,
        tenantId: null,
        billingAccountId: null,
        effectiveFrom: { lte: periodStart },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (planRate) return Number(planRate.ratePerStudent);

    return Number(subscription.ratePerStudent);
  }
}
