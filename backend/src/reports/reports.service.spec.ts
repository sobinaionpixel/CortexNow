import { describe, expect, it } from 'vitest';
import { ReportsService } from './reports.service.js';

describe('report date filters', () => {
  const service = new ReportsService({ invoice: { findMany: async () => [] } } as never);

  it('refuses a date that cannot be read, instead of failing with a server error', async () => {
    await expect(service.tax({ from: 'garbage' })).rejects.toThrow('YYYY-MM-DD');
  });

  it('accepts a normal range', async () => {
    await expect(service.tax({ from: '2027-01-01', to: '2027-01-31' })).resolves.toEqual([]);
  });
});
