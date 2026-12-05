import { useRef, useState } from 'react';
import { useEscape } from '../screens/settings/parts';
import { Popover } from './Popover';
import { addDays } from '../store/time';

export interface DateRange {
  from: string;
  to: string;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Wed 1 Jan" (the year is the page's). */
const dayText = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${SHORT[d.getUTCMonth()]}`;
};

/** "Wed 1 Jan" or "Fri 1 Jan – Sat 2 Jan". */
export const rangeText = (r: DateRange) => (r.from === r.to ? dayText(r.from) : `${dayText(r.from)} – ${dayText(r.to)}`);

/** "23.11.2026", or "23.11.2026 – 25.11.2026": date fields read dd.mm.yyyy in the glass CRM (CD-530). */
const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const glassText = (r: DateRange) => (r.from === r.to ? dmy(r.from) : `${dmy(r.from)} – ${dmy(r.to)}`);

/** The weeks of a month ("2026-01"), Monday first, padded with the neighbouring months' days. */
function weeksOf(month: string): string[][] {
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days: string[] = [];
  for (let i = -lead; days.length < 42; i++) days.push(addDays(first, i));
  const weeks: string[][] = [];
  for (let i = 0; i < 6; i++) weeks.push(days.slice(i * 7, i * 7 + 7));
  // Drop a trailing week that is entirely next month.
  return weeks.filter((w, i) => i < 4 || w.some((d) => d.startsWith(month)));
}

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * One field for a span of days (CD-318, Holidays): a button that reads the chosen dates and opens
 * a month calendar. The first click picks the first day, the second the last (a single day is
 * both); Escape, a click outside or scrolling closes it (the shared Popover, CD-355). `month` is the month it opens on without a value.
 * `single` (CD-350, sick leave with no end date yet): one click picks one day.
 * `glass` (CD-532, the CRM's glass dialogs): the field is a glass field reading dd.mm.yyyy, and the calendar is glass too.
 * `onClear` (CD-536, the opportunity's Closing date): a set value can be cleared from the calendar; `clearLabel`
 * names that action ("No date" for a meeting's next step, CD-541).
 */
export function DateRangePicker({
  value,
  onChange,
  onClear,
  clearLabel = 'Clear',
  month,
  placeholder = 'Pick dates',
  testId,
  label,
  single,
  glass,
}: {
  value: DateRange | null;
  onChange: (r: DateRange) => void;
  onClear?: () => void;
  clearLabel?: string;
  month: string;
  placeholder?: string;
  testId?: string;
  label: string;
  single?: boolean;
  glass?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // On top of the Escape stack, so Escape closes the calendar, not the dialog it is in (CD-556).
  useEscape(open, () => setOpen(false));
  const [shown, setShown] = useState(value?.from.slice(0, 7) ?? month);
  const [start, setStart] = useState<string | null>(null);
  const field = useRef<HTMLButtonElement>(null);
  // In a glass dialog the open calendar is the top of the glass Escape stack: Escape closes it, not the dialog.
  useEscape(open && !!glass, () => setOpen(false));
  const toggle = () => {
    if (!open) {
      setShown(value?.from.slice(0, 7) ?? month);
      setStart(null);
    }
    setOpen(!open);
  };
  const pick = (day: string) => {
    if (single) {
      onChange({ from: day, to: day });
      setOpen(false);
      return;
    }
    if (!start) return setStart(day);
    onChange(day < start ? { from: day, to: start } : { from: start, to: day });
    setStart(null);
    setOpen(false);
  };
  const [y, m] = shown.split('-').map(Number) as [number, number];
  const inRange = (d: string) => (start ? d === start : !!value && d >= value.from && d <= value.to);
  return (
    <div className="drp" data-testid={testId}>
      <button ref={field} type="button" className={(glass ? 'gs-ddb drp-field' : 'form-input drp-field') + (value ? '' : ' drp-empty')} aria-label={label} aria-expanded={open} onClick={toggle} data-testid={testId ? `${testId}-open` : undefined}>
        {value ? (glass ? glassText(value) : rangeText(value)) : placeholder}
      </button>
      {/* The shared popover (CD-355): at the top of the page, placed under the field or above it. */}
      {open && (
        <Popover anchor={field} onClose={() => setOpen(false)} className={'drp-pop' + (glass ? ' gs-tokens drp-glass' : '')} label={label} testId={testId ? `${testId}-calendar` : undefined}>
          <div className="drp-head">
            <button type="button" className="btn-plain drp-nav" aria-label="Previous month" onClick={() => setShown(shiftMonth(shown, -1))}>
              ←
            </button>
            <span className="drp-month">
              {MONTHS[m - 1]} {y}
            </span>
            <button type="button" className="btn-plain drp-nav" aria-label="Next month" onClick={() => setShown(shiftMonth(shown, 1))}>
              →
            </button>
          </div>
          <div className="drp-grid">
            {WEEKDAYS.map((w) => (
              <span key={w} className="drp-weekday">
                {w}
              </span>
            ))}
            {weeksOf(shown).flat().map((d) => (
              <button
                key={d}
                type="button"
                className={'drp-day' + (d.startsWith(shown) ? '' : ' other') + (inRange(d) ? ' on' : '') + (value && (d === value.from || d === value.to) ? ' edge' : '')}
                data-date={d}
                aria-pressed={inRange(d)}
                onClick={() => pick(d)}
              >
                {Number(d.slice(8))}
              </button>
            ))}
          </div>
          <span className="drp-hint">
            {single ? 'Pick the day.' : start ? `From ${dayText(start)}: pick the last day, or the same day again.` : 'Pick the first day, then the last.'}
            {onClear && value && (
              <button
                type="button"
                className="btn-plain drp-clear"
                data-testid={testId ? `${testId}-clear` : undefined}
                onClick={() => {
                  onClear();
                  setOpen(false);
                }}
              >
                {clearLabel}
              </button>
            )}
          </span>
        </Popover>
      )}
    </div>
  );
}
