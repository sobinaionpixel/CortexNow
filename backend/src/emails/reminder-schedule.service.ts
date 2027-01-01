import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { EmailLogsService } from './email-logs.service.js';
import { istToday } from '../common/dates.js';
import { backgroundJobsEnabled } from '../common/urls.js';

const CHECK_EVERY_MS = 60 * 60_000;
const FIRST_CHECK_AFTER_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** A reminder that keeps failing (for example, email not configured) is retried this many times, then left alone. */
const MAX_ATTEMPTS = 3;
const OPEN_STATUSES = ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] as const;

export type ReminderKind = 'BEFORE_DUE' | 'AFTER_DUE';

/** Days from today to the due date: 3 means due in 3 days, -2 means 2 days overdue. Calendar days, ignoring time of day. */
export function daysUntilDue(dueDate: Date, now: Date): number {
  const today = istToday(now).getTime();
  const due = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
  return Math.round((due - today) / DAY_MS);
}

/**
 * Which scheduled reminder an unpaid invoice is due for today, if any: only on
 * the exact day, `daysBefore` days before the due date and `daysAfter` days after it.
 * 0 turns that reminder off. Each one is sent once per invoice; the caller dedupes.
 */
export function reminderDue(daysToDue: number, daysBefore: number, daysAfter: number): ReminderKind | null {
  if (daysBefore > 0 && daysToDue === daysBefore) return 'BEFORE_DUE';
  if (daysAfter > 0 && daysToDue === -daysAfter) return 'AFTER_DUE';
  return null;
}

/** Sends the payment reminders set in Settings › Reminder schedule. */
@Injectable()
export class ReminderScheduleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReminderScheduleService.name);
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly emailLogs: EmailLogsService,
  ) {}

  onModuleInit() {
    if (!backgroundJobsEnabled()) return;
    const first = setTimeout(() => void this.run(), FIRST_CHECK_AFTER_MS);
    const every = setInterval(() => void this.run(), CHECK_EVERY_MS);
    first.unref();
    every.unref();
    this.timers = [first, every];
  }

  onModuleDestroy() {
    for (const t of this.timers) clearTimeout(t);
  }

  /** Checks every unpaid invoice and sends the reminders that are due. Returns what it sent. */
  async run(now = new Date()) {
    if (this.running) return [];
    this.running = true;
    const sent: { invoiceNumber: string | null; kind: ReminderKind; status: string }[] = [];
    try {
      const { reminderDaysBeforeDue, reminderDaysAfterDue } = await this.settings.get();
      const daysBefore = Math.max(0, Math.floor(Number(reminderDaysBeforeDue) || 0));
      const daysAfter = Math.max(0, Math.floor(Number(reminderDaysAfterDue) || 0));
      if (daysBefore === 0 && daysAfter === 0) return sent;

      const invoices = await this.prisma.invoice.findMany({
        where: { status: { in: [...OPEN_STATUSES] }, balanceDue: { gt: 0 }, dueDate: { not: null } },
        select: { id: true, invoiceNumber: true, dueDate: true },
      });
      for (const invoice of invoices) {
        const kind = reminderDue(daysUntilDue(invoice.dueDate!, now), daysBefore, daysAfter);
        if (!kind) continue;
        // Keyed on the due date too, so a changed due date gets its own reminders.
        const dedupeKey = `AUTO-${kind}-${invoice.id}-${invoice.dueDate!.toISOString().slice(0, 10)}`;
        const previous = await this.prisma.emailLog.findUnique({ where: { dedupeKey }, select: { status: true, attempts: true } });
        if (previous && (previous.status === 'SENT' || previous.attempts >= MAX_ATTEMPTS)) continue;
        try {
          const log = await this.emailLogs.sendReminder(invoice.id, dedupeKey);
          sent.push({ invoiceNumber: invoice.invoiceNumber, kind, status: log.status });
        } catch (err) {
          // No contact email, or the invoice was just paid: nothing to send.
          this.logger.warn(`Reminder for ${invoice.invoiceNumber ?? invoice.id} skipped: ${err instanceof Error ? err.message : err}`);
        }
      }
      if (sent.length) this.logger.log(`Scheduled reminders: ${sent.map((s) => `${s.invoiceNumber} ${s.kind} ${s.status}`).join(', ')}`);
      return sent;
    } catch (err) {
      this.logger.error(`Scheduled reminders failed: ${err instanceof Error ? err.message : err}`);
      return sent;
    } finally {
      this.running = false;
    }
  }
}
