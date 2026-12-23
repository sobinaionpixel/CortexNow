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

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get() {
    return this.settings.get();
  }

  @Patch()
  update(@Body() body: Partial<AppSettings>, @CurrentUser() user: AuthUser) {
    // Business owners and Super Admins may edit sensitive configuration. Staff
    // will use explicit permissions when staff roles are enabled.
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'BUSINESS_OWNER') {
      const bankFields = ['bankAccountName', 'bankAccountNumber', 'bankIfsc', 'bankName', 'bankBranch', 'upiVpa'];
      const smtpFields = ['smtpHost', 'smtpPort', 'smtpUser', 'smtpPass', 'smtpFrom'];
      const has = (fields: string[]) => fields.some((key) => Object.prototype.hasOwnProperty.call(body, key));
      if (has(bankFields) && !user.featurePermissions?.includes('settings-bank-account')) throw new ForbiddenException('Bank account information permission is required.');
      if (has(smtpFields) && !user.featurePermissions?.includes('settings-smtp')) throw new ForbiddenException('SMTP configuration permission is required.');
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
    return this.settings.update({ logoUrl: `/uploads/logos/${file.filename}` }, user.id);
  }
}
