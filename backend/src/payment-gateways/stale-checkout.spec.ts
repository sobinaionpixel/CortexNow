import { describe, expect, it, vi } from 'vitest';
import { GatewayCheckoutService } from './gateway-checkout.service.js';

/** A PayU checkout for `amount` on an invoice that now has `balanceDue` left. */
function setup(amount: number, balanceDue: number, status = 'PARTIALLY_PAID') {
  const attempt = {
    id: 'a1b2c3d4-0000-4000-8000-000000000001',
    status: 'CREATED',
    amount,
    invoiceId: 'inv-1',
    expiresAt: new Date(Date.now() + 30 * 60_000),
    gateway: { id: 'gw', provider: 'PAYU', mode: 'TEST' },
    invoice: {
      id: 'inv-1', invoiceNumber: 'CN-1', billingPeriod: '2026-12', status, balanceDue,
      billToNameSnapshot: 'School', tenant: { name: 'School', contacts: [{ name: 'A', email: 'a@example.com', phone: '9876543210', receivesInvoices: true, isActive: true }] },
    },
  };
  const prisma = { gatewayPaymentAttempt: { findUnique: vi.fn().mockResolvedValue(attempt) } };
  const gateways = { credentials: () => ({ keyId: 'key', keySecret: 'salt' }) };
  return new GatewayCheckoutService(prisma as never, gateways as never, {} as never);
}

describe('PayU form for an open checkout', () => {
  it('is given while the checkout amount is within the balance due', async () => {
    const result = await setup(10_000, 18_040).checkoutForm('a1b2c3d4-0000-4000-8000-000000000001');
    expect(result?.form.fields.amount).toBe('10000.00');
  });

  it('is refused once a later payment leaves less due than the checkout asks for', async () => {
    // Opened for the full ₹33,040, then ₹15,000 was paid by bank transfer.
    await expect(setup(33_040, 18_040).checkoutForm('a1b2c3d4-0000-4000-8000-000000000001')).resolves.toBeNull();
  });

  it('is refused once the invoice is paid or cancelled', async () => {
    await expect(setup(1_000, 0, 'PAID').checkoutForm('a1b2c3d4-0000-4000-8000-000000000001')).resolves.toBeNull();
    await expect(setup(1_000, 18_040, 'CANCELLED').checkoutForm('a1b2c3d4-0000-4000-8000-000000000001')).resolves.toBeNull();
  });
});
