/**
 * Calendar dates for Indian billing, independent of the server's time zone
 * (Hostinger servers usually run in UTC). Dates stored in @db.Date columns are
 * that calendar day at 00:00 UTC.
 */
const IST = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today's date in India as YYYY-MM-DD. */
export function istDateString(now: Date = new Date()): string {
  return IST.format(now);
}

/** Today's date in India, as a date-only value (00:00 UTC of that day). */
export function istToday(now: Date = new Date()): Date {
  return new Date(`${istDateString(now)}T00:00:00.000Z`);
}

/** The current month in India as YYYY-MM. */
export function istYearMonth(now: Date = new Date()): string {
  return istDateString(now).slice(0, 7);
}

/** The current year in India. */
export function istYear(now: Date = new Date()): number {
  return Number(istDateString(now).slice(0, 4));
}
