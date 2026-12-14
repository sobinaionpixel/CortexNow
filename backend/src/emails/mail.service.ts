import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { EmailType } from '@prisma/client';

interface SendInput {
  type: EmailType;
  toEmail: string;
  subject: string;
  body: string;
  tenantId?: string | null;
  billingAccountId?: string | null;
  proformaId?: string | null;
  invoiceId?: string | null;
  receiptId?: string | null;
  dedupeKey?: string | null;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async send(input: SendInput) {
    if (input.dedupeKey) {
      const existing = await this.prisma.emailLog.findUnique({ where: { dedupeKey: input.dedupeKey } });
      if (existing) return existing;
    }

    const raw = await this.settings.getRaw();
    const configured = Boolean(raw.smtpHost && raw.smtpUser && raw.smtpFrom && raw.smtpPass);

    let status: 'SENT' | 'FAILED' = 'FAILED';
    let errorMessage: string | null = null;
    let providerMessageId: string | null = null;

    if (!configured) {
      errorMessage = 'SMTP is not configured. Set it up in Application Settings to enable real email delivery.';
    } else {
      try {
        const transport = nodemailer.createTransport({
          host: raw.smtpHost,
          port: Number(raw.smtpPort) || 587,
          secure: Number(raw.smtpPort) === 465,
          auth: { user: raw.smtpUser, pass: raw.smtpPass },
        });
        const info = await transport.sendMail({
          from: raw.smtpFrom,
          to: input.toEmail,
          subject: input.subject,
          text: input.body,
        });
        status = 'SENT';
        providerMessageId = info.messageId ?? null;
      } catch (err) {
        status = 'FAILED';
        errorMessage = err instanceof Error ? err.message : 'Unknown error sending email.';
        this.logger.warn(`Email send failed: ${errorMessage}`);
      }
    }

    return this.prisma.emailLog.create({
      data: {
        type: input.type,
        tenantId: input.tenantId ?? null,
        billingAccountId: input.billingAccountId ?? null,
        proformaId: input.proformaId ?? null,
        invoiceId: input.invoiceId ?? null,
        receiptId: input.receiptId ?? null,
        toEmail: input.toEmail,
        subject: input.subject,
        status,
        providerMessageId,
        errorMessage,
        attempts: 1,
        dedupeKey: input.dedupeKey ?? null,
        sentAt: status === 'SENT' ? new Date() : null,
      },
    });
  }
}
