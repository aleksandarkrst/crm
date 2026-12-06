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
