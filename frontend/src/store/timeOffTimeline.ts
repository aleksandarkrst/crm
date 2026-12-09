// The Timeline's month, kinds and phone lines (CD-578, boards TO-Timeline and TO-Timeline-Phone). Pure, so
// Node's test runner reads it as is.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** The API's cell types (`GET /timeoff/calendar`). */
export type CalendarCellType = 'vacation' | 'paid_leave' | 'unpaid_leave' | 'other_absence' | 'sick_leave';

/** The four kinds the Timeline colours (answered 6 Dec): Other absence counts as Unpaid time off. */
export type TimelineKind = 'vacation' | 'paid' | 'unpaid' | 'sick';
export const TIMELINE_KINDS: readonly TimelineKind[] = ['vacation', 'paid', 'unpaid', 'sick'];

export const kindOf = (type: CalendarCellType): TimelineKind => (type === 'vacation' ? 'vacation' : type === 'paid_leave' ? 'paid' : type === 'sick_leave' ? 'sick' : 'unpaid');

/** The workspace's names for the two kinds that hold one type each (CD-582 renames them; round 2, 7 Dec). */
export interface TimelineNames {
  vacation: string;
  sickLeave: string;
}

/** A kind's name: Vacation and Sick leave as the workspace names them, the other two by the kind's name. */
export function kindName(kind: TimelineKind, names: TimelineNames): string {
  if (kind === 'vacation') return names.vacation;
  if (kind === 'sick') return names.sickLeave;
  return kind === 'paid' ? 'Paid time off' : 'Unpaid time off';
}

/** A cell's hover text: "Vacation", "Sick leave (pending)". */
export const cellTitle = (kind: TimelineKind, pending: boolean, names: TimelineNames): string => `${kindName(kind, names)}${pending ? ' (pending)' : ''}`;

