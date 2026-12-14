import { BadRequestException } from '@nestjs/common';

/** Largest value a DECIMAL(12,2) money column can hold. */
export const MAX_MONEY = 9_999_999_999.99;

export function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** A positive amount with at most two decimal places. */
export function positiveMoney(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_MONEY) {
    throw new BadRequestException(`${label} must be a number greater than zero.`);
  }
  if (Math.abs(round2(value) - value) > 1e-9) {
    throw new BadRequestException(`${label} can have at most two decimal places.`);
  }
  return value;
}

export function optionalText(value: unknown, label: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new BadRequestException(`${label} can be at most ${max} characters.`);
  return trimmed || null;
}

export function calendarDate(value: unknown, label: string): Date {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    // Rejects dates such as 2026-02-31, which Date would roll over into March.
    if (!Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)) return date;
  }
  throw new BadRequestException(`${label} must be a valid date (YYYY-MM-DD).`);
}

export function isBillingPeriod(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** True when a database unique key rejected the write. */
export function isUniqueViolation(error: unknown) {
  return (error as { code?: string } | null)?.code === 'P2002';
}
