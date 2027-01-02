import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import dns from 'node:dns';
import { SendMailClient } from 'zeptomail';
import QRCode from 'qrcode';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { renderEmailTemplate, type EmailTemplateDetailRow, type RenderedEmail } from './email-templates.js';
import type { EmailType } from '@prisma/client';
import { frontendUrl, publicUploadUrl } from '../common/urls.js';

dns.setDefaultResultOrder('ipv4first');

interface Attachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

interface SendInput {
  type: EmailType;
  toEmail: string;
  subject: string;
  body: string;
  details?: EmailTemplateDetailRow[];
  /** Amount due, used to build a UPI QR code for REMINDER emails. Omit to generate a QR with no fixed amount. */
  amountDue?: number;
  tenantId?: string | null;
  billingAccountId?: string | null;
  proformaId?: string | null;
  invoiceId?: string | null;
  receiptId?: string | null;
  dedupeKey?: string | null;
  attachments?: Attachment[];
}

interface ZeptoConfig {
  url: string;
  token: string;
  fromAddress: string;
  fromName: string;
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
      if (existing && existing.status === 'SENT') return existing;
    }

    const raw = await this.settings.getRaw();
    const smtpConfigured = Boolean(raw.smtpHost && raw.smtpUser && raw.smtpFrom && raw.smtpPass);
    // Prefer tenant-configured SMTP. ZeptoMail is the fallback when SMTP is not configured.
    const zepto = smtpConfigured ? null : this.getZeptoConfig();
    const configured = zepto || smtpConfigured;

    const paymentDetails =
      input.type === 'REMINDER' || input.type === 'INVOICE'
        ? await this.buildPaymentDetails(raw, input.amountDue, input.invoiceId)
        : undefined;

    const rendered = renderEmailTemplate({
      type: input.type,
      subject: input.subject,
      body: input.body,
      toEmail: input.toEmail,
      companyName: raw.companyName,
      companyAddress: raw.companyAddress,
      contactEmail: raw.smtpFrom,
      logoUrl: raw.logoUrl?.startsWith('/uploads/') ? publicUploadUrl(raw.logoUrl) : raw.logoUrl,
      details: input.details,
      paymentDetails,
    });

    let status: 'SENT' | 'FAILED' = 'FAILED';
    let errorMessage: string | null = null;
    let providerMessageId: string | null = null;

    if (!configured) {
      errorMessage =
        'Email is not configured. Set ZEPTOMAIL_TOKEN in the environment or configure SMTP in Application Settings.';
    } else if (zepto) {
      try {
        providerMessageId = await this.sendViaZepto(zepto, input.toEmail, rendered, input.attachments);
        status = 'SENT';
      } catch (err) {
        errorMessage = err instanceof Error ? err.message : 'Unknown error sending email.';
        this.logger.warn(`ZeptoMail send failed: ${errorMessage}`);
      }
    } else {
      try {
        const transport = nodemailer.createTransport({
          // Work around the local Node DNS timeout for Gmail SMTP. The TLS
          // server name remains smtp.gmail.com so certificate validation is
          // still performed against Gmail's hostname.
          host: raw.smtpHost === 'smtp.gmail.com' ? '192.178.211.108' : raw.smtpHost,
          port: Number(raw.smtpPort) || 587,
          secure: Number(raw.smtpPort) === 465,
          auth: { user: raw.smtpUser, pass: raw.smtpPass },
          ...(raw.smtpHost === 'smtp.gmail.com' ? { tls: { servername: 'smtp.gmail.com' } } : {}),
        });
        const info = await transport.sendMail({
          from: raw.smtpFrom,
          to: input.toEmail,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          attachments: input.attachments?.map((a) => ({
            filename: a.filename,
            content: a.content,
            contentType: a.contentType,
          })),
        });
        status = 'SENT';
        providerMessageId = info.messageId ?? null;
      } catch (err) {
        errorMessage = err instanceof Error ? err.message : 'Unknown error sending email.';
        this.logger.warn(`SMTP send failed: ${errorMessage}`);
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

  /** Builds a real payment block from the company's own configured UPI/bank details. Returns undefined if none are set. */
  private async buildPaymentDetails(
    raw: Awaited<ReturnType<SettingsService['getRaw']>>,
    amountDue?: number,
    invoiceId?: string | null,
  ): Promise<import('./email-templates.js').PaymentDetails | undefined> {
    // With an online payment gateway on, Pay Now takes the customer straight to it.
    if (invoiceId && (await this.prisma.paymentGateway.count({ where: { isActive: true } })) > 0) {
      return { payNowUrl: `${frontendUrl()}/pay/${invoiceId}`, onlinePayment: true };
    }

    const upiVpa = raw.upiVpa?.trim() || undefined;
    const bankName = raw.bankName?.trim() || undefined;
    const bankBranch = raw.bankBranch?.trim() || undefined;
    const accountName = raw.bankAccountName?.trim() || undefined;
    const accountNumber = raw.bankAccountNumber?.trim() || undefined;
    const ifsc = raw.bankIfsc?.trim() || undefined;

    const uploadedQrUrl = raw.qrCodeUrl?.trim() || undefined;
    if (!upiVpa && !bankName && !accountNumber && !uploadedQrUrl) return undefined;

    let qrCodeDataUrl: string | undefined;
    if (uploadedQrUrl) {
      qrCodeDataUrl = publicUploadUrl(uploadedQrUrl);
    } else if (upiVpa) {
      const payeeName = encodeURIComponent(raw.companyName?.trim() || 'CortexNow');
      let upiLink = `upi://pay?pa=${upiVpa}&pn=${payeeName}&cu=INR`;
      if (amountDue && amountDue > 0) upiLink += `&am=${amountDue.toFixed(2)}`;
      try {
        qrCodeDataUrl = await QRCode.toDataURL(upiLink, { margin: 1, width: 240 });
      } catch (err) {
        this.logger.warn(`Could not generate UPI QR code: ${err instanceof Error ? err.message : err}`);
      }
    }

    const payNowUrl = invoiceId
      ? `${frontendUrl()}/pay/${invoiceId}`
      : undefined;

    return { upiVpa, bankName, bankBranch, accountName, accountNumber, ifsc, qrCodeDataUrl, payNowUrl };
  }

  /** ZeptoMail is enabled when an API token and a from address are present in the environment. */
  private getZeptoConfig(): ZeptoConfig | null {
    const token = process.env.ZEPTOMAIL_TOKEN?.trim();
    const fromAddress = process.env.MAIL_FROM_ADDRESS?.trim();
    if (!token || !fromAddress) return null;

    return {
      url: process.env.ZEPTOMAIL_URL?.trim() || 'https://api.zeptomail.com/v1.1/email',
      token,
      fromAddress,
      fromName: process.env.MAIL_FROM_NAME?.trim() || 'CortexNow',
    };
  }

  private async sendViaZepto(
    config: ZeptoConfig,
    toEmail: string,
    rendered: RenderedEmail,
    attachments?: Attachment[],
  ): Promise<string | null> {
    const client = new SendMailClient({ url: config.url, token: config.token });
    const resp = await client.sendMail({
      from: { address: config.fromAddress, name: config.fromName },
      to: [{ email_address: { address: toEmail, name: toEmail } }],
      subject: rendered.subject,
      htmlbody: rendered.html,
      textbody: rendered.text,
      attachments: attachments?.map((a) => ({
        name: a.filename,
        content: a.content.toString('base64'),
        mime_type: a.contentType,
      })),
    });

    return resp?.data?.[0]?.message_id ?? resp?.request_id ?? null;
  }
}
