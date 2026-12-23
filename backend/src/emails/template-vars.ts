import { frontendUrl } from '../payment-gateways/urls.js';

/*
 * Values that email templates can use as {{placeholders}}. The wording itself
 * is not kept here: each template is written and edited on the Email Templates
 * page and stored in the database.
 */

interface CompanySettings {
  companyName?: string | null;
  companyEmail?: string | null;
  companyPhone?: string | null;
}

/** {{companyName}}, {{companyEmail}} and {{companyPhone}}: the sender's details from settings. */
export function companyVars(settings: CompanySettings): Record<string, string> {
  return {
    companyName: settings.companyName?.trim() || 'CortexNow',
    companyEmail: settings.companyEmail?.trim() || '',
    companyPhone: settings.companyPhone?.trim() || '',
  };
}

/** {{contactName}}: the contact person, or the customer when the contact has no name. */
export function greetingName(contact: { name?: string | null } | null, customerName: string): string {
  return contact?.name?.trim() || customerName;
}

/** {{payNowUrl}}: the customer's pay page for an invoice. */
export function payNowUrl(invoiceId: string): string {
  return `${frontendUrl()}/pay/${invoiceId}`;
}
