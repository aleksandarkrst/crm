import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useEscape } from '../screens/settings/parts';
import { Icon } from './icons';
import { Popover } from './Popover';
import { dmy, dmyRange, firstBlocked, outOfBounds, readTypedDay, readTypedRange, wholeDay, wholeRange } from '../store/dateField';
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
 * `glass single` (CD-568, every glass date field): the date is typed as dd.mm.yyyy too; the calendar button
 * beside it (and a click in the field) opens the calendar. A typed date counts once it is whole or on Enter
 * or leaving the field; an impossible one (31.02.2027) keeps the date before and says so under the field;
 * an emptied field clears the date when it can be cleared (`onClear`), else the date comes back.
 * `onClear` (CD-536, the opportunity's Closing date): a set value can be cleared from the calendar; `clearLabel`
 * names that action ("No date" for a meeting's next step, CD-541).
 * `glass typeable` (CD-576, Time off's dialogs): a range is typed too, as "09.11.2026 – 13.11.2026" (one date is a
 * single day), with the same rules as a typed single date; the calendar still takes two clicks. Without it a glass
 * range stays a button (the Calendar's period, CD-532). A typed range needs `onClear`: emptying the field clears it
 * (otherwise the range before would come back), and the form says what's missing. Something that isn't a date stays in
 * the field with a line under it naming it ("32.13.2027 isn't a date. Type dd.mm.yyyy."), as the single date says it.
 * `min` and `max` (CD-577, yyyy-mm-dd, inclusive): the calendar's days outside them are greyed and can't be clicked;
 * typing is left as it is, and the form still checks what it gets.
 * `disabledDates` (CD-576, Aleksandar 8 Dec): days that can't be picked, each with its reason ("Already approved:
 * Vacation"), greyed in the calendar with the reason on hover. A day or a range that takes one in, clicked or typed, is
 * refused with `disabledMessage` under the field, and the value before stays.
 * `display` (CD-591, Today's status, glass single only): how the date reads while the field isn't focused
 * ("Thursday 10 Dec 2026"); focused, it reads dd.mm.yyyy and is typed as any glass date.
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
  typeable,
  onBad,
  min,
  max,
  disabledDates,
  disabledMessage = "Some of these days can't be picked",
  display,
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
  typeable?: boolean;
  /** Told whether the field holds something that isn't a date (its line shows), so a form can hold its button (CD-576). */
  onBad?: (bad: boolean) => void;
  /** The first and last day the calendar offers (CD-577); days outside are greyed and not clickable. */
  min?: string;
  max?: string;
  /** Why a day can't be picked, or null when it can (CD-576). */
  disabledDates?: (day: string) => string | null;
  /** The line under the field when a picked or typed day or range takes in such a day. */
  disabledMessage?: string;
  /** How a set date reads while the field isn't focused (glass single); focused, it reads dd.mm.yyyy. */
  display?: (r: DateRange) => string;
} & ({ typeable?: false } | { typeable: true; onClear: () => void })) {
  const [open, setOpen] = useState(false);
  // On top of the Escape stack, so Escape closes the calendar, not the dialog it is in (CD-556).
  useEscape(open, () => {
    setOpen(false);
    setText(null);
  });
  const [shown, setShown] = useState(value?.from.slice(0, 7) ?? month);
  const [start, setStart] = useState<string | null>(null);
  const field = useRef<HTMLButtonElement>(null);
  // The typed field (glass single, or a glass range with `typeable`): its box anchors the calendar; `text` is what is being typed (null shows the date).
  const typed = !!glass && (!!single || !!typeable);
  const typedRange = typed && !single;
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState<string | null>(null);
  /** The line under the field when what was typed isn't a date (or a range). */
  const [bad, setBad] = useState<string | null>(null);
  // A press on the field focuses it by hand: its date is then selected, as with Tab, but not when a dialog
  // focuses its first field as it opens (CD-577 review: Edit sick leave opened with the date selected).
  const pressed = useRef(false);
  // With `display`, the field changes its text as it takes the focus: the date is selected once it reads dd.mm.yyyy.
  // `focused` is kept for every typed field: a value changed from outside clears a refused text only when it isn't focused.
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const selectOnFocus = useRef(false);
  useLayoutEffect(() => {
    if (focused && selectOnFocus.current) input.current?.select();
    selectOnFocus.current = false;
  }, [focused]);
  const tellBad = useRef(onBad);
  tellBad.current = onBad;
  /**
   * Shows or clears the line under the field and tells the form in the same update, so its button holds the moment
   * the line shows (CD-587). Told from an effect, the form heard it a task later: a click straight from the field could
   * still find the button on, and the v1.0.6 promote's e2e read the button before it held.
   */
  const showBad = useCallback((line: string | null) => {
    setBad(line);
    tellBad.current?.(!!line);
  }, []);
  // Also told, before the screen is painted, when a field mounts (a form that swaps its field, as Edit sick leave does
  // for "The last day isn't known yet") and after a render that clears the line by itself (another record's date,
  // below). A layout effect, not useEffect: the form's update then lands in the same task, not a task later.
  useLayoutEffect(() => tellBad.current?.(!!bad), [bad]);
  // A field that goes away holds nothing back.
  useLayoutEffect(() => () => tellBad.current?.(false), []);
  const errorId = useId();
  // Another record's date (the Task, Project and Work order pages keep the field mounted between records): no old error.
  const valueKey = value ? `${value.from}/${value.to}` : null;
  const [seen, setSeen] = useState(valueKey);
  if (seen !== valueKey) {
    setSeen(valueKey);
    setBad(null);
    // Changed from outside (Today's status' arrows and Today, CD-591 review): a refused day left in the field goes too,
    // or the field would read one day while the page shows another. Typing changes the value with the focus in the
    // field, and keeps its text.
    if (!focused) setText(null);
  }
  const toggle = () => {
    if (!open) {
      setShown(value?.from.slice(0, 7) ?? month);
      setStart(null);
    }
    setOpen(!open);
  };
  const today = () => `${new Date().getFullYear()}-01-01`;
  /** A picked or typed span takes in a day that can't be picked. */
  const crosses = (from: string, to: string) => !!disabledDates && firstBlocked(from, to, disabledDates) !== null;
  // The days that can't be picked may arrive after a range was typed (New request reads them as it opens): the
  // range is checked again then, and says why, as Enter would have (CD-587; typed early it went through unnoticed).
  const lateBlock = !!value && !bad && !!disabledMessage && crosses(value.from, value.to);
  useEffect(() => {
    if (lateBlock) showBad(disabledMessage ?? null);
  }, [lateBlock, disabledMessage, showBad]);
  const finePointer = () => typeof window.matchMedia !== 'function' || window.matchMedia('(pointer: fine)').matches;
  /** Takes what was typed: a new day, a cleared date, or the date before with an error under the field. */
  const commit = (raw: string | null) => {
    setText(null);
    if (raw === null) return;
    if (typedRange) {
      const range = readTypedRange(raw, value, today());
      showBad(range.kind === 'bad' ? range.message : null);
      // What isn't a date stays in the field, so it can be corrected (review of CD-582).
      if (range.kind === 'bad') setText(raw);
      if (range.kind === 'range' && crosses(range.from, range.to)) {
        showBad(disabledMessage);
        setText(raw);
        return;
      }
      if (range.kind === 'range') onChange({ from: range.from, to: range.to });
      else if (range.kind === 'clear' && onClear) onClear();
      return;
    }
    const read = readTypedDay(raw, value?.from ?? null, today());
    showBad(read.kind === 'bad' ? `${raw.trim()} isn't a date. Type dd.mm.yyyy.` : null);
    if (read.kind === 'day' && crosses(read.iso, read.iso)) {
      showBad(disabledMessage);
      setText(raw);
      return;
    }
    if (read.kind === 'day') onChange({ from: read.iso, to: read.iso });
    else if (read.kind === 'clear' && onClear) onClear();
  };
  const pick = (day: string) => {
    if (disabledDates?.(day)) return;
    if (single) {
      setText(null);
      showBad(null);
      onChange({ from: day, to: day });
      setOpen(false);
      return;
    }
    if (!start) return setStart(day);
    if (crosses(start, day)) {
      // A range across a day already taken: refused, and the calendar starts over.
      setStart(null);
      setText(null);
      showBad(disabledMessage);
      setOpen(false);
      return;
    }
    setText(null);
    showBad(null);
    onChange(day < start ? { from: day, to: start } : { from: start, to: day });
    setStart(null);
    setOpen(false);
  };
  // A press on the calendar doesn't take the focus from the typed field, so its blur doesn't take a half-typed date first.
  const keepFocus = typed ? (e: React.MouseEvent) => e.preventDefault() : undefined;
  const [y, m] = shown.split('-').map(Number) as [number, number];
  const inRange = (d: string) => (start ? d === start : !!value && d >= value.from && d <= value.to);
  return (
    <div className="drp" data-testid={testId}>
      {typed ? (
        <div ref={box} className={'drp-box' + (open ? ' open' : '')}>
          <input
            ref={input}
            className="gs-input drp-input"
            data-testid={testId ? `${testId}-input` : undefined}
            aria-label={label}
            aria-invalid={!!bad}
            aria-describedby={bad ? errorId : undefined}
            autoComplete="off"
            maxLength={typedRange ? 32 : 24}
            placeholder={placeholder}
            value={text ?? (value ? (typedRange ? dmyRange(value) : display && !focused ? display(value) : dmy(value.from)) : '')}
            // The date is selected on entering the field, so typing replaces it (as the typed time does).
            onPointerDown={(e) => {
              pressed.current = document.activeElement !== e.currentTarget;
            }}
            onFocus={(e) => {
              const select = pressed.current || e.target.matches(':focus-visible');
              pressed.current = false;
              setFocused(true);
              if (display && !typedRange) selectOnFocus.current = select;
              else if (select) e.target.select();
            }}
            onMouseUp={(e) => e.preventDefault()}
            // A click opens the calendar with a mouse; on a phone the tap brings up the keyboard, whose scroll would close it
            // at once (the Popover closes on scrolling): there the calendar button opens it.
            onClick={() => !open && finePointer() && toggle()}
            onChange={(e) => {
              const raw = e.target.value;
              setText(raw);
              showBad(null);
              // "15.03.2027" typed out in full counts at once (a button that waits on the date is enabled), and the calendar follows it.
              if (typedRange) {
                const range = wholeRange(raw, today());
                // One that takes in a day already taken waits for Enter or leaving the field, which say why.
                if (range && !crosses(range.from, range.to)) {
                  setShown(range.from.slice(0, 7));
                  if (range.from !== value?.from || range.to !== value?.to) onChange(range);
                }
                return;
              }
              const iso = wholeDay(raw, today());
              if (iso && !crosses(iso, iso)) {
                setShown(iso.slice(0, 7));
                if (iso !== value?.from) onChange({ from: iso, to: iso });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit(text);
                setOpen(false);
              } else if (e.key === 'ArrowDown' && !open) {
                e.preventDefault();
                toggle();
              } else if (e.key === 'Escape' && (text !== null || open)) {
                // Escape drops what was typed and closes the calendar; leaving the field afterwards saves nothing
                // (review of #280). Marked handled, so the dialog under it stays open.
                e.preventDefault();
                setText(null);
                showBad(null);
                setOpen(false);
              } else if (e.key === 'Tab') setOpen(false);
            }}
            onBlur={() => {
              commit(text);
              setFocused(false);
            }}
          />
          <button type="button" className="drp-cal" tabIndex={-1} aria-label={`Pick the ${label.toLowerCase()} from the calendar`} aria-expanded={open} onClick={toggle} data-testid={testId ? `${testId}-open` : undefined}>
            <Icon name="calendar" size={15} />
          </button>
        </div>
      ) : (
        <button ref={field} type="button" className={(glass ? 'gs-ddb drp-field' : 'form-input drp-field') + (value ? '' : ' drp-empty')} aria-label={label} aria-expanded={open} onClick={toggle} data-testid={testId ? `${testId}-open` : undefined}>
          {value ? (glass ? glassText(value) : rangeText(value)) : placeholder}
        </button>
      )}
      {bad && (
        <span id={errorId} className="gs-error drp-error" role="alert" data-testid={testId ? `${testId}-error` : undefined}>
          {bad}
        </span>
      )}
      {/* The shared popover (CD-355): at the top of the page, placed under the field or above it. */}
      {open && (
        <Popover anchor={typed ? box : field} onClose={() => setOpen(false)} className={'drp-pop' + (glass ? ' gs-tokens drp-glass' : '')} label={label} testId={testId ? `${testId}-calendar` : undefined}>
          <div className="drp-head" onMouseDown={keepFocus}>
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
          <div className="drp-grid" onMouseDown={keepFocus}>
            {WEEKDAYS.map((w) => (
              <span key={w} className="drp-weekday">
                {w}
              </span>
            ))}
            {weeksOf(shown).flat().map((d) => {
              // Outside min and max (CD-577): greyed and not clickable; inline, so no stylesheet changes and no hover tint.
              const out = outOfBounds(d, min, max);
              // A day already taken (CD-576): greyed the same way, the reason on hover; aria-disabled keeps the tooltip.
              const taken = disabledDates?.(d) ?? null;
              return (
                <button
                  key={d}
                  type="button"
                  className={'drp-day' + (d.startsWith(shown) ? '' : ' other') + (inRange(d) ? ' on' : '') + (value && (d === value.from || d === value.to) ? ' edge' : '')}
                  data-date={d}
                  aria-pressed={inRange(d)}
                  disabled={out}
                  aria-disabled={taken ? true : undefined}
                  title={taken ?? undefined}
                  data-blocked={taken ? '' : undefined}
                  style={out || taken ? { opacity: 0.3, background: 'transparent', cursor: 'default' } : undefined}
                  onClick={() => pick(d)}
                >
                  {Number(d.slice(8))}
                </button>
              );
            })}
          </div>
          <span className="drp-hint" onMouseDown={keepFocus}>
            {single ? 'Pick the day.' : start ? `From ${dayText(start)}: pick the last day, or the same day again.` : 'Pick the first day, then the last.'}
            {onClear && value && (
              <button
                type="button"
                className="btn-plain drp-clear"
                data-testid={testId ? `${testId}-clear` : undefined}
                onClick={() => {
                  setText(null);
                  showBad(null);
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
