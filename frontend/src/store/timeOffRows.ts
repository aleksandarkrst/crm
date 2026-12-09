// Time off's rows and labels (CD-576): one list of requests and sick leave records, newest first, and the
// dates as the redesign writes them ("23 to 25 Dec 2026"). Pure, so Node's test runner reads it as is.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const parts = (iso: string) => ({ y: iso.slice(0, 4), m: MONTHS[Number(iso.slice(5, 7)) - 1]!, d: String(Number(iso.slice(8, 10))) });

/** "4 Jun 2026". */
export const dayLabel = (iso: string): string => {
  const p = parts(iso);
  return `${p.d} ${p.m} ${p.y}`;
};

/**
 * A span of days, saying the month and year once where they are the same: "4 Jun 2026", "23 to 25 Dec 2026",
 * "28 Nov to 2 Dec 2026", "29 Dec 2026 to 2 Jan 2027".
 */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return dayLabel(from);
  const a = parts(from);
  const b = parts(to);
  if (a.y !== b.y) return `${dayLabel(from)} to ${dayLabel(to)}`;
  if (a.m !== b.m) return `${a.d} ${a.m} to ${b.d} ${b.m} ${b.y}`;
  return `${a.d} to ${b.d} ${b.m} ${b.y}`;
}

/** A sick leave's dates: its span, or "From 12 Oct 2026, still open" while the last day isn't known. */
export const sickDatesLabel = (from: string, to: string | null): string => (to ? rangeLabel(from, to) : `From ${dayLabel(from)}, still open`);

/**
 * The pieces a dates label may break between on a narrow card (CD-587), each kept on one line: after the comma
 * ("From 4 May 2027," / "still open") and before " to " ("29 Dec 2026" / "to 2 Jan 2027"). A day never breaks.
 */
export const datePieces = (label: string): string[] => label.split(/(?<=,) | (?=to )/);

/** "Mon 12 Oct 2026, 09:40": when something was requested, on the workspace's clock. */
export function requestedLabel(instant: string, timeZone: string | undefined): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return '';
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  const iso = `${p.year}-${p.month}-${p.day}`;
  const weekday = WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  return `${weekday} ${dayLabel(iso)}, ${p.hour}:${p.minute}`;
}

/** What a row needs to be sorted: its first day, and a tie-break so the order never jumps. */
export interface Sortable {
  id: string;
  start: string;
}

/** Requests and sick leave records in one list, by start date, the newest first (CD-576, round 3). */
export function newestFirst<T extends Sortable>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.start.localeCompare(a.start) || a.id.localeCompare(b.id));
}

/** "1 working day", "3 working days". */
export const workingDays = (n: number): string => `${n} ${n === 1 ? 'working day' : 'working days'}`;

/** "1 day", "8 days". */
export const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * An API message with its ISO dates written as the pages write them: "Overlaps your request of
 * 2027-01-11 to 2027-01-12" reads "Overlaps your request of 11 to 12 Jan 2027"; a single date "4 Jun 2026".
 */
export function readableDates(text: string): string {
  return text
    .replace(/(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/g, (_, a: string, b: string) => rangeLabel(a, b))
    .replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (_, a: string) => dayLabel(a));
}

/** A span of days someone already has (CD-576, Aleksandar 8 Dec): a pending or approved request or sick leave. */
export interface TakenSpan {
  from: string;
  /** Null: a sick leave still open, taken from its first day on. */
  to: string | null;
  /** "Already requested: Vacation, pending", "Already approved: Vacation". */
  reason: string;
  sick: boolean;
}

/** Pending and approved count; withdrawn, rejected and cancelled ones don't block. */
export function takenSpan(kind: { name: string; sick: boolean }, status: 'pending' | 'approved' | string, from: string, to: string | null): TakenSpan | null {
  if (status !== 'pending' && status !== 'approved') return null;
  return { from, to, sick: kind.sick, reason: status === 'pending' ? `Already requested: ${kind.name}, pending` : `Already approved: ${kind.name}` };
}

/** Why `day` is taken, or null: by any span, or with `sickOnly` (picking sick leave, which may interrupt time off) by sick leave only. */
export function takenReason(spans: readonly TakenSpan[], day: string, sickOnly = false): string | null {
  for (const s of spans) if ((!sickOnly || s.sick) && day >= s.from && (s.to === null || day <= s.to)) return s.reason;
  return null;
}

/** The workspace's names for the three built-in types (CD-582 renames them; CD-576 round 2). */
export interface TimeOffNames {
  vacation: string;
  sickLeave: string;
  unpaidLeave: string;
}
/** Their names until a workspace renames them: the one place they are written (Time off pages and Settings → Time off). */
export const DEFAULT_NAMES: TimeOffNames = { vacation: 'Vacation', sickLeave: 'Sick leave', unpaidLeave: 'Unpaid leave' };
