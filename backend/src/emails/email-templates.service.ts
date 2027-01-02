import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { EmailType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { renderEmailTemplate, type EmailTemplateDetailRow } from './email-templates.js';
import { fillTemplate } from './template-renderer.js';
import { frontendUrl, publicUploadUrl } from '../common/urls.js';

function labelize(variable: string): string {
  return variable
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}

interface TemplateInput {
  name: string;
  description?: string | null;
  type: EmailType;
  subject: string;
  body: string;
  variables: string[];
  isActive?: boolean;
}

@Injectable()
export class EmailTemplateDefinitionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly settings: SettingsService,
  ) {}

  private async ensureAdminWelcomeTemplate() {
    await this.prisma.emailTemplate.deleteMany({ where: { code: 'STAFF_WELCOME' } });
    return this.prisma.emailTemplate.upsert({
      where: { code: 'ADMIN_WELCOME' },
      create: { code: 'ADMIN_WELCOME', type: 'OTHER', name: 'Admin welcome', description: 'Welcome email with a password setup link for tenant administrators.', subject: 'Welcome to {{companyName}}', body: 'Hello {{adminName}},\n\nYour CortexNow administrator account has been created. Use the password setup link below to choose your password:\n{{resetUrl}}\n\nThis link expires in 30 minutes.', variables: ['companyName', 'adminName', 'resetUrl'], isActive: true },
      update: {},
    });
  }

  private async ensureCustomerWelcomeTemplate() {
    const data = {
      code: 'CUSTOMER_WELCOME' as const,
      type: 'OTHER' as const,
      name: 'Customer welcome',
      description: 'Welcome email with payment-portal login credentials, sent manually from the All Customers page.',
      subject: 'Welcome to {{companyName}}',
      body: 'Hello {{customerName}},\n\nThank you for becoming a customer of {{companyName}}. Use the login details below to view and pay your invoices online:\n\nLogin link: {{loginUrl}}\nEmail: {{email}}\nPassword: {{password}}\n\nFor your security, please sign in and change this password as soon as possible.',
      variables: ['companyName', 'customerName', 'loginUrl', 'email', 'password'],
      isActive: true,
    };
    const existing = await this.prisma.emailTemplate.findUnique({ where: { code: 'CUSTOMER_WELCOME' } });
    // One-time upgrade for a template created before login credentials were emailed directly.
    if (existing && !(existing.variables as string[]).includes('password')) {
      return this.prisma.emailTemplate.update({ where: { code: 'CUSTOMER_WELCOME' }, data: { body: data.body, variables: data.variables, description: data.description } });
    }
    return this.prisma.emailTemplate.upsert({ where: { code: 'CUSTOMER_WELCOME' }, create: data, update: {} });
  }

  async list() {
    await this.ensureAdminWelcomeTemplate();
    await this.ensureCustomerWelcomeTemplate();
    return this.prisma.emailTemplate.findMany({ orderBy: { code: 'asc' } });
  }

  async getById(id: string) {
    const template = await this.prisma.emailTemplate.findUnique({ where: { id } });
    if (!template) throw new NotFoundException('Email template not found.');
    return template;
  }

  /** Renders the active template for `code` with real variables, or returns null if none exists / it's inactive. */
  async render(code: string, variables: Record<string, string>) {
    if (code === 'ADMIN_WELCOME') await this.ensureAdminWelcomeTemplate();
    if (code === 'CUSTOMER_WELCOME') await this.ensureCustomerWelcomeTemplate();
    const template = await this.prisma.emailTemplate.findUnique({ where: { code } });
    if (!template || !template.isActive) return null;
    return {
      subject: fillTemplate(template.subject, variables),
      body: fillTemplate(template.body, variables),
    };
  }

  async update(id: string, input: Partial<TemplateInput>, adminId: string) {
    const existing = await this.prisma.emailTemplate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Email template not found.');

    if (input.subject !== undefined && !input.subject.trim()) {
      throw new BadRequestException('Subject cannot be empty.');
    }
    if (input.body !== undefined && !input.body.trim()) {
      throw new BadRequestException('Body cannot be empty.');
    }

    const updated = await this.prisma.emailTemplate.update({
      where: { id },
      data: {
        name: input.name,
        description: input.description,
        subject: input.subject,
        body: input.body,
        variables: input.variables,
        isActive: input.isActive,
      },
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'EMAIL_TEMPLATE_UPDATED',
      entityType: 'EmailTemplate',
      entityId: id,
      before: { subject: existing.subject, body: existing.body, isActive: existing.isActive },
      after: { subject: updated.subject, body: updated.body, isActive: updated.isActive },
    });

    return updated;
  }

  async preview(id: string, variables?: Record<string, string>) {
    const template = await this.getById(id);
    const raw = await this.settings.getRaw();
    const vars =
      variables ?? Object.fromEntries((template.variables as string[]).map((v) => [v, `{{${v}}}`]));

    const subject = fillTemplate(template.subject, vars);
    const body = fillTemplate(template.body, vars);
    const details: EmailTemplateDetailRow[] = (template.variables as string[]).map((v) => ({
      label: labelize(v) === 'Customer Name' ? 'Customer' : labelize(v),
      value: vars[v] ?? `{{${v}}}`,
    }));

    const paymentDetails =
      template.type === 'REMINDER' || template.type === 'INVOICE'
        ? {
            upiVpa: raw.upiVpa?.trim() || undefined,
            bankName: raw.bankName?.trim() || undefined,
            bankBranch: raw.bankBranch?.trim() || undefined,
            accountName: raw.bankAccountName?.trim() || undefined,
            accountNumber: raw.bankAccountNumber?.trim() || undefined,
            ifsc: raw.bankIfsc?.trim() || undefined,
            qrCodeDataUrl: raw.qrCodeUrl?.trim()
              ? publicUploadUrl(raw.qrCodeUrl)
              : undefined,
            payNowUrl: `${frontendUrl()}/pay/{{invoiceId}}`,
          }
        : undefined;
    const hasPaymentDetails =
      paymentDetails &&
      (paymentDetails.upiVpa ||
        paymentDetails.bankName ||
        paymentDetails.accountNumber ||
        paymentDetails.qrCodeDataUrl);

    const rendered = renderEmailTemplate({
      type: template.type,
      subject,
      body,
      toEmail: '',
      companyName: raw.companyName,
      companyAddress: raw.companyAddress,
      contactEmail: raw.smtpFrom,
      logoUrl: raw.logoUrl?.startsWith('/uploads/') ? publicUploadUrl(raw.logoUrl) : raw.logoUrl,
      details,
      paymentDetails: hasPaymentDetails ? paymentDetails : undefined,
    });

    return rendered;
  }
}
