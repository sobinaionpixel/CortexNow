import { describe, expect, it, vi } from 'vitest';
import { GatewayCheckoutService } from './gateway-checkout.service.js';

const HOUR = 60 * 60_000;

function setup(attempts: { id: string; status: string; expiresAt: Date }[], outcomes: Record<string, unknown>) {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    gatewayPaymentAttempt: { findMany: vi.fn().mockResolvedValue(attempts), updateMany },
  };
  const service = new GatewayCheckoutService(prisma as never, {} as never, {} as never);
  vi.spyOn(service, 'reconcile').mockImplementation(async (id: string) => {
    const outcome = outcomes[id];
    if (outcome instanceof Error) throw outcome;
    return outcome as never;
  });
  return { service, updateMany };
}

describe('background check of open checkouts', () => {
  const now = new Date('2026-12-22T12:00:00Z');

  it('applies paid checkouts, expires long-dead ones and keeps recent ones open', async () => {
    const { service, updateMany } = setup(
      [
        { id: 'paid', status: 'CREATED', expiresAt: new Date(now.getTime() + HOUR) },
        { id: 'dead', status: 'CREATED', expiresAt: new Date(now.getTime() - 25 * HOUR) },
        { id: 'recent', status: 'CREATED', expiresAt: new Date(now.getTime() - HOUR) },
      ],
      { paid: { status: 'PAID', receiptNumber: 'R1' }, dead: { status: 'PENDING' }, recent: { status: 'PENDING' } },
    );
    await expect(service.sweepOpenCheckouts(now)).resolves.toEqual({ checked: 3, paid: 1, expired: 1 });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'dead', status: 'CREATED' },
      data: { status: 'EXPIRED', failureReason: 'The payment link expired without a payment.' },
    });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: 'recent', status: 'CREATED' }, data: { updatedAt: now } });
    expect(updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'paid' }) }));
  });

  it('carries on past a gateway error and never expires a checkout it could not check', async () => {
    const { service, updateMany } = setup(
      [
        { id: 'broken', status: 'CREATED', expiresAt: new Date(now.getTime() - 48 * HOUR) },
        { id: 'paid', status: 'CREATED', expiresAt: new Date(now.getTime() + HOUR) },
      ],
      { broken: new Error('gateway down'), paid: { status: 'PAID', receiptNumber: 'R2' } },
    );
    await expect(service.sweepOpenCheckouts(now)).resolves.toEqual({ checked: 2, paid: 1, expired: 0 });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('does not run twice at the same time', async () => {
    const { service } = setup([{ id: 'a', status: 'CREATED', expiresAt: now }], { a: { status: 'PENDING' } });
    const [first, second] = await Promise.all([service.sweepOpenCheckouts(now), service.sweepOpenCheckouts(now)]);
    expect([first.checked, second.checked].sort()).toEqual([0, 1]);
  });
});
