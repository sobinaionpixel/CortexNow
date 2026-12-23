import type { EmailType } from '@prisma/client';

export interface EmailTemplateDetailRow {
  label: string;
  value: string;
}

export interface PaymentDetails {
  upiVpa?: string;
  bankName?: string;
  bankBranch?: string;
  accountName?: string;
  accountNumber?: string;
  ifsc?: string;
  qrCodeDataUrl?: string;
  payNowUrl?: string;
  /** True when Pay Now opens an online payment gateway instead of bank details. */
  onlinePayment?: boolean;
}

export interface EmailTemplateContext {
  type: EmailType;
  subject: string;
  body: string;
  toEmail: string;
  companyName?: string;
  companyAddress?: string;
  contactEmail?: string;
  logoUrl?: string;
  details?: EmailTemplateDetailRow[];
  paymentDetails?: PaymentDetails;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface TemplateMeta {
  label: string;
  accent: string;
}

const TEMPLATE_META: Record<EmailType, TemplateMeta> = {
  PROFORMA: { label: 'Proforma invoice', accent: '#2563eb' },
  INVOICE: { label: 'Proforma Invoice', accent: '#4f46e5' },
  RECEIPT: { label: 'Payment receipt', accent: '#059669' },
  CREDIT_NOTE: { label: 'Credit note', accent: '#d97706' },
  REMINDER: { label: 'Payment reminder', accent: '#dc2626' },
  OTHER: { label: 'Notification', accent: '#4b5563' },
};

export function listTemplateTypes() {
  return (Object.keys(TEMPLATE_META) as EmailType[]).map((type) => ({
    type,
    label: TEMPLATE_META[type].label,
    accent: TEMPLATE_META[type].accent,
  }));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Web addresses in an (already escaped) line become links. */
function linkify(escaped: string): string {
  return escaped.replace(
    /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)]/g,
    (url) => `<a href="${url}" target="_blank" style="color:#2563eb;word-break:break-all;">${url}</a>`,
  );
}

function bodyToHtml(value: string): string {
  return value
    .split(/\r?\n/)
    .map((line) => {
      if (line.includes('/reset-password?token=')) {
        const url = escapeHtml(line.trim());
        return '<a href="' + url + '" target="_blank" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;">Set your password</a>';
      }
      return linkify(escapeHtml(line));
    })
    .join('<br />');
}

function detailRowsHtml(rows: EmailTemplateDetailRow[]): string {
  return rows
    .map(
      (row) => `
        <tr>
          <td style="padding:6px 0;">
            <table width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="width:160px;font-size:14px;color:#4b5563;vertical-align:top;">${escapeHtml(row.label)}</td>
                <td style="width:14px;font-size:14px;color:#4b5563;vertical-align:top;">:</td>
                <td style="font-size:14px;color:#111827;font-weight:600;vertical-align:top;">${escapeHtml(row.value)}</td>
              </tr>
            </table>
          </td>
        </tr>`,
    )
    .join('');
}

