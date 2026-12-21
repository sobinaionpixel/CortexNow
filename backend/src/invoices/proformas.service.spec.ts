import { describe, expect, it, vi } from 'vitest';
import { ProformasService } from './proformas.service.js';

function setup(installmentScheduleId: string | null = null) {
  const line = { id: 'line', itemType: 'CATALOG_ITEM', description: 'ABCD × 78', quantity: 78, unitPrice: 242, amount: 18876 };
  const invoice = {
    proformaNumber: 'PRO-1A', engagementId: 'linked', installmentScheduleId,
    items: [line], grossAmount: 18876, discountAmount: 0, taxableAmount: 18876, taxAmount: 0,
  };
  const tx = {
    proformaInvoice: {
      findUnique: () => invoice, findFirst: () => null,
      update: vi.fn(({ data }) => Object.assign(invoice, data)),
    },
    proformaItem: {
      findMany: () => [line],
      update: vi.fn(({ data }) => Object.assign(line, data)),
    },
    adminUser: { findUnique: () => null },
    proformaSchool: { findFirst: () => null },
    productEngagement: { update: vi.fn() },
  };
  const prisma = { ...tx, $transaction: (run: (db: typeof tx) => unknown) => run(tx) };
  const service = new ProformasService(prisma as never, {} as never, { record: vi.fn() } as never,
    {} as never, {} as never, {} as never, {} as never);
  const edit = (quantity: number, unitPrice: number) =>
    service.editProforma('pro', { items: [{ id: 'line', quantity, unitPrice }] }, 'admin');
  return { edit, update: tx.productEngagement.update };
}

describe('editing a subscription proforma', () => {
  it('saves both submitted terms on the linked subscription even if only quantity changed', async () => {
    const { edit, update } = setup();
    const result = await edit(81, 242);
    expect(update).toHaveBeenCalledWith({ where: { id: 'linked' }, data: { quantity: 81, agreedRate: 242 } });
    expect(result.items[0].description).toBe('ABCD × 81');
    expect(result.estimatedTotal).toBe(19602);
  });

  it('returns the new terms and refresh flag after changing both fields', async () => {
    const { edit, update } = setup();
    const saved = await edit(85, 257.55);
    expect(saved.updatesEngagement).toBe(true);
    expect(saved.items[0]).toMatchObject({ quantity: 85, unitPrice: 257.55 });
    expect(update).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'linked' }, data: { quantity: 85, agreedRate: 257.55 },
    });
  });

  it('keeps paise on a rate change', async () => {
    const { edit, update } = setup();
    await edit(78, 242.55);
    expect(update).toHaveBeenCalledWith({ where: { id: 'linked' }, data: { quantity: 78, agreedRate: 242.55 } });
  });

  it('leaves the full subscription alone for installment edits', async () => {
    const { edit, update } = setup('schedule');
    await edit(1, 300);
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects fractional subscription quantities', async () => {
    const { edit, update } = setup();
    await expect(edit(1.5, 242)).rejects.toThrow('whole number');
    expect(update).not.toHaveBeenCalled();
  });
});
