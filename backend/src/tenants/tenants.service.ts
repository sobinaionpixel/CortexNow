import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { TenantStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { CredentialsService } from '../auth/credentials.service.js';

interface ContactInput {
  name: string;
  email: string;
  phone?: string;
  designation?: string;
  isPrimary?: boolean;
  receivesInvoices?: boolean;
  receivesReceipts?: boolean;
}

interface SchoolInput {
  code: string;
  name: string;
  legalName?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  stateCode?: string;
  postalCode?: string;
  gstin?: string;
  pan?: string;
  cortexReference?: string;
  notes?: string;
  customerCategoryId?: string | null;
  contacts: ContactInput[];
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_STATUSES: TenantStatus[] = ['ACTIVE', 'SUSPENDED', 'CLOSED'];

function blank(value?: string | null) {
  return value && value.trim() !== '' ? value.trim() : null;
}

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly credentials: CredentialsService,
  ) {}

  /** Sends the "Customer welcome" email (with a payment-portal password setup link) to a customer's primary contact. Manual, from the All Customers page's mail icon. */
  async sendWelcomeEmail(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: { contacts: { where: { isPrimary: true, isActive: true }, take: 1 } },
    });
    if (!tenant) throw new NotFoundException('Customer not found.');
    const contact = tenant.contacts[0];
    if (!contact) throw new BadRequestException('This customer has no primary contact to email.');

    await this.credentials.sendCustomerWelcomeEmail(tenant.id, contact.name, contact.email);
    return { message: 'Welcome email sent.' };
  }

  async listFeatures(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant not found.');
    const features = await this.prisma.feature.findMany({ orderBy: { name: 'asc' } });
    const assigned = await this.prisma.tenantFeature.findMany({ where: { tenantId } });
    const enabled = new Map(assigned.map((item) => [item.featureId, item.enabled]));
    return features.map((feature) => ({ ...feature, enabled: enabled.get(feature.id) ?? false }));
  }

  async updateFeatures(tenantId: string, items: { featureId: string; enabled: boolean }[]) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant not found.');
    await this.prisma.$transaction(items.map((item) => this.prisma.tenantFeature.upsert({
      where: { tenantId_featureId: { tenantId, featureId: item.featureId } },
      create: { tenantId, featureId: item.featureId, enabled: item.enabled },
      update: { enabled: item.enabled },
    })));
    return this.listFeatures(tenantId);
  }

  async listRoleTemplates(clientTenantId: string) {
    return this.prisma.roleTemplate.findMany({ where: { clientTenantId }, include: { permissions: { include: { page: true } } }, orderBy: { name: 'asc' } });
  }

  async createRoleTemplate(clientTenantId: string, name: string) {
    return this.prisma.roleTemplate.create({ data: { clientTenant: { connect: { id: clientTenantId } }, name: name.trim() } });
  }

  async updateRolePages(roleId: string, items: { pageId: string; canView: boolean }[]) {
    await this.prisma.$transaction(items.map((item) => this.prisma.rolePagePermission.upsert({ where: { roleTemplateId_pageId: { roleTemplateId: roleId, pageId: item.pageId } }, create: { roleTemplateId: roleId, pageId: item.pageId, canView: item.canView }, update: { canView: item.canView } })));
    return this.prisma.roleTemplate.findUnique({ where: { id: roleId }, include: { permissions: { include: { page: true } } } });
  }

  async list() {
    const tenants = await this.prisma.tenant.findMany({
      // Newest customers should be visible first in the customer list.
      orderBy: { createdAt: 'desc' },
      include: {
        contacts: { where: { isPrimary: true, isActive: true }, take: 1 },
        subscriptions: {
          where: { status: 'ACTIVE' },
          include: { plan: true },
          orderBy: { createdAt: 'desc' },
        },
        engagements: {
          where: { status: 'ACTIVE', tenantId: { not: null } },
          include: { plan: true },
          orderBy: { startDate: 'desc' },
        },
        invoices: { where: { status: { not: 'CANCELLED' } }, select: { balanceDue: true } },
        customerCategory: true,
        customerUsers: { select: { id: true }, take: 1 },
      },
    });

    return tenants.map((tenant) => {
      const sub = tenant.subscriptions[0];
      const eng = tenant.engagements[0];
      const assignedGroups = new Set([
        ...tenant.subscriptions.map((item) => item.plan.catalogGroup),
        ...tenant.engagements.map((item) => item.plan.catalogGroup),
      ]);
      const activeSubscription = sub
        ? {
            planName: sub.plan.name,
            catalogGroup: sub.plan.catalogGroup,
            studentCount: sub.currentStudentCount,
            ratePerStudent: sub.ratePerStudent,
          }
        : eng
          ? {
              planName: eng.plan.name,
            catalogGroup: eng.plan.catalogGroup,
              studentCount: eng.quantity,
              ratePerStudent: Number(eng.agreedRate),
            }
          : null;

      return {
        id: tenant.id,
        code: tenant.code,
        name: tenant.name,
        status: tenant.status,
        city: tenant.city,
        state: tenant.state,
        gstin: tenant.gstin,
        customerCategory: tenant.customerCategory
          ? { id: tenant.customerCategory.id, name: tenant.customerCategory.name }
          : null,
        primaryContact: tenant.contacts[0]
          ? {
              name: tenant.contacts[0].name,
              email: tenant.contacts[0].email,
              phone: tenant.contacts[0].phone,
            }
          : null,
        activeSubscription,
        hasProduct: [...assignedGroups].some((group) => String(group).toUpperCase() === 'PRODUCT'),
        hasService: [...assignedGroups].some((group) => String(group).toUpperCase() === 'SERVICE'),
        outstandingBalance: tenant.invoices.reduce((sum, inv) => sum + Number(inv.balanceDue), 0),
        portalAccessSent: tenant.customerUsers.length > 0,
        createdAt: tenant.createdAt,
      };
    });
  }

  async listClientTenants() {
    const existing = await this.prisma.clientTenant.count();
    if (existing === 0) {
      const setting = await this.prisma.setting.findUnique({ where: { key: 'app_settings' } });
      const companyName = (setting?.value as { companyName?: string } | null)?.companyName?.trim();
      if (companyName) await this.prisma.clientTenant.create({ data: { name: companyName, code: companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'client' } });
    }
    return this.prisma.clientTenant.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, name: true, code: true, status: true, plan: { select: { id: true, name: true, code: true } } } });
  }

  async getOverview() {
    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const [total, active, inactive, newThisMonth] = await Promise.all([
      this.prisma.tenant.count(),
      this.prisma.tenant.count({ where: { status: 'ACTIVE' } }),
      this.prisma.tenant.count({ where: { status: { in: ['SUSPENDED', 'CLOSED'] } } }),
      this.prisma.tenant.count({ where: { createdAt: { gte: startOfMonth } } }),
    ]);

    return { total, active, inactive, newThisMonth };
  }

  async getById(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: {
        contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
        subscriptions: { include: { plan: true }, orderBy: { createdAt: 'desc' } },
        invoices: { orderBy: { periodStart: 'desc' } },
        payments: { orderBy: { submittedAt: 'desc' } },
        customerCategory: true,
      },
    });
    if (!tenant) throw new NotFoundException('School not found.');

    return {
      id: tenant.id,
      billingAccountId: tenant.billingAccountId,
      code: tenant.code,
      name: tenant.name,
      legalName: tenant.legalName,
      status: tenant.status,
      addressLine1: tenant.addressLine1,
      addressLine2: tenant.addressLine2,
      city: tenant.city,
      state: tenant.state,
      stateCode: tenant.stateCode,
      postalCode: tenant.postalCode,
      gstin: tenant.gstin,
      pan: tenant.pan,
      cortexReference: tenant.cortexReference,
      notes: tenant.notes,
      customerCategory: tenant.customerCategory
        ? { id: tenant.customerCategory.id, name: tenant.customerCategory.name }
        : null,
      createdAt: tenant.createdAt,
      contacts: tenant.contacts.map((contact) => ({
        id: contact.id,
        name: contact.name,
        email: contact.email,
        phone: contact.phone,
        designation: contact.designation,
        isPrimary: contact.isPrimary,
        receivesInvoices: contact.receivesInvoices,
        receivesReceipts: contact.receivesReceipts,
      })),
      subscriptions: tenant.subscriptions.map((sub) => ({
        id: sub.id,
        planName: sub.plan.name,
        billingCycle: sub.billingCycle,
        agreementStart: sub.agreementStart,
        agreementEnd: sub.agreementEnd,
        agreedStudentCount: sub.agreedStudentCount,
        currentStudentCount: sub.currentStudentCount,
        ratePerStudent: sub.ratePerStudent,
        status: sub.status,
      })),
      invoices: tenant.invoices.map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        billingPeriod: invoice.billingPeriod,
        status: invoice.status,
        totalAmount: invoice.totalAmount,
        amountPaid: invoice.amountPaid,
        balanceDue: invoice.balanceDue,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
      })),
      payments: tenant.payments.map((payment) => ({
        id: payment.id,
        status: payment.status,
        amountSubmitted: payment.amountSubmitted,
        amountVerified: payment.amountVerified,
        paymentDate: payment.paymentDate,
        transactionRef: payment.transactionRef,
      })),
    };
  }

  async create(input: SchoolInput, adminId?: string) {
    this.validate(input);

    const existing = await this.prisma.tenant.findUnique({ where: { code: input.code } });
    if (existing) throw new BadRequestException('A school with this code already exists.');

    const tenant = await this.prisma.$transaction(async (tx) => {
      const billingAccount = await tx.billingAccount.create({
        data: {
          code: input.code,
          accountType: 'SINGLE_SCHOOL',
          name: input.name,
          legalName: blank(input.legalName),
          billingMode: 'PER_SCHOOL',
          addressLine1: blank(input.addressLine1),
          addressLine2: blank(input.addressLine2),
          city: blank(input.city),
          state: blank(input.state),
          stateCode: blank(input.stateCode),
          postalCode: blank(input.postalCode),
          gstin: blank(input.gstin),
          pan: blank(input.pan),
          cortexReference: blank(input.cortexReference),
        },
      });

      const createdTenant = await tx.tenant.create({
        data: {
          billingAccountId: billingAccount.id,
          code: input.code,
          name: input.name,
          legalName: blank(input.legalName),
          addressLine1: blank(input.addressLine1),
          addressLine2: blank(input.addressLine2),
          city: blank(input.city),
          state: blank(input.state),
          stateCode: blank(input.stateCode),
          postalCode: blank(input.postalCode),
          gstin: blank(input.gstin),
          pan: blank(input.pan),
          cortexReference: blank(input.cortexReference),
          notes: blank(input.notes),
          customerCategoryId: input.customerCategoryId || null,
        },
      });

      await tx.tenantContact.createMany({
        data: input.contacts.map((contact) => ({
          billingAccountId: billingAccount.id,
          tenantId: createdTenant.id,
          name: contact.name,
          email: contact.email,
          phone: blank(contact.phone),
          designation: blank(contact.designation),
          isPrimary: contact.isPrimary ?? false,
          receivesInvoices: contact.receivesInvoices ?? true,
          receivesReceipts: contact.receivesReceipts ?? true,
        })),
      });

      return createdTenant;
    });

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'SCHOOL_CREATED',
        entityType: 'Tenant',
        entityId: tenant.id,
        tenantId: tenant.id,
        after: { code: input.code, name: input.name },
      });
    }

    return this.getById(tenant.id);
  }

  async update(id: string, input: SchoolInput, adminId?: string) {
    this.validate(input);

    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException('School not found.');

    if (input.code !== tenant.code) {
      const codeTaken = await this.prisma.tenant.findUnique({ where: { code: input.code } });
      if (codeTaken) throw new BadRequestException('A school with this code already exists.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id },
        data: {
          code: input.code,
          name: input.name,
          legalName: blank(input.legalName),
          addressLine1: blank(input.addressLine1),
          addressLine2: blank(input.addressLine2),
          city: blank(input.city),
          state: blank(input.state),
          stateCode: blank(input.stateCode),
          postalCode: blank(input.postalCode),
          gstin: blank(input.gstin),
          pan: blank(input.pan),
          cortexReference: blank(input.cortexReference),
          notes: blank(input.notes),
          customerCategoryId: input.customerCategoryId || null,
        },
      });

      await tx.billingAccount.update({
        where: { id: tenant.billingAccountId },
        data: {
          name: input.name,
          legalName: blank(input.legalName),
          addressLine1: blank(input.addressLine1),
          addressLine2: blank(input.addressLine2),
          city: blank(input.city),
          state: blank(input.state),
          stateCode: blank(input.stateCode),
          postalCode: blank(input.postalCode),
          gstin: blank(input.gstin),
          pan: blank(input.pan),
          cortexReference: blank(input.cortexReference),
        },
      });

      await tx.tenantContact.deleteMany({ where: { tenantId: id } });
      await tx.tenantContact.createMany({
        data: input.contacts.map((contact) => ({
          billingAccountId: tenant.billingAccountId,
          tenantId: id,
          name: contact.name,
          email: contact.email,
          phone: blank(contact.phone),
          designation: blank(contact.designation),
          isPrimary: contact.isPrimary ?? false,
          receivesInvoices: contact.receivesInvoices ?? true,
          receivesReceipts: contact.receivesReceipts ?? true,
        })),
      });
    });

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'SCHOOL_UPDATED',
        entityType: 'Tenant',
        entityId: id,
        tenantId: id,
        before: { code: tenant.code, name: tenant.name },
        after: { code: input.code, name: input.name },
      });
    }

    return this.getById(id);
  }

  async updateStatus(id: string, status: string, adminId?: string) {
    if (!VALID_STATUSES.includes(status as TenantStatus)) {
      throw new BadRequestException('Status must be ACTIVE, SUSPENDED or CLOSED.');
    }

    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException('School not found.');

    await this.prisma.$transaction([
      this.prisma.tenant.update({ where: { id }, data: { status: status as TenantStatus } }),
      this.prisma.billingAccount.update({
        where: { id: tenant.billingAccountId },
        data: { status: status as TenantStatus },
      }),
    ]);

    if (adminId) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'SCHOOL_STATUS_CHANGED',
        entityType: 'Tenant',
        entityId: id,
        tenantId: id,
        before: { status: tenant.status },
        after: { status },
      });
    }

    return this.getById(id);
  }

  private validate(input: SchoolInput) {
    if (!input.code?.trim()) throw new BadRequestException('School code is required.');
    if (!input.name?.trim()) throw new BadRequestException('School name is required.');
    if (!Array.isArray(input.contacts) || input.contacts.length === 0) {
      throw new BadRequestException('At least one contact is required.');
    }
    for (const contact of input.contacts) {
      if (!contact.name?.trim() || !contact.email?.trim()) {
        throw new BadRequestException('Each contact needs a name and email.');
      }
      if (!EMAIL_PATTERN.test(contact.email.trim())) {
        throw new BadRequestException(`"${contact.email.trim()}" is not a valid email address.`);
      }
    }
    if (input.pan?.trim() && input.pan.trim().length > 10) {
      throw new BadRequestException('PAN must be at most 10 characters.');
    }
    if (input.gstin?.trim() && input.gstin.trim().length > 15) {
      throw new BadRequestException('GSTIN must be at most 15 characters.');
    }
  }
}
