import { describe, expect, it } from 'vitest';
import { subscriptionFields } from './subscription-plans.service.js';

const terms = {
  name: 'Monthly Basic',
  billingCycle: 'MONTHLY',
  baseRate: 100,
  gstRate: 18,
  dueDays: 15,
};

describe('subscription plan terms', () => {
  it('defaults to one time and stores no installment count', () => {
    expect(subscriptionFields(terms)).toMatchObject({ pricingBasis: 'ONE_TIME', installmentCount: null });
  });

  it('requires two or more installments when the basis is installment', () => {
    expect(subscriptionFields({ ...terms, pricingBasis: 'INSTALLMENT', installmentCount: 3 }))
      .toMatchObject({ pricingBasis: 'INSTALLMENT', installmentCount: 3 });
    expect(() => subscriptionFields({ ...terms, pricingBasis: 'INSTALLMENT', installmentCount: 1 }))
      .toThrow(/installments/);
  });

  it('clears the installment count for a one time plan', () => {
    expect(subscriptionFields({ ...terms, pricingBasis: 'ONE_TIME', installmentCount: 3 }).installmentCount).toBeNull();
  });
});
