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
      // Only a delivered email blocks a repeat; a failed one may be tried again.
      if (existing?.status === 'SENT') return existing;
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

    const outcome = {
      toEmail: input.toEmail,
      subject: input.subject,
      status,
      providerMessageId,
      errorMessage: errorMessage?.slice(0, 1000) ?? null,
      sentAt: status === 'SENT' ? new Date() : null,
    };

    if (input.dedupeKey) {
      return this.prisma.emailLog.upsert({
        where: { dedupeKey: input.dedupeKey },
        update: { ...outcome, attempts: { increment: 1 } },
        create: {
          ...outcome,
          type: input.type,
          tenantId: input.tenantId ?? null,
          billingAccountId: input.billingAccountId ?? null,
          proformaId: input.proformaId ?? null,
          invoiceId: input.invoiceId ?? null,
          receiptId: input.receiptId ?? null,
          attempts: 1,
          dedupeKey: input.dedupeKey,
        },
      });
    }

    return this.prisma.emailLog.create({
      data: {
        type: input.type,
        tenantId: input.tenantId ?? null,
        billingAccountId: input.billingAccountId ?? null,
        proformaId: input.proformaId ?? null,
        invoiceId: input.invoiceId ?? null,
        receiptId: input.receiptId ?? null,
        ...outcome,
        attempts: 1,
      },
    });
  }
}
