import { ConflictException, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from '../emails/mail.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  tenantId?: string | null;
  clientTenantId?: string | null;
  pagePermissions?: string[];
  featurePermissions?: string[];
}

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

// Core billing, invoicing and mailing capabilities are product fundamentals.
// Developer Admin only controls optional integrations and application settings.
const ALWAYS_ON_PAGES = new Set([
  'dashboard', 'customers', 'catalog', 'subscriptions', 'billing-payments', 'reports', 'settings',
]);
const ALWAYS_ON_FEATURES = new Set([
  'route-all-customers', 'route-industry-segments', 'route-products', 'route-services',
  'route-all-subscribers', 'route-user-counts', 'route-count-approvals',
  'route-invoices', 'route-payments', 'route-payment-verification', 'route-receipts',
  'route-payment-reminders', 'route-reports', 'route-email-templates', 'route-email-logs',
  'route-audit-logs', 'route-settings', 'route-change-password',
]);

@Injectable()
export class CredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordHasher: PasswordHasher,
    private readonly mail: MailService,
    private readonly emailTemplates: EmailTemplateDefinitionsService,
  ) {}

  /** The signed-in user, or null for a wrong password, unknown email, inactive or locked account. */
  async verify(email: string, password: string): Promise<AuthUser | null> {
    const found = await this.prisma.adminUser.findUnique({ where: { email } });
    // Checked even with no account, so an unknown email takes as long as a wrong password.
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!found || !found.isActive) return null;
    if (found.lockedUntil && found.lockedUntil.getTime() > Date.now()) return null;
    if (!valid) {
      await this.recordFailure(found.id);
      return null;
    }
    await this.prisma.adminUser.update({
      where: { id: found.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    return this.toAuthUser(found);
  }

  /** Counts a wrong password, and locks the account after too many in a row. */
  private async recordFailure(id: string) {
    const { failedLoginCount } = await this.prisma.adminUser.update({
      where: { id },
      data: { failedLoginCount: { increment: 1 } },
    });
    if (failedLoginCount >= MAX_FAILED_LOGINS) {
      await this.prisma.adminUser.update({
        where: { id },
        data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
      });
    }
  }

  async findById(id: string): Promise<AuthUser | null> {
    const found = await this.prisma.adminUser.findUnique({ where: { id } });
    if (!found || !found.isActive) return null;
    return this.toAuthUser(found);
  }

  private async toAuthUser(user: { id: string; email: string; name: string; role: string; tenantId?: string | null; clientTenantId?: string | null }): Promise<AuthUser> {
    if (user.role === 'SUPER_ADMIN') return { id: user.id, email: user.email, name: user.name, role: user.role, tenantId: user.tenantId ?? null, clientTenantId: user.clientTenantId ?? null };
    const [pages, features] = await Promise.all([
      this.prisma.adminPagePermission.findMany({ where: { adminUserId: user.id, canView: true }, select: { page: { select: { key: true } } } }),
      this.prisma.adminFeaturePermission.findMany({ where: { adminUserId: user.id, enabled: true }, select: { feature: { select: { key: true } } } }),
    ]);
    return { id: user.id, email: user.email, name: user.name, role: user.role, tenantId: user.tenantId ?? null, clientTenantId: user.clientTenantId ?? null, pagePermissions: [...new Set([...pages.map((p) => p.page.key), ...ALWAYS_ON_PAGES])], featurePermissions: [...new Set([...features.map((f) => f.feature.key), ...ALWAYS_ON_FEATURES])] };
  }

  async registerClientAdmin(input: { email: string; name: string; password?: string; clientTenantId: string; roleTemplateId?: string; role?: 'BUSINESS_OWNER' | 'STAFF' }) {
    const email = input.email.trim().toLowerCase();
    const exists = await this.prisma.adminUser.findUnique({ where: { email } });
    if (exists) throw new ConflictException('An account with this email already exists.');
    const initialPassword = input.password ?? randomBytes(32).toString('hex');
    const created = await this.prisma.adminUser.create({ data: { email, name: input.name.trim(), passwordHash: await this.passwordHasher.hash(initialPassword), role: input.role ?? 'BUSINESS_OWNER', clientTenant: { connect: { id: input.clientTenantId } }, ...(input.roleTemplateId && /^[0-9a-f-]{36}$/i.test(input.roleTemplateId) ? { roleTemplate: { connect: { id: input.roleTemplateId } } } : {}) } });
    if (input.role === 'STAFF') {
      const raw = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(raw).digest('hex');
      await this.prisma.passwordResetToken.create({ data: { adminUserId: created.id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60_000) } });
      const url = (process.env.FRONTEND_URL ?? 'http://localhost:3001') + '/reset-password?token=' + raw;
      const template = await this.emailTemplates.render('ADMIN_WELCOME', { companyName: 'CortexNow', adminName: created.name, resetUrl: url });
      await this.mail.send({ type: 'OTHER', toEmail: email, subject: template?.subject ?? 'Welcome to CortexNow - set your password', body: template?.body ?? ('Hello ' + created.name + ',\n\nYour CortexNow staff account has been created. Set your password using this link:\n' + url + '\n\nThis link expires in 30 minutes.') }).catch(() => undefined);
    }
    return created;
  }

  async listClientAdmins(clientTenantId: string) {
    return this.prisma.adminUser.findMany({ where: { clientTenantId }, select: { id: true, name: true, email: true, role: true, roleTemplateId: true, isActive: true } });
  }

  async findClientAdmin(adminId: string) {
    return this.prisma.adminUser.findUnique({ where: { id: adminId }, select: { id: true, clientTenantId: true, role: true } });
  }

  async findClientAdminContact(adminId: string) {
    return this.prisma.adminUser.findUniqueOrThrow({ where: { id: adminId }, select: { email: true } });
  }

  async getAdminPermissions(adminId: string) {
    const pageCatalog = [
      ['dashboard', 'Dashboard', '/dashboard', 'Overview'], ['customers', 'Customers', '/customers', 'Customer Management'], ['catalog', 'Catalog', '/catalog', 'Product Catalog'], ['subscriptions', 'Subscriptions', '/subscriptions', 'Subscription Management'], ['billing-payments', 'Billing & Payments', '/billing-payments', 'Billing & Payments'], ['reports', 'Reports & Analytics', '/reports', 'Insights'], ['settings', 'Administration', '/settings', 'Administration'],
    ];
    for (const [key, name, route, section] of pageCatalog) await this.prisma.page.upsert({ where: { key }, create: { key, name, route, section }, update: { name, route, section } });
    const featureCatalog = [
      ['route-all-customers', 'All Customers'], ['route-industry-segments', 'Industry Segments'],
      ['route-products', 'Products'], ['route-services', 'Services'],
      ['route-all-subscribers', 'All Subscribers'], ['route-user-counts', 'User Counts'], ['route-count-approvals', 'Count Approvals'],
      ['route-invoices', 'Invoices'], ['route-payments', 'Payments'], ['route-payment-verification', 'Payment Verification'], ['route-receipts', 'Receipts'], ['route-payment-reminders', 'Payment Reminders'], ['route-payment-gateways', 'Payment Gateways'],
      ['route-reports', 'Reports & Analytics'], ['route-email-templates', 'Email Templates'], ['route-email-logs', 'Email Logs'], ['route-audit-logs', 'Audit Logs'], ['route-settings', 'Settings'], ['route-change-password', 'Change Password'],
      ['settings-bank-account', 'Bank Account Information'], ['settings-smtp', 'SMTP / Email Configuration'],
    ];
    /* Action-level keys are intentionally no longer exposed in the Developer
       Admin UI; route permissions are the single tenant feature contract. */
    /*
      ['dashboard-view', 'Dashboard · View'],
      ['customers-view', 'Customers · View'], ['customers-create', 'Customers · Create'], ['customers-edit', 'Customers · Edit'], ['customers-delete', 'Customers · Delete'], ['customers-export', 'Customers · Export'],
      ['industry-segments-view', 'Industry Segments · View'], ['industry-segments-create', 'Industry Segments · Create'], ['industry-segments-edit', 'Industry Segments · Edit'], ['industry-segments-delete', 'Industry Segments · Delete'],
      ['products-view', 'Products · View'], ['products-create', 'Products · Create'], ['products-edit', 'Products · Edit'], ['products-delete', 'Products · Delete'], ['products-activate', 'Products · Activate / Deactivate'],
      ['services-view', 'Services · View'], ['services-create', 'Services · Create'], ['services-edit', 'Services · Edit'], ['services-delete', 'Services · Delete'], ['services-activate', 'Services · Activate / Deactivate'],
      ['subscribers-view', 'All Subscribers · View'], ['subscribers-create', 'All Subscribers · Create'], ['subscribers-edit', 'All Subscribers · Edit'], ['subscribers-cancel', 'All Subscribers · Cancel'],
      ['user-counts-view', 'User Counts · View'], ['user-counts-create', 'User Counts · Create'], ['user-counts-edit', 'User Counts · Edit'],
      ['count-approvals-view', 'Count Approvals · View'], ['count-approvals-approve', 'Count Approvals · Approve'], ['count-approvals-reject', 'Count Approvals · Reject'],
      ['invoices-view', 'Invoices · View'], ['invoices-create', 'Invoices · Create'], ['invoices-edit', 'Invoices · Edit'], ['invoices-delete', 'Invoices · Delete'], ['invoices-send', 'Invoices · Send'], ['invoices-download', 'Invoices · Download'], ['invoices-export', 'Invoices · Export'],
      ['payments-view', 'Payments · View'], ['payments-approve', 'Payments · Approve'], ['payments-reject', 'Payments · Reject'], ['payments-export', 'Payments · Export'],
      ['payment-verification-view', 'Payment Verification · View'], ['payment-verification-approve', 'Payment Verification · Approve'], ['payment-verification-reject', 'Payment Verification · Reject'],
      ['receipts-view', 'Receipts · View'], ['receipts-download', 'Receipts · Download'], ['receipts-send', 'Receipts · Send'],
      ['payment-reminders-view', 'Payment Reminders · View'], ['payment-reminders-send', 'Payment Reminders · Send'],
      ['reports-view', 'Reports & Analytics · View'], ['reports-export', 'Reports & Analytics · Export'], ['reports-download', 'Reports & Analytics · Download'], ['reports-print', 'Reports & Analytics · Print'],
      ['email-templates-view', 'Email Templates · View'], ['email-templates-edit', 'Email Templates · Edit'], ['email-templates-send', 'Email Templates · Send'],
      ['email-logs-view', 'Email Logs · View'], ['audit-logs-view', 'Audit Logs · View'], ['audit-logs-export', 'Audit Logs · Export'], ['audit-logs-download', 'Audit Logs · Download'],
      ['settings-view', 'Settings · View'], ['settings-edit', 'Settings · Edit'], ['settings-change-status', 'Settings · Change status'],
    ]; */
    for (const [key, name] of featureCatalog) await this.prisma.feature.upsert({ where: { key }, create: { key, name }, update: { name } });
    const pageKeys = new Set(pageCatalog.map(([key]) => key));
    const featureKeys = new Set(featureCatalog.map(([key]) => key));
    const [pages, features] = await Promise.all([
      this.prisma.page.findMany({ where: { key: { in: [...pageKeys] } }, orderBy: [{ section: 'asc' }, { name: 'asc' }] }),
      this.prisma.feature.findMany({ where: { key: { in: [...featureKeys] } }, orderBy: { name: 'asc' } }),
    ]);
    const [pagePermissions, featurePermissions] = await Promise.all([
      this.prisma.adminPagePermission.findMany({ where: { adminUserId: adminId } }),
      this.prisma.adminFeaturePermission.findMany({ where: { adminUserId: adminId } }),
    ]);
    const pageMap = new Map(pagePermissions.map((p) => [p.pageId, p.canView]));
    const featureMap = new Map(featurePermissions.map((p) => [p.featureId, p.enabled]));
    return {
      pages: pages.map((p) => ({ ...p, canView: ALWAYS_ON_PAGES.has(p.key) || (pageMap.get(p.id) ?? false) })),
      features: features.map((f) => ({ ...f, enabled: ALWAYS_ON_FEATURES.has(f.key) || (featureMap.get(f.id) ?? false) })),
    };
  }

  async saveAdminPermissions(adminId: string, pages: { pageId: string; canView: boolean }[], features: { featureId: string; enabled: boolean }[]) {
    const [pageRows, featureRows] = await Promise.all([
      this.prisma.page.findMany({ where: { id: { in: pages.map((p) => p.pageId) } }, select: { id: true, key: true } }),
      this.prisma.feature.findMany({ where: { id: { in: features.map((f) => f.featureId) } }, select: { id: true, key: true } }),
    ]);
    const pageKeys = new Map(pageRows.map((p) => [p.id, p.key]));
    const featureKeys = new Map(featureRows.map((f) => [f.id, f.key]));
    await this.prisma.$transaction([
      ...pages.map((p) => this.prisma.adminPagePermission.upsert({ where: { adminUserId_pageId: { adminUserId: adminId, pageId: p.pageId } }, create: { adminUserId: adminId, pageId: p.pageId, canView: ALWAYS_ON_PAGES.has(pageKeys.get(p.pageId) ?? '') || p.canView }, update: { canView: ALWAYS_ON_PAGES.has(pageKeys.get(p.pageId) ?? '') || p.canView } })),
      ...features.map((f) => this.prisma.adminFeaturePermission.upsert({ where: { adminUserId_featureId: { adminUserId: adminId, featureId: f.featureId } }, create: { adminUserId: adminId, featureId: f.featureId, enabled: ALWAYS_ON_FEATURES.has(featureKeys.get(f.featureId) ?? '') || f.enabled }, update: { enabled: ALWAYS_ON_FEATURES.has(featureKeys.get(f.featureId) ?? '') || f.enabled } })),
    ]);
    return this.getAdminPermissions(adminId);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.adminUser.findUnique({ where: { id: userId } });
    if (!user || !(await this.passwordHasher.verify(currentPassword, user.passwordHash))) return false;
    await this.prisma.adminUser.update({ where: { id: userId }, data: { passwordHash: await this.passwordHasher.hash(newPassword) } });
    return true;
  }

  async requestPasswordReset(email: string) {
    const user = await this.prisma.adminUser.findUnique({ where: { email } });
    if (!user || !user.isActive) return;
    const raw = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    await this.prisma.passwordResetToken.deleteMany({ where: { adminUserId: user.id, usedAt: null } });
    await this.prisma.passwordResetToken.create({ data: { adminUserId: user.id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60_000) } });
    const url = `${process.env.FRONTEND_URL ?? 'http://localhost:3001'}/reset-password?token=${raw}`;
    const template = await this.emailTemplates.render('ADMIN_WELCOME', { companyName: 'CortexNow', adminName: user.name, resetUrl: url });
    await this.mail.send({ type: 'OTHER', toEmail: user.email, subject: template?.subject ?? 'Reset your CortexNow password', body: template?.body ?? `Use this link to reset your password: ${url}\n\nThis link expires in 30 minutes.` });
  }

  async resetPassword(rawToken: string, newPassword: string) {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const token = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!token || token.usedAt || token.expiresAt.getTime() <= Date.now()) return false;
    await this.prisma.$transaction([
      this.prisma.adminUser.update({ where: { id: token.adminUserId }, data: { passwordHash: await this.passwordHasher.hash(newPassword), failedLoginCount: 0, lockedUntil: null } }),
      this.prisma.passwordResetToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
    ]);
    return true;
  }
}

