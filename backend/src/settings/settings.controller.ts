import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Get,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/credentials.service.js';
import { SettingsService, type AppSettings } from './settings.service.js';

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

// The fields of each Settings section a staff member can be given.
const STAFF_SECTION_FIELDS: Record<string, (keyof AppSettings)[]> = {
  'settings-invoice-pdf': ['invoiceRemarks', 'invoiceTerms', 'invoiceDeclaration', 'authorisedSignatory', 'signatureUrl'],
  'settings-receipt-pdf': ['receiptTerms', 'receiptDeclaration'],
  'settings-numbering': ['invoicePrefix', 'receiptPrefix'],
  'settings-bank-account': ['bankAccountName', 'bankAccountNumber', 'bankIfsc', 'bankName', 'bankBranch', 'upiVpa', 'qrCodeUrl'],
  'settings-smtp': ['smtpHost', 'smtpPort', 'smtpUser', 'smtpPass', 'smtpFrom'],
  'settings-reminders': ['reminderDaysBeforeDue', 'reminderDaysAfterDue'],
};

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  async get(@CurrentUser() user: AuthUser) {
    const all = await this.settings.get();
    if (user.role !== 'STAFF') return all;
    // Staff get the company details and number prefixes (read on the invoice and
    // receipt pages too) and only the Settings sections they were given.
    const granted = new Set(user.featurePermissions ?? []);
    const hidden = new Set(
      Object.entries(STAFF_SECTION_FIELDS)
        .filter(([feature]) => !granted.has('route-settings') || !granted.has(feature))
        .flatMap(([, fields]) => fields as string[]),
    );
    for (const always of ['invoicePrefix', 'receiptPrefix']) hidden.delete(always);
    if (hidden.has('smtpHost')) hidden.add('smtpPassSet');
    return Object.fromEntries(Object.entries(all).filter(([key]) => !hidden.has(key)));
  }

  @Patch()
  update(@Body() body: Partial<AppSettings>, @CurrentUser() user: AuthUser) {
    // Business owners and Super Admins edit everything. Staff change only the
    // sections their Business Owner gave them; the page sends every field, so
    // the rest are dropped rather than refused. Company information and
    // User access & security are never staff sections.
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'BUSINESS_OWNER') {
      const granted = new Set(user.featurePermissions ?? []);
      if (!granted.has('route-settings')) throw new ForbiddenException('You do not have permission to change settings.');
      const allowed = new Set<string>(Object.entries(STAFF_SECTION_FIELDS).filter(([feature]) => granted.has(feature)).flatMap(([, fields]) => fields));
      const permitted = Object.fromEntries(Object.entries(body).filter(([key]) => allowed.has(key))) as Partial<AppSettings>;
      if (Object.keys(permitted).length === 0) throw new ForbiddenException('You do not have permission to change these settings.');
      return this.settings.update(permitted, user.id, user.tenantId);
    }
    return this.settings.update(body, user.id, user.tenantId);
  }

  @Post('qr-code')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: 'uploads/qr-codes',
        filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname)}`),
      }),
      limits: { fileSize: 2 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
          cb(new BadRequestException('Only PNG, JPEG or WebP images are allowed.'), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  async uploadQrCode(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthUser) {
    if (!file) throw new BadRequestException('No file uploaded.');
    if (user.role === 'STAFF' && !user.featurePermissions?.includes('settings-bank-account')) throw new ForbiddenException('Bank account information permission is required.');
    return this.settings.update({ qrCodeUrl: `/uploads/qr-codes/${file.filename}` }, user.id);
  }

  @Post('logo')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: 'uploads/logos',
        filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname)}`),
      }),
      limits: { fileSize: 2 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
          cb(new BadRequestException('Only PNG, JPEG or WebP images are allowed.'), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  async uploadLogo(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthUser) {
    if (!file) throw new BadRequestException('No file uploaded.');
    if (user.role === 'STAFF') throw new ForbiddenException('Only the Business Owner can change company information.');
    return this.settings.update({ logoUrl: `/uploads/logos/${file.filename}` }, user.id);
  }
}
