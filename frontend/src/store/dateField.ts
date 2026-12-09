// The typed glass date field (CD-568): what a typed text means for the date it holds. Pure, unit-tested.
import { parseDate } from './meetingTime.ts';

/** "23.11.2026" of "2026-11-23": date fields read dd.mm.yyyy in the glass CRM (CD-530). */
export const dmy = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** What the field does with a typed text: keep the date, clear it, take a new day, or say it isn't a date. */
export type TypedDay = { kind: 'same' } | { kind: 'clear' } | { kind: 'day'; iso: string } | { kind: 'bad' };

/**
 * Reads a typed date against the field's date (`current`, ISO, or null when empty). dd.mm.yyyy first
 * ("15.03.2027", "15.3.2027", "15. 3. 2027."); the other forms `parseDate` knows are taken too (ISO, "15 Mar 2027", "15.3."
 * in the year of `today`). An empty field clears the date; an impossible date (31.02.2027) is `bad`.
 */
export function readTypedDay(text: string, current: string | null, today: string): TypedDay {
  const t = tidy(text);
  if (!t) return current ? { kind: 'clear' } : { kind: 'same' };
  if (current && t === dmy(current)) return { kind: 'same' };
  const iso = parseDate(t, today);
  if (!iso) return { kind: 'bad' };
  return iso === current ? { kind: 'same' } : { kind: 'day', iso };
}

/** "15. 3. 2027." (spaces after the dots, as dates are often written in Serbian) reads as "15.3.2027.". */
function tidy(text: string): string {
  const t = text.trim();
  return /^\d{1,2}\s*\.\s*\d{1,2}\s*\.(\s*\d{2,4})?\s*\.?$/.test(t) ? t.replace(/\s+/g, '') : t;
}

/**
 * A date typed out in full as dd.mm.yyyy with a two-digit day and month ("15.03.2027") and real: the field takes it
 * while typing. Editing a date passes through shorter texts that are real dates too (Backspace in "20.03.2027" gives
 * "2.03.2027", going from 03 to 12 gives "15.1.2027"), so those, and "5.3.2027", wait for Enter or leaving the field
 * (review of #280: a page that saves on change would save a date nobody chose).
 */
export const wholeDay = (text: string, today: string): string | null => (/^\d{2}\.\d{2}\.\d{4}$/.test(text.trim()) ? parseDate(text, today) : null);

/** What a typed range field (CD-576, Time off's dialogs) does with its text: keep the range, clear it, take a new one, or say it isn't one. */
export type TypedRange = { kind: 'same' } | { kind: 'clear' } | { kind: 'range'; from: string; to: string } | { kind: 'bad'; message: string };

/** "09.11.2026 – 13.11.2026", or "09.11.2026" for one day: how a range field reads (CD-576). */
export const dmyRange = (r: { from: string; to: string }): string => (r.from === r.to ? dmy(r.from) : `${dmy(r.from)} – ${dmy(r.to)}`);

/** The two ends of a typed range: split at an en or em dash, " - ", or a hyphen right after a dd.mm.yyyy. */
const ends = (text: string): string[] => text.split(/\s*[–—]\s*|\s+-\s+|(?<=\.\d{4}\.?)-(?=\d)/).map((x) => x.trim());

/**
 * Reads a typed range against the field's range (`current`, or null when empty): two dates, each as
 * `readTypedDay` reads one ("09.11.2026 – 13.11.2026", "9.11.2026 - 13.11.2026"), in either order; one
 * date is a single day. An empty field clears the range; anything else that isn't two dates is `bad`, with the
 * message the field shows: the date that isn't one, as the single-date field says it (CD-568), or the range.
 */
export function readTypedRange(text: string, current: { from: string; to: string } | null, today: string): TypedRange {
  const t = text.trim();
  if (!t) return current ? { kind: 'clear' } : { kind: 'same' };
  if (current && t === dmyRange(current)) return { kind: 'same' };
  const parts = ends(t);
  if (parts.length < 1 || parts.length > 2 || parts.some((p) => !p)) return { kind: 'bad', message: `${t} isn't a range of dates. Type dd.mm.yyyy – dd.mm.yyyy.` };
  const days = parts.map((p) => parseDate(tidy(p), today));
  const wrong = parts.find((_, i) => !days[i]);
  if (wrong) return { kind: 'bad', message: `${wrong} isn't a date. Type dd.mm.yyyy.` };
  const [a, b = a] = days as string[];
  const range = a! <= b! ? { from: a!, to: b! } : { from: b!, to: a! };
  return current && range.from === current.from && range.to === current.to ? { kind: 'same' } : { kind: 'range', ...range };
}

/** A range typed out in full, both ends as dd.mm.yyyy ("09.11.2026 – 13.11.2026"): the field takes it while typing, as `wholeDay` does one day. */
export function wholeRange(text: string, today: string): { from: string; to: string } | null {
  const parts = ends(text.trim());
  if (parts.length !== 2) return null;
  const [a, b] = parts.map((p) => wholeDay(p, today));
  if (!a || !b) return null;
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

/** Outside the days a date field allows (`min` and `max`, yyyy-mm-dd, both optional and inclusive): greyed and not clickable in its calendar (CD-577). */
export const outOfBounds = (day: string, min?: string, max?: string): boolean => (!!min && day < min) || (!!max && day > max);

/**
 * The first day from `from` to `to` (inclusive, yyyy-mm-dd) that `blocked` names, or null when none is
 * (CD-576: a range across a day already requested is refused).
 */
export function firstBlocked(from: string, to: string, blocked: (day: string) => string | null | undefined): string | null {
  const [a, b] = from <= to ? [from, to] : [to, from];
  for (let t = Date.parse(`${a}T00:00:00Z`), end = Date.parse(`${b}T00:00:00Z`); t <= end; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (blocked(day)) return day;
  }
  return null;
}
