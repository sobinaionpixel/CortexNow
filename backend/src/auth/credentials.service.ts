import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from '../emails/mail.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';
import { frontendUrl } from '../common/urls.js';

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
export const MIN_PASSWORD_LENGTH = 8;
const RESET_EMAIL_COOLDOWN_MS = 60_000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCK_MINUTES = 15;

const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function generateReadablePassword(length = 12): string {
  const bytes = randomBytes(length);
  let password = '';
  for (let i = 0; i < length; i++) {
    password += PASSWORD_CHARS[bytes[i] % PASSWORD_CHARS.length];
  }
  return password;
}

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

// The Business Owner chooses, per staff member, whether they see the
// Administration page and each feature inside it. Staff get none of these
// until the Business Owner turns them on.
const STAFF_PAGES = new Set(['settings']);
const STAFF_ADMIN_FEATURES = new Set([
  'route-email-templates', 'route-email-logs', 'route-audit-logs', 'route-settings', 'route-change-password',
]);
// Sections of the Settings page.
const SETTINGS_SECTIONS = ['settings-invoice-pdf', 'settings-receipt-pdf', 'settings-numbering', 'settings-bank-account', 'settings-smtp', 'settings-reminders'];
function alwaysOnFor(role: string) {
  if (role !== 'STAFF') return { pages: ALWAYS_ON_PAGES, features: ALWAYS_ON_FEATURES };
  return {
    pages: new Set([...ALWAYS_ON_PAGES].filter((k) => !STAFF_PAGES.has(k))),
    features: new Set([...ALWAYS_ON_FEATURES].filter((k) => !STAFF_ADMIN_FEATURES.has(k))),
  };
}

