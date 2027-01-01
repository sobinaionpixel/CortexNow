import { describe, expect, it } from 'vitest';
import { istDateString, istToday, istYear, istYearMonth } from './dates.js';

describe('India dates', () => {
  it('uses the Indian calendar day, whatever the server time zone', () => {
    // 31 Dec 2026 19:00 UTC is already 1 Jan 2027 00:30 in India.
    const newYearIst = new Date('2026-12-31T19:00:00Z');
    expect(istDateString(newYearIst)).toBe('2027-01-01');
    expect(istYear(newYearIst)).toBe(2027);
    expect(istYearMonth(newYearIst)).toBe('2027-01');
    expect(istToday(newYearIst).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
  it('is the same day during Indian daytime', () => {
    expect(istDateString(new Date('2026-12-23T08:00:00Z'))).toBe('2026-12-23');
  });
});
