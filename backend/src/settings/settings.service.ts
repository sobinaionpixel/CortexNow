import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { MAX_INVOICE_PREFIX, MAX_RECEIPT_PREFIX } from '../common/document-numbers.js';

const SETTINGS_KEY = 'app_settings';

const PREFIX_LIMITS = [
  ['invoicePrefix', 'Invoice prefix', MAX_INVOICE_PREFIX],
  ['receiptPrefix', 'Receipt prefix', MAX_RECEIPT_PREFIX],
] as const;

export interface AppSettings {
  companyName: string;
  companyAddress: string;
  companyGstin: string;
  companyPan: string;
  companyState: string;
  companyEmail: string;
  companyPhone: string;
  invoiceRemarks: string;
  invoiceTerms: string;
  invoiceDeclaration: string;
  receiptTerms: string;
  receiptDeclaration: string;
  authorisedSignatory: string;
  signatureUrl: string;
  invoicePrefix: string;
  receiptPrefix: string;
  logoUrl: string;
  logoWidth: number;
  logoHeight: number;
  qrCodeUrl: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  bankBranch: string;
  upiVpa: string;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  smtpFrom: string;
  smtpPass?: string;
  reminderDaysBeforeDue: number;
  reminderDaysAfterDue: number;
  requireMfaForAdmins: boolean;
}

const DEFAULTS: AppSettings = {
  companyName: '',
  companyAddress: '',
  companyGstin: '',
  companyPan: '',
  companyState: '',
  companyEmail: '',
  companyPhone: '',
  invoiceRemarks: '',
  invoiceTerms: '',
  invoiceDeclaration: '',
  receiptTerms: '',
  receiptDeclaration: '',
  authorisedSignatory: '',
  signatureUrl: '',
  invoicePrefix: 'CN',
  receiptPrefix: 'RCPT',
  logoUrl: '',
  logoWidth: 150,
  logoHeight: 60,
  qrCodeUrl: '',
  bankAccountName: '',
  bankAccountNumber: '',
  bankIfsc: '',
  bankName: '',
  bankBranch: '',
  upiVpa: '',
  smtpHost: '',
  smtpPort: '587',
  smtpUser: '',
  smtpFrom: '',
  reminderDaysBeforeDue: 3,
  reminderDaysAfterDue: 3,
  requireMfaForAdmins: false,
};

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async get(): Promise<AppSettings & { smtpPassSet: boolean }> {
    const row = await this.prisma.setting.findUnique({ where: { key: SETTINGS_KEY } });
    const stored = { ...DEFAULTS, ...((row?.value as Partial<AppSettings>) ?? {}) };
    const smtpPassSet = Boolean(stored.smtpPass);
    delete stored.smtpPass;
    return { ...stored, smtpPassSet };
  }

  /** Internal use only (sending email) — includes the raw SMTP password. */
  async getRaw(): Promise<AppSettings> {
    const row = await this.prisma.setting.findUnique({ where: { key: SETTINGS_KEY } });
    return { ...DEFAULTS, ...((row?.value as Partial<AppSettings>) ?? {}) };
  }

  async update(input: Partial<AppSettings>, adminId: string, tenantId?: string | null) {
    const beforeRaw = await this.getRaw();
    const beforeSafe = await this.get();

    // Only a changed prefix is checked: the Settings page sends every field, and an
    // older saved value must not block saving the rest.
    for (const [key, label, max] of PREFIX_LIMITS) {
      const value = input[key];
      if (value !== undefined && value !== beforeRaw[key] && String(value).trim().length > max) {
        throw new BadRequestException(`${label} can be at most ${max} characters.`);
      }
    }

    const next = { ...beforeRaw, ...input };
    if (!input.smtpPass) next.smtpPass = beforeRaw.smtpPass;

    await this.prisma.setting.upsert({
      where: { key: SETTINGS_KEY },
      create: { key: SETTINGS_KEY, value: next },
      update: { value: next },
    });
    if (tenantId && typeof input.companyName === 'string' && input.companyName.trim()) {
      await this.prisma.tenant.update({ where: { id: tenantId }, data: { name: input.companyName.trim() } });
    }

    const nextSafe = await this.get();

    await this.auditLog.record({
      actorId: adminId,
      action: 'SETTINGS_UPDATED',
      entityType: 'Setting',
      entityId: SETTINGS_KEY,
      before: beforeSafe,
      after: nextSafe,
    });

    return nextSafe;
  }

  async isSmtpConfigured() {
    const settings = await this.getRaw();
    return Boolean(settings.smtpHost && settings.smtpUser && settings.smtpFrom && settings.smtpPass);
  }
}