/** "October 2026" for "2026-10". */
export const monthTitle = (month: string): string => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** The month before or after: shiftMonth('2026-01', -1) is '2025-12'. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** Every date of the month, yyyy-mm-dd. */
export function monthDates(month: string): string[] {
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** Monday 0 to Sunday 6. */
export const weekdayOf = (date: string): number => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
export const weekdayShort = (date: string): string => DAY_SHORT[weekdayOf(date)]!;
export const isWeekend = (date: string): boolean => weekdayOf(date) >= 5;

interface Cell {
  date: string;
  type: CalendarCellType;
  status: 'approved' | 'pending';
  requestId: string;
}

/**
 * One person's absences in the month, in words for the phone (board TO-Timeline-Phone): one entry per request
 * or sick leave record, by its first day: "Vacation 26 to 28 Oct", "Vacation 29 to 30 Oct (pending)" (as the hover text, answered 8 Dec), and
 * "Unpaid time off all month" when it covers every working day of the month (weekdays that aren't holidays).
 */
export function absenceLines(cells: readonly Cell[], month: string, holidays: ReadonlySet<string>, names: TimelineNames): string[] {
  const runs = new Map<string, { kind: TimelineKind; pending: boolean; dates: string[] }>();
  for (const c of cells) {
    const key = `${c.type === 'sick_leave' ? 'sick' : 'request'}:${c.requestId}`;
    const run = runs.get(key) ?? { kind: kindOf(c.type), pending: c.status === 'pending', dates: [] };
    run.dates.push(c.date);
    runs.set(key, run);
  }
  const working = monthDates(month).filter((d) => !isWeekend(d) && !holidays.has(d));
  const short = MONTHS_SHORT[Number(month.slice(5, 7)) - 1]!;
  const day = (d: string) => String(Number(d.slice(8, 10)));
  return [...runs.values()]
    .map((r) => ({ ...r, dates: [...r.dates].sort() }))
    .sort((a, b) => (a.dates[0]! < b.dates[0]! ? -1 : a.dates[0]! > b.dates[0]! ? 1 : 0))
    .map((r) => {
      const first = r.dates[0]!;
      const last = r.dates[r.dates.length - 1]!;
      const all = working.length > 0 && working.every((d) => r.dates.includes(d));
      const when = all ? 'all month' : first === last ? `${day(first)} ${short}` : `${day(first)} to ${day(last)} ${short}`;
      return `${kindName(r.kind, names)} ${when}${r.pending ? ' (pending)' : ''}`;
    });
}

/** An absence's key: a request and a sick leave record can share an id, so the kind is part of it. */
export const absenceKey = (c: Pick<Cell, 'type' | 'requestId'>) => `${c.type === 'sick_leave' ? 'sick' : 'request'}:${c.requestId}`;

/** "14 Dec", "14 to 16 Dec", "29 Dec to 2 Jan", and "from 12 Oct" for a sick leave whose last day isn't known yet. */
export function spanLabel(first: string, last: string | null): string {
  const d = (x: string) => String(Number(x.slice(8, 10)));
  const m = (x: string) => MONTHS_SHORT[Number(x.slice(5, 7)) - 1]!;
  if (last === null) return `from ${d(first)} ${m(first)}`;
  if (first === last) return `${d(first)} ${m(first)}`;
  if (first.slice(0, 7) === last.slice(0, 7)) return `${d(first)} to ${d(last)} ${m(last)}`;
  return `${d(first)} ${m(first)} to ${d(last)} ${m(last)}`;
}

/** One bar of the Timeline (Aleksandar, 8 Dec): an absence drawn as one piece over the days it spans in the month. */
export interface TimelineBar {
  key: string;
  kind: TimelineKind;
  pending: boolean;
  /** The month's day index (0-based) the bar starts on, and how many days it spans. */
  start: number;
  span: number;
  /** The absence goes on before or after the month: that end is square, at the month's edge. */
  openStart: boolean;
  openEnd: boolean;
  /** The whole absence, across months: "Vacation, 14 to 16 Dec (pending)". */
  label: string;
}

/** An absence's real first and last day (the request's, or the sick leave's; `last` null while a sick leave is open). */
export interface AbsenceSpan {
  first: string;
  last: string | null;
}

/**
 * One person's absences as bars (Aleksandar, 8 Dec): one bar per request or sick leave record, from its first to its
 * last day, straight through the weekends and holidays inside it. `around` holds the same person's cells of the month
 * before and after: an absence found there runs to the month's edge with a square end. `spans` (by `absenceKey`)
 * holds the real first and last day of the absences that cross an edge, which can lie beyond those three months (a
 * long unpaid leave, an open sick leave): the label then gives them; without one, the days seen in the three months.
 * Where another absence's day falls inside a bar (a sick leave interrupting a vacation), the bar breaks around it, so
 * two absences never overlap. Bars come in order of their first day.
 */
export function absenceBars(cells: readonly Cell[], month: string, around: readonly Cell[], names: TimelineNames, spans?: ReadonlyMap<string, AbsenceSpan>): TimelineBar[] {
  const dates = monthDates(month);
  const from = dates[0]!;
  const to = dates[dates.length - 1]!;
  const index = new Map(dates.map((d, i) => [d, i]));
  const owner = new Map<string, string>();
  const runs = new Map<string, { kind: TimelineKind; pending: boolean; dates: string[]; all: string[] }>();
  for (const c of cells) {
    const key = absenceKey(c);
    owner.set(c.date, key);
    const run = runs.get(key) ?? { kind: kindOf(c.type), pending: c.status === 'pending', dates: [], all: [] };
    run.dates.push(c.date);
    run.all.push(c.date);
    runs.set(key, run);
  }
  for (const c of around) runs.get(absenceKey(c))?.all.push(c.date);
  const bars: TimelineBar[] = [];
  for (const [key, run] of runs) {
    const mine = [...run.dates].sort();
    const all = [...run.all].sort();
    const real = spans?.get(key);
    const openStart = all[0]! < from || (!!real && real.first < from);
    // An open sick leave is drawn up to today (the API's days), so only a known last day past the month opens the end.
    const openEnd = all[all.length - 1]! > to || (!!real && real.last !== null && real.last > to);
    const first = openStart ? 0 : index.get(mine[0]!)!;
    const last = openEnd ? dates.length - 1 : index.get(mine[mine.length - 1]!)!;
    const label = `${kindName(run.kind, names)}, ${real ? spanLabel(real.first, real.last) : spanLabel(all[0]!, all[all.length - 1]!)}${run.pending ? ' (pending)' : ''}`;
    let start: number | null = null;
    for (let i = first; i <= last + 1; i++) {
      const taken = i <= last && owner.has(dates[i]!) && owner.get(dates[i]!) !== key;
      if (i <= last && !taken) {
        if (start === null) start = i;
        continue;
      }
      if (start !== null) bars.push({ key, kind: run.kind, pending: run.pending, start, span: i - start, openStart: openStart && start === 0, openEnd: openEnd && i - 1 === dates.length - 1, label });
      start = null;
    }
  }
  return bars.sort((a, b) => a.start - b.start);
}

/** The line under a person's name on the phone: the unit, then the absences, with commas. */
export const personLine = (unitName: string | null, lines: readonly string[]): string => [unitName, ...lines].filter(Boolean).join(', ');