@Injectable()
export class CredentialsService {
  private catalogueSaved = false;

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
    // A customer account only ever reaches its own payment portal: no admin pages or features.
    if (user.role === 'CUSTOMER') return { id: user.id, email: user.email, name: user.name, role: user.role, tenantId: user.tenantId ?? null, clientTenantId: null, pagePermissions: [], featurePermissions: [] };
    const [pages, features] = await Promise.all([
      this.prisma.adminPagePermission.findMany({ where: { adminUserId: user.id, canView: true }, select: { page: { select: { key: true } } } }),
      this.prisma.adminFeaturePermission.findMany({ where: { adminUserId: user.id, enabled: true }, select: { feature: { select: { key: true } } } }),
    ]);
    const grantedPages = new Set([...pages.map((p) => p.page.key), ...alwaysOnFor(user.role).pages]);
    const grantedFeatures = new Set([...features.map((f) => f.feature.key), ...alwaysOnFor(user.role).features]);
    if (user.role === 'STAFF') {
      // A feature needs its page: Administration features need the Administration
      // page, and the Bank Account and SMTP sections need the Settings page.
      if (!grantedPages.has('settings')) for (const k of [...STAFF_ADMIN_FEATURES, ...SETTINGS_SECTIONS]) grantedFeatures.delete(k);
      if (!grantedFeatures.has('route-settings')) for (const k of SETTINGS_SECTIONS) grantedFeatures.delete(k);
    }
    return { id: user.id, email: user.email, name: user.name, role: user.role, tenantId: user.tenantId ?? null, clientTenantId: user.clientTenantId ?? null, pagePermissions: [...grantedPages], featurePermissions: [...grantedFeatures] };
  }

  async registerClientAdmin(input: { email: string; name: string; password?: string; clientTenantId: string; roleTemplateId?: string; role?: 'BUSINESS_OWNER' | 'STAFF' }) {
    const email = String(input.email ?? '').trim().toLowerCase();
    const name = String(input.name ?? '').trim();
    if (!name || name.length > 150) throw new BadRequestException('Enter a name (up to 150 characters).');
    if (!EMAIL_PATTERN.test(email) || email.length > 191) throw new BadRequestException('Enter a valid email address.');
    if (input.password !== undefined && (typeof input.password !== 'string' || input.password.length < MIN_PASSWORD_LENGTH)) {
      throw new BadRequestException(`The password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    if (!(await this.prisma.clientTenant.findUnique({ where: { id: input.clientTenantId }, select: { id: true } }))) {
      throw new NotFoundException('Client not found.');
    }
    const exists = await this.prisma.adminUser.findUnique({ where: { email } });
    if (exists) throw new ConflictException('An account with this email already exists.');
    const initialPassword = input.password ?? randomBytes(32).toString('hex');
    const created = await this.prisma.adminUser.create({ data: { email, name: input.name.trim(), passwordHash: await this.passwordHasher.hash(initialPassword), role: input.role ?? 'BUSINESS_OWNER', clientTenant: { connect: { id: input.clientTenantId } }, ...(input.roleTemplateId && /^[0-9a-f-]{36}$/i.test(input.roleTemplateId) ? { roleTemplate: { connect: { id: input.roleTemplateId } } } : {}) } });
    // Never send the password hash or MFA secret back.
    return { id: created.id, name: created.name, email: created.email, role: created.role, clientTenantId: created.clientTenantId, roleTemplateId: created.roleTemplateId, isActive: created.isActive, createdAt: created.createdAt };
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
    // The catalogue is fixed in code: write it once per server start, not on every read.
    if (!this.catalogueSaved) for (const [key, name, route, section] of pageCatalog) await this.prisma.page.upsert({ where: { key }, create: { key, name, route, section }, update: { name, route, section } });
    const featureCatalog = [
      ['route-all-customers', 'All Customers'], ['route-industry-segments', 'Industry Segments'],
      ['route-products', 'Products'], ['route-services', 'Services'],
      ['route-all-subscribers', 'All Subscribers'], ['route-user-counts', 'User Counts'], ['route-count-approvals', 'Count Approvals'],
      ['route-invoices', 'Invoices'], ['route-payments', 'Payments'], ['route-payment-verification', 'Payment Verification'], ['route-receipts', 'Receipts'], ['route-payment-reminders', 'Payment Reminders'], ['route-payment-gateways', 'Payment Gateways'],
      ['route-reports', 'Reports & Analytics'], ['route-email-templates', 'Email Templates'], ['route-email-logs', 'Email Logs'], ['route-audit-logs', 'Audit Logs'], ['route-settings', 'Settings'], ['route-change-password', 'Change Password'],
      ['settings-invoice-pdf', 'Invoice PDF Details'], ['settings-receipt-pdf', 'Receipt PDF Details'], ['settings-numbering', 'Invoice & Receipt Numbering'],
      ['settings-bank-account', 'Bank Account Information'], ['settings-smtp', 'SMTP / Email Configuration'], ['settings-reminders', 'Reminder Schedule'],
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
    if (!this.catalogueSaved) {
      for (const [key, name] of featureCatalog) await this.prisma.feature.upsert({ where: { key }, create: { key, name }, update: { name } });
      this.catalogueSaved = true;
    }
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
    const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId }, select: { role: true } });
    const alwaysOn = alwaysOnFor(admin?.role ?? '');
    const pageMap = new Map(pagePermissions.map((p) => [p.pageId, p.canView]));
    const featureMap = new Map(featurePermissions.map((p) => [p.featureId, p.enabled]));
    return {
      pages: pages.map((p) => ({ ...p, canView: alwaysOn.pages.has(p.key) || (pageMap.get(p.id) ?? false) })),
      features: features.map((f) => ({ ...f, enabled: alwaysOn.features.has(f.key) || (featureMap.get(f.id) ?? false) })),
    };
  }

  async saveAdminPermissions(adminId: string, pages: { pageId: string; canView: boolean }[], features: { featureId: string; enabled: boolean }[]) {
    const [pageRows, featureRows] = await Promise.all([
      this.prisma.page.findMany({ where: { id: { in: pages.map((p) => p.pageId) } }, select: { id: true, key: true } }),
      this.prisma.feature.findMany({ where: { id: { in: features.map((f) => f.featureId) } }, select: { id: true, key: true } }),
    ]);
    const pageKeys = new Map(pageRows.map((p) => [p.id, p.key]));
    const featureKeys = new Map(featureRows.map((f) => [f.id, f.key]));
    const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId }, select: { role: true } });
    const alwaysOn = alwaysOnFor(admin?.role ?? '');
    await this.prisma.$transaction([
      ...pages.map((p) => this.prisma.adminPagePermission.upsert({ where: { adminUserId_pageId: { adminUserId: adminId, pageId: p.pageId } }, create: { adminUserId: adminId, pageId: p.pageId, canView: alwaysOn.pages.has(pageKeys.get(p.pageId) ?? '') || p.canView }, update: { canView: alwaysOn.pages.has(pageKeys.get(p.pageId) ?? '') || p.canView } })),
      ...features.map((f) => this.prisma.adminFeaturePermission.upsert({ where: { adminUserId_featureId: { adminUserId: adminId, featureId: f.featureId } }, create: { adminUserId: adminId, featureId: f.featureId, enabled: alwaysOn.features.has(featureKeys.get(f.featureId) ?? '') || f.enabled }, update: { enabled: alwaysOn.features.has(featureKeys.get(f.featureId) ?? '') || f.enabled } })),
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
    // At most one reset email a minute per account, so the form can't be used to flood an inbox.
    const recent = await this.prisma.passwordResetToken.findFirst({
      where: { adminUserId: user.id, usedAt: null, createdAt: { gt: new Date(Date.now() - RESET_EMAIL_COOLDOWN_MS) } },
      select: { id: true },
    });
    if (recent) return;
    const raw = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(raw).digest('hex');
    await this.prisma.passwordResetToken.deleteMany({ where: { adminUserId: user.id, usedAt: null } });
    await this.prisma.passwordResetToken.create({ data: { adminUserId: user.id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60_000) } });
    const url = `${frontendUrl()}/reset-password?token=${raw}`;
    // A PASSWORD_RESET email template, if one is set up, else this wording (not the welcome email's).
    const template = await this.emailTemplates.render('PASSWORD_RESET', { companyName: 'CortexNow', adminName: user.name, resetUrl: url });
    await this.mail.send({
      type: 'OTHER',
      toEmail: user.email,
      subject: template?.subject ?? 'Reset your CortexNow password',
      body: template?.body ?? `Hello ${user.name},\n\nWe received a request to reset the password of your CortexNow account. Use this link to choose a new password:\n${url}\n\nThis link expires in 30 minutes. If you did not ask for this, you can ignore this email; your password stays the same.`,
    });
  }

  /**
   * Finds or creates the CUSTOMER login for a tenant's primary contact, generates a fresh
   * password for it, and emails both the email and password to sign in to the payment
   * portal. Manual, from the All Customers page.
   */
  async sendCustomerWelcomeEmail(tenantId: string, contactName: string, contactEmail: string) {
    const email = contactEmail.trim().toLowerCase();
    let user = await this.prisma.adminUser.findUnique({ where: { email } });
    if (user && user.role !== 'CUSTOMER') {
      throw new BadRequestException('This email already has a different CortexNow account.');
    }

    const password = generateReadablePassword();
    const passwordHash = await this.passwordHasher.hash(password);
    if (!user) {
      user = await this.prisma.adminUser.create({
        data: { email, name: contactName, passwordHash, role: 'CUSTOMER', tenantId },
      });
    } else {
      // Same email is already a CUSTOMER login for another tenant (e.g. one contact across
      // several of the business's own customer records): keep that login, just link this
      // tenant to it too, so one login can see invoices from every linked tenant.
      user = await this.prisma.adminUser.update({
        where: { id: user.id },
        data: { name: contactName, passwordHash, isActive: true, failedLoginCount: 0, lockedUntil: null },
      });
    }

    await this.prisma.customerTenantAccess.upsert({
      where: { adminUserId_tenantId: { adminUserId: user.id, tenantId } },
      create: { adminUserId: user.id, tenantId },
      update: {},
    });

    const loginUrl = `${frontendUrl()}/login`;
    const template = await this.emailTemplates.render('CUSTOMER_WELCOME', { companyName: 'CortexNow', customerName: contactName, loginUrl, email: user.email, password });
    await this.mail.send({
      type: 'OTHER',
      toEmail: user.email,
      subject: template?.subject ?? 'Welcome to CortexNow',
      body: template?.body ?? `Hello ${contactName},\n\nUse the login details below to view and pay your invoices online:\n\nLogin link: ${loginUrl}\nEmail: ${user.email}\nPassword: ${password}`,
      tenantId,
    });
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