export function renderEmailTemplate(ctx: EmailTemplateContext): RenderedEmail {
  const meta = TEMPLATE_META[ctx.type];
  const companyName = ctx.companyName?.trim() || 'CortexNow';
  const safeCompany = escapeHtml(companyName);
  const safeLabel = escapeHtml(meta.label);
  const safeSubject = escapeHtml(ctx.subject);

  const logoUrl = ctx.logoUrl?.trim();

  const headerHtml = `<td style="background-color:${meta.accent};padding:24px 32px;">
       <table width="100%" cellpadding="0" cellspacing="0" border="0">
         <tr>
           ${logoUrl ? `<td style="width:52px;vertical-align:middle;padding-right:14px;">
               <img src="${escapeHtml(logoUrl)}" alt="${safeCompany}" style="width:48px;height:48px;object-fit:contain;display:block;border-radius:6px;background:#ffffff22;" />
             </td>` : ''}
           <td style="vertical-align:middle;">
             <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:rgba(255,255,255,0.85);">${safeCompany}</div>
             <div style="font-size:22px;font-weight:600;color:#ffffff;margin-top:4px;">${safeLabel}</div>
           </td>
         </tr>
       </table>
     </td>`;

  const detailsHtml =
    ctx.details && ctx.details.length > 0
      ? `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e5e7eb;border-radius:12px;margin:0 0 24px;">
           <tr>
             <td style="background-color:${meta.accent}1a;padding:12px 18px;border-radius:12px 12px 0 0;">
               <p style="margin:0;color:${meta.accent};font-size:12px;font-weight:bold;letter-spacing:0.03em;text-transform:uppercase;">Details</p>
             </td>
           </tr>
           <tr>
             <td style="padding:8px 18px 16px;">
               <table width="100%" cellpadding="0" cellspacing="0" border="0">${detailRowsHtml(ctx.details)}</table>
             </td>
           </tr>
         </table>`
      : '';

  const pd = ctx.paymentDetails;
  const bankRows: EmailTemplateDetailRow[] = pd
    ? [
        pd.bankName ? { label: 'Bank', value: pd.bankName } : null,
        pd.bankBranch ? { label: 'Branch', value: pd.bankBranch } : null,
        pd.accountName ? { label: 'Account name', value: pd.accountName } : null,
        pd.accountNumber ? { label: 'Account number', value: pd.accountNumber } : null,
        pd.ifsc ? { label: 'IFSC', value: pd.ifsc } : null,
        pd.upiVpa ? { label: 'UPI ID', value: pd.upiVpa } : null,
      ].filter((row): row is EmailTemplateDetailRow => Boolean(row))
    : [];

  const paymentHtml =
    pd && (pd.payNowUrl || bankRows.length > 0 || pd.qrCodeDataUrl)
      ? `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e5e7eb;border-radius:12px;margin:0 0 24px;">
           <tr>
             <td style="background-color:#ecfdf5;padding:12px 18px;border-radius:12px 12px 0 0;">
               <p style="margin:0;color:#059669;font-size:12px;font-weight:bold;letter-spacing:0.03em;text-transform:uppercase;">Pay now</p>
             </td>
           </tr>
           <tr>
             <td style="padding:16px 18px 20px;">
               ${
                 pd.payNowUrl
                   ? `<table width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td>
                            <a href="${escapeHtml(pd.payNowUrl)}" target="_blank" style="display:inline-block;background-color:#059669;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:8px;">Pay Now</a>
                            <p style="margin:10px 0 0;font-size:12px;color:#6b7280;">${
                              pd.onlinePayment
                                ? 'Pay securely online by UPI, card or net banking. Your receipt is emailed as soon as the payment goes through.'
                                : 'View the page to scan the QR code or use the bank details &mdash; only one is needed to pay.'
                            }</p>
                          </td>
                        </tr>
                      </table>`
                   : `${
                       pd.qrCodeDataUrl && bankRows.length > 0
                         ? `<p style="margin:0 0 12px;font-size:12px;color:#6b7280;">Scan the QR code <strong>or</strong> use the bank details below &mdash; only one is needed.</p>`
                         : ''
                     }
                      <table width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          ${
                            pd.qrCodeDataUrl
                              ? `<td style="width:140px;vertical-align:top;padding-right:16px;">
                                   <img src="${pd.qrCodeDataUrl}" alt="UPI QR code" style="width:120px;height:120px;display:block;border:1px solid #e5e7eb;border-radius:8px;" />
                                   <p style="margin:6px 0 0;font-size:11px;color:#6b7280;">Scan to pay via UPI</p>
                                 </td>`
                              : ''
                          }
                          <td style="vertical-align:top;">
                            <table width="100%" cellpadding="0" cellspacing="0" border="0">${detailRowsHtml(bankRows)}</table>
                          </td>
                        </tr>
                      </table>`
               }
             </td>
           </tr>
         </table>`
      : '';

  const footerLines = [
    ctx.companyAddress?.trim() ? escapeHtml(ctx.companyAddress.trim()) : null,
    ctx.contactEmail?.trim() ? `Email: ${escapeHtml(ctx.contactEmail.trim())}` : null,
  ].filter((line): line is string => Boolean(line));

  const bodyParts = ctx.body.split(/\n---\n/).map((part) => bodyToHtml(part.trim()));

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safeSubject}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#eef2f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eef2f7;padding:30px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background-color:#ffffff;border-radius:10px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.10);">
            <tr>${headerHtml}</tr>
            <tr>
              <td style="background-color:${meta.accent};height:4px;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:30px 36px 10px;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;">
                  <tr>
                    <td style="background-color:${meta.accent}1a;border-left:4px solid ${meta.accent};padding:14px 18px;">
                      <p style="margin:0;color:${meta.accent};font-size:17px;font-weight:bold;">${safeLabel}</p>
                    </td>
                  </tr>
                </table>
                <h1 style="margin:0 0 14px;font-size:18px;font-weight:600;color:#111827;">${safeSubject}</h1>
                <p style="margin:0 0 20px;color:#444;font-size:15px;line-height:1.7;">${bodyParts[0]}</p>
                ${detailsHtml}
                ${paymentHtml}
                ${bodyParts[1] ? `<p style="margin:0 0 20px;color:#444;font-size:15px;line-height:1.7;">${bodyParts[1]}</p>` : ''}
              </td>
            </tr>
            <tr>
              <td style="background-color:#f4f6fb;border-top:1px solid #e0e0e0;padding:18px 30px;text-align:center;">
                <p style="margin:0 0 4px;color:#333;font-size:13px;font-weight:bold;">${safeCompany}</p>
                ${footerLines
                  .map((line) => `<p style="margin:0 0 4px;color:#666;font-size:12px;">${line}</p>`)
                  .join('')}
                <p style="margin:12px 0 0;color:#999;font-size:11px;">
                  This is an automated message. Please do not reply directly to this email.
                  Powered by <strong style="color:#0052cc;">CortexNow</strong>.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const detailsText =
    ctx.details && ctx.details.length > 0
      ? `\n\n${ctx.details.map((d) => `${d.label}: ${d.value}`).join('\n')}`
      : '';
  const paymentText =
    bankRows.length > 0 ? `\n\nPay now:\n${bankRows.map((r) => `${r.label}: ${r.value}`).join('\n')}` : '';
  const footerText = footerLines.length > 0 ? `\n${footerLines.join('\n')}` : '';
  const plainBody = ctx.body.replace(/\n---\n/g, '\n\n');
  const text = `${companyName} — ${meta.label}\n\n${ctx.subject}\n\n${plainBody}${detailsText}${paymentText}\n\n${footerText}\nThis is an automated message from ${companyName}. Please do not reply directly to this email.`;

  return { subject: ctx.subject, html, text };
}
