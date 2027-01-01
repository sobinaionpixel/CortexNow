import { describe, expect, it, vi } from 'vitest';
import { daysUntilDue, reminderDue, ReminderScheduleService } from './reminder-schedule.service.js';

describe('daysUntilDue', () => {
  const now = new Date(2026, 11, 23, 18, 30); // 23 Dec 2026, evening local time
  it('counts calendar days to a @db.Date due date', () => {
    expect(daysUntilDue(new Date('2026-12-26T00:00:00Z'), now)).toBe(3);
    expect(daysUntilDue(new Date('2026-12-23T00:00:00Z'), now)).toBe(0);
    expect(daysUntilDue(new Date('2026-12-20T00:00:00Z'), now)).toBe(-3);
  });
});

describe('reminderDue', () => {
  it('sends the before-due reminder only on the day exactly N days ahead', () => {
    expect(reminderDue(4, 3, 3)).toBeNull();
    expect(reminderDue(3, 3, 3)).toBe('BEFORE_DUE');
    expect(reminderDue(2, 3, 3)).toBeNull();
    expect(reminderDue(0, 3, 3)).toBeNull(); // due today
  });
  it('sends the after-due reminder only on the day exactly N days past due', () => {
    expect(reminderDue(-2, 3, 3)).toBeNull();
    expect(reminderDue(-3, 3, 3)).toBe('AFTER_DUE');
    expect(reminderDue(-4, 3, 3)).toBeNull();
    expect(reminderDue(-30, 3, 3)).toBeNull();
  });
  it('treats 0 as off', () => {
    expect(reminderDue(3, 0, 3)).toBeNull();
    expect(reminderDue(-3, 3, 0)).toBeNull();
  });
});

describe('ReminderScheduleService.run', () => {
  const now = new Date(2026, 11, 23, 10);
  const invoices = [
    { id: 'a', invoiceNumber: 'A', dueDate: new Date('2026-12-26T00:00:00Z') }, // in exactly 3 days -> before
    { id: 'b', invoiceNumber: 'B', dueDate: new Date('2026-12-20T00:00:00Z') }, // exactly 3 days late -> after
    { id: 'c', invoiceNumber: 'C', dueDate: new Date('2026-12-25T00:00:00Z') }, // in 2 days -> nothing
    { id: 'e', invoiceNumber: 'E', dueDate: new Date('2026-12-18T00:00:00Z') }, // 5 days late -> nothing
    { id: 'd', invoiceNumber: 'D', dueDate: new Date('2026-12-26T00:00:00Z') }, // exactly 3 days ahead, already reminded
  ];
  const make = (logs: Record<string, { status: string; attempts: number }>) => {
    const prisma = {
      invoice: { findMany: vi.fn().mockResolvedValue(invoices) },
      emailLog: { findUnique: vi.fn(({ where }) => Promise.resolve(logs[where.dedupeKey] ?? null)) },
    };
    const settings = { get: vi.fn().mockResolvedValue({ reminderDaysBeforeDue: 3, reminderDaysAfterDue: 3 }) };
    const emailLogs = { sendReminder: vi.fn().mockResolvedValue({ status: 'SENT' }) };
    return { service: new ReminderScheduleService(prisma as never, settings as never, emailLogs as never), emailLogs };
  };

  it('sends each due reminder once, keyed per invoice, kind and due date', async () => {
    const { service, emailLogs } = make({ 'AUTO-BEFORE_DUE-d-2026-12-26': { status: 'SENT', attempts: 1 } });
    const sent = await service.run(now);
    expect(sent.map((s) => `${s.invoiceNumber}:${s.kind}`)).toEqual(['A:BEFORE_DUE', 'B:AFTER_DUE']);
    expect(emailLogs.sendReminder).toHaveBeenCalledWith('a', 'AUTO-BEFORE_DUE-a-2026-12-26');
    expect(emailLogs.sendReminder).toHaveBeenCalledWith('b', 'AUTO-AFTER_DUE-b-2026-12-20');
  });

  it('retries a failed reminder, but gives up after 3 attempts', async () => {
    const { service, emailLogs } = make({
      'AUTO-BEFORE_DUE-a-2026-12-26': { status: 'FAILED', attempts: 1 },
      'AUTO-AFTER_DUE-b-2026-12-20': { status: 'FAILED', attempts: 3 },
      'AUTO-BEFORE_DUE-d-2026-12-26': { status: 'SENT', attempts: 1 },
    });
    await service.run(now);
    expect(emailLogs.sendReminder.mock.calls.map((c) => c[0])).toEqual(['a']);
  });
});
