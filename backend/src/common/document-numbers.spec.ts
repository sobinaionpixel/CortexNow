import { describe, expect, it, vi } from 'vitest';
import { SettingsService } from '../settings/settings.service.js';
import { TenantsService } from '../tenants/tenants.service.js';
import { MAX_INVOICE_NUMBER, MAX_INVOICE_PREFIX } from './document-numbers.js';

function settingsWith(stored: Record<string, unknown>) {
  const upsert = vi.fn();
  const prisma = { setting: { findUnique: async () => ({ value: stored }), upsert } };
  return { service: new SettingsService(prisma as never, { record: async () => {} } as never), upsert };
}

describe('document number prefixes', () => {
  it('fits the longest allowed invoice prefix in the column', () => {
    expect(`${'X'.repeat(MAX_INVOICE_PREFIX)}-2027-01-0001`).toHaveLength(MAX_INVOICE_NUMBER);
  });

  it('refuses a new invoice prefix that would break invoicing', async () => {
    const { service, upsert } = settingsWith({ invoicePrefix: 'CN' });
    await expect(service.update({ invoicePrefix: 'ACME' }, 'a')).rejects.toThrow('at most 3 characters');
    expect(upsert).not.toHaveBeenCalled();
  });

  it('lets other settings be saved while an older long prefix is still stored', async () => {
    const { service, upsert } = settingsWith({ invoicePrefix: 'OLDPREFIX' });
    await service.update({ invoicePrefix: 'OLDPREFIX', companyName: '' }, 'a');
    expect(upsert).toHaveBeenCalled();
  });
});

describe('customer contact email', () => {
  it('refuses a value that is not an email address', async () => {
    const service = new TenantsService({} as never, {} as never);
    await expect(service.create({ code: 'C', name: 'N', contacts: [{ name: 'a', email: 'not-an-email' }] })).rejects.toThrow('not a valid email');
  });
});
