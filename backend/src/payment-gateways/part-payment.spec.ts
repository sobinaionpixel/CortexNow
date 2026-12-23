import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseRequestedAmount } from './gateway-checkout.service.js';

describe('parseRequestedAmount (online part payments)', () => {
  it('means the whole balance when no amount is given', () => {
    expect(parseRequestedAmount(undefined)).toBeNull();
    expect(parseRequestedAmount(null)).toBeNull();
    expect(parseRequestedAmount('')).toBeNull();
  });

  it('accepts rupees with up to two decimals, as a number or a string', () => {
    expect(parseRequestedAmount(5000)).toBe(5000);
    expect(parseRequestedAmount(1234.5)).toBe(1234.5);
    expect(parseRequestedAmount(0.1 + 0.2 + 99.7)).toBe(100);
    expect(parseRequestedAmount('7500.25')).toBe(7500.25);
    expect(parseRequestedAmount(' 1 ')).toBe(1);
  });

  it.each([
    ['too many decimals', 10.005],
    ['too many decimals in text', '10.005'],
    ['below the minimum', 0.5],
    ['zero', 0],
    ['negative', -100],
    ['not a number', 'abc'],
    ['an exponent', '1e3'],
    ['infinite', Number.POSITIVE_INFINITY],
    ['NaN', Number.NaN],
    ['a non-amount type', { amount: 100 }],
  ])('refuses %s', (_label, value) => {
    expect(() => parseRequestedAmount(value)).toThrow(BadRequestException);
  });
});
