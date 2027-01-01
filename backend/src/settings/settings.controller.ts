import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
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
import { uploadsRoot } from '../common/urls.js';

// The saved file's extension comes from this table, never from the uploader's file name.
const IMAGE_EXTENSIONS: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

/** Upload options for a Settings image: PNG, JPEG or WebP up to 2 MB, saved under UPLOADS_DIR/<folder>. */
function imageUpload(folder: string) {
  return {
    storage: diskStorage({
      destination: (_req, _file, cb) => {
        const dir = join(uploadsRoot(), folder);
        mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) => cb(null, `${randomUUID()}${IMAGE_EXTENSIONS[file.mimetype] ?? '.bin'}`),
    }),
    limits: { fileSize: 2 * 1024 * 1024, files: 1 },
    fileFilter: (_req: unknown, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) => {
      if (!IMAGE_EXTENSIONS[file.mimetype]) {
        cb(new BadRequestException('Only PNG, JPEG or WebP images are allowed.'), false);
        return;
      }
      cb(null, true);
    },
  };
}

/** The image type the file's bytes actually are, or null. */
async function sniffImage(path: string): Promise<string | null> {
  const handle = await open(path, 'r');
  try {
    const head = Buffer.alloc(12);
    await handle.read(head, 0, 12, 0);
    if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
    if (head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return null;
  } finally {
    await handle.close();
  }
}

/** Keeps the upload only if its bytes match its declared image type; otherwise deletes it and refuses. */
async function acceptImage(file: Express.Multer.File | undefined): Promise<Express.Multer.File> {
  if (!file) throw new BadRequestException('No file uploaded.');
  if ((await sniffImage(file.path)) !== file.mimetype) {
    await unlink(file.path).catch(() => undefined);
    throw new BadRequestException('The file is not a valid PNG, JPEG or WebP image.');
  }
  return file;
}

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
  @UseInterceptors(FileInterceptor('file', imageUpload('qr-codes')))
  async uploadQrCode(@UploadedFile() upload: Express.Multer.File, @CurrentUser() user: AuthUser) {
    if (user.role === 'STAFF' && !user.featurePermissions?.includes('settings-bank-account')) {
      if (upload) await unlink(upload.path).catch(() => undefined);
      throw new ForbiddenException('Bank account information permission is required.');
    }
    const file = await acceptImage(upload);
    return this.settings.update({ qrCodeUrl: `/uploads/qr-codes/${file.filename}` }, user.id);
  }

  @Post('logo')
  @UseInterceptors(FileInterceptor('file', imageUpload('logos')))
  async uploadLogo(@UploadedFile() upload: Express.Multer.File, @CurrentUser() user: AuthUser) {
    if (user.role === 'STAFF') {
      if (upload) await unlink(upload.path).catch(() => undefined);
      throw new ForbiddenException('Only the Business Owner can change company information.');
    }
    const file = await acceptImage(upload);
    return this.settings.update({ logoUrl: `/uploads/logos/${file.filename}` }, user.id);
  }
}
