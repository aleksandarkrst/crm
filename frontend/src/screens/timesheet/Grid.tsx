import { createContext, type ReactNode, type RefObject, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { paths } from '../../lib/paths';
import { type ApiCell, type ApiLoggable, type ApiTimesheetDay, type ApiTimesheetRow, type ApiTimesheetWeek, dayLabel, dayName, parseHours, shortHours, type TimeFormat } from '../../lib/timesheetApi';
import { useStore } from '../../store/store';
import { DayTag, dayTag, Tag } from './tags';
import { TaskPicker } from './TaskPicker';

/*
 * The week grid of the Timesheet module (CD-571, board TS-Week): the employee's own week here, and
 * read-only for the Approval week (CD-573), which reuses `Grid` with `readOnly`, `marks` (blue and
 * red rings) and `dayExtra` (its per-day controls), plus `NoteMarker`, `NotePopover` (read-only),
 * `RejectionStrip` and `DayChips`. Styles: `.tsg-*` in styles/timesheet.css.
 */

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
/** "12 Oct". */
export const shortDate = (date: string) => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
/** "Wednesday 14 Oct". */
export const longDay = (date: string) => `${dayName(date)} ${shortDate(date)}`;
const EMPTY: ApiCell = { minutes: 0, note: null, entries: 0 };
export const isWeekend = (date: string) => weekday(date) >= 5;

/** true: saved; false: refused (the reason is flashed); null: cancelled at a confirmation. Either way a cell goes back to its saved hours. */
export type SaveCell = (row: ApiTimesheetRow, date: string, minutes: number, note?: string | null) => Promise<boolean | null>;

/** The Approval week's rings on a cell (CD-573): blue where it changed after a return, red where the day went over the limit. */
export interface CellMark {
  changed?: boolean;
  over?: boolean;
  /** A read-only cell's hover text ("Changed on resubmit: was 6 h, now 4 h. Submitted: waiting for approval"). */
  title?: string;
}
export type CellMarks = (row: ApiTimesheetRow, day: ApiTimesheetDay) => CellMark | undefined;

/** The row's name: "T-4 Set up the cloud workspace", or the project's own row "Data platform rollout, no task" (CD-350). */
export const rowLabel = (row: ApiTimesheetRow) => (row.kind === 'project' ? `${row.path.split(' › ').pop()}, no task` : `${row.code} ${row.name}`);
/** The row's code in a note's title: "T-6", or the project's name. */
const rowCode = (row: ApiTimesheetRow) => (row.kind === 'project' ? (row.path.split(' › ').pop() ?? row.name) : row.code);
const rowPath = (row: ApiTimesheetRow) => (row.kind === 'task' ? paths.task(row.id) : row.kind === 'project' ? paths.project(row.id) : paths.workOrder(row.id));

/**
 * The row's second line (CD-571): the project's name (a work order without a project: its company;
 * the project's own row: its company, as the label names the project), then, with a comma, the limit
 * ("10 h left of 46", "1.5 h over your limit of 16", "no limit") or why no new hours can go on it.
 */
export function subLine(row: ApiTimesheetRow, format: TimeFormat): { text: string; over: boolean } {
  const path = row.path.split(' › ');
  const parts = [(row.kind === 'project' ? path[0] : path[path.length - 1]) ?? ''];
  let over = false;
  if (row.lockedReason) parts.push(row.lockedReason);
  else if (row.kind === 'task' && row.limit) {
    const left = row.limit.limitMinutes - row.limit.loggedMinutes;
    over = left < 0;
    parts.push(over ? `${shortHours(-left, format)} h over your limit of ${shortHours(row.limit.limitMinutes, format)}` : `${shortHours(left, format)} h left of ${shortHours(row.limit.limitMinutes, format)}`);
  } else if (row.kind === 'task') parts.push('no limit');
  return { text: parts.filter(Boolean).join(', '), over };
}

/**
 * Whether the person can type in a cell, and the hover text of a locked one (CD-571 "Locked"): a
 * submitted or approved day, a full day of time off, a row that takes no new hours, a cell with
 * more than one entry, a week with nothing left to submit. No colours of their own: locked is grey, a rejected day is a
 * plain input again.
 */
export function cellState(row: ApiTimesheetRow, day: ApiTimesheetDay, cell: ApiCell, closed = false): { editable: boolean; title?: string } {
  const rowAllows = row.edit === 'any' || (row.edit === 'existing' && cell.minutes > 0);
  // No task hours on a full-day absence (CD-170, spec 14.2); nothing at all once the week has nothing left to submit.
  const editable = !closed && day.editable && rowAllows && cell.entries <= 1 && !day.absence;
  const page = row.kind === 'task' ? 'task' : row.kind === 'project' ? 'project' : 'work order';
  if (cell.entries > 1) return { editable, title: `${cell.entries} entries on this day: change them on the ${page} page` };
  if (editable) return { editable };
  if (closed && day.status === 'draft' && !day.absence) return { editable, title: 'Locked: nothing is left to submit in this week' };
  if (day.absence) return { editable, title: 'Time off: no task hours on this day' };
  if (day.status === 'submitted' || day.status === 'approved') return { editable, title: `${day.status === 'approved' ? 'Approved' : 'Submitted'}: locked` };
  return { editable, title: row.lockedReason ?? undefined };
}

/**
 * A week with nothing left to submit (Submitted, Partly approved or Approved, and no rejected days):
 * every cell is locked (CD-571 review), also the days the API still takes hours on (a holiday, the
 * weekend), which would otherwise make a sent week partly submitted again.
 */
export const weekClosed = (week: Pick<ApiTimesheetWeek, 'status' | 'submittable' | 'resubmittable'>) => week.submittable.length === 0 && week.resubmittable.length === 0 && ['submitted', 'partly_approved', 'approved'].includes(week.status);

/**
 * What a grid's cells share: whether the week is closed, and who reads the notes ("your manager";
 * "the manager" for an Admin entering time on someone's behalf, CD-571 review).
 */
const GridScope = createContext<{ closed: boolean; audience: string }>({ closed: false, audience: 'your manager' });

/** A day's total (CD-571 "Total row"): its hours, time off included, plus a public holiday's hours off. */
export const dayTotal = (d: Pick<ApiTimesheetDay, 'minutes' | 'holiday'>) => d.minutes + (d.holiday?.minutes ?? 0);
/**
 * A day's expected hours before a holiday takes any off (CD-571 review): the API's `expectedMinutes`
 * is net of the holiday, and the totals count the holiday's hours, so the two are compared as
 * "4 of 8 h" on a half-day holiday and "8 of 8 h" on a full one.
 */
export const dayExpected = (d: Pick<ApiTimesheetDay, 'expectedMinutes' | 'holiday'>) => d.expectedMinutes + (d.holiday?.minutes ?? 0);

const dotsIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="12" cy="19" r="1.8" />
  </svg>
);

/**
 * The note marker (CD-571): a vertical ⋮ on the right of a cell. Amber whenever the cell has a note
 * (hovering shows it); on an editable cell without one a grey ⋮ appears on hover or focus ("Add a
 * note for your manager"). Clicking it opens the Note popover; on a locked cell, read-only.
 */
export function NoteMarker({ note, label, canAdd, onOpen }: { note: string | null; label: string; canAdd: boolean; onOpen: (el: HTMLElement) => void }) {
  const { audience } = useContext(GridScope);
  if (!note && !canAdd) return null;
  return (
    <button
      type="button"
      className={'tsg-dots' + (note ? ' has' : '')}
      aria-label={note ? `Note for ${label}: ${note}` : `Add a note for ${label}`}
      title={note ?? `Add a note for ${audience}`}
      tabIndex={-1}
      data-testid="ts-note-open"
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => onOpen(e.currentTarget.closest<HTMLElement>('.tsg-cw') ?? e.currentTarget)}
    >
      {dotsIcon}
    </button>
  );
}

/** One day's cell of a row: an input while it can be typed in, else the locked look; the ⋮ on its right. */
export function TimeCell({
  row,
  day,
  cell,
  format,
  r,
  c,
  onSave,
  onNote,
  readOnly,
  mark,
}: {
  row: ApiTimesheetRow;
  day: ApiTimesheetDay;
  cell: ApiCell;
  format: TimeFormat;
  r: number;
  c: number;
  onSave?: SaveCell;
  onNote: (el: HTMLElement) => void;
  /** The Approval week (CD-573): hours as text, the note read-only. */
  readOnly?: boolean;
  mark?: CellMark;
}) {
  const { flash } = useStore();
  const shown = cell.minutes ? shortHours(cell.minutes, format) : '';
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(shown);
  }, [shown]);
  const { closed } = useContext(GridScope);
  const state = cellState(row, day, cell, closed);
  const editable = state.editable && !readOnly && !!onSave;
  const label = `${rowCode(row)}, ${dayLabel(day.date)}`;
  const markClass = (mark?.changed ? ' chg' : '') + (mark?.over ? ' over' : '');
  const common = { 'data-testid': 'ts-cell', 'data-row': row.id, 'data-date': day.date, 'data-changed': mark?.changed ? 'true' : undefined, 'data-over': mark?.over ? 'true' : undefined };

  const commit = async () => {
    const minutes = parseHours(text);
    if (minutes === null) {
      flash('Type hours like 7.5, 7,5 or 7:30');
      setText(shown);
      return;
    }
    if (minutes === cell.minutes) return setText(shown);
    // Shown rounded at once ("7:20" becomes 7:15); the saved week replaces it.
    setText(minutes ? shortHours(minutes, format) : '');
    const saved = await onSave!(row, day.date, minutes);
    // Cancelled or refused (the reason is flashed, CD-336): back to the saved hours, not the refused ones.
    if (!saved) setText(shown);
  };

  return (
    <span className={'tsg-cw' + (editable ? ' edit' : '')}>
      {readOnly ? (
        <span className={'tsg-c ro' + markClass + (isWeekend(day.date) ? ' we' : '')} role="cell" title={mark?.title} aria-label={`${label}${shown ? `, ${shown} h` : ''}`} {...common}>
          {shown}
        </span>
      ) : (
        <input
          className={'tsg-c' + (editable ? (isWeekend(day.date) ? ' we' : '') : ' locked') + markClass}
          value={text}
          readOnly={!editable}
          tabIndex={editable ? 0 : -1}
          inputMode="decimal"
          aria-label={label}
          title={state.title}
          data-cell={editable ? `${r}:${c}` : undefined}
          {...common}
          // A locked cell takes no focus, also not from a click (CD-571 "not focusable").
          onMouseDown={editable ? undefined : (e) => e.preventDefault()}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => {
            focused.current = true;
            e.target.select();
          }}
          onBlur={() => {
            focused.current = false;
            if (editable) void commit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.shiftKey && editable) {
              e.preventDefault();
              onNote(e.currentTarget.closest<HTMLElement>('.tsg-cw') ?? e.currentTarget);
            } else if (e.key === 'Escape') setText(shown);
          }}
        />
      )}
      <NoteMarker note={cell.entries <= 1 ? cell.note : null} label={label} canAdd={editable} onOpen={onNote} />
    </span>
  );
}

/** Where a popover goes: under the anchor, inside the window with an 8 px margin, above it when there's no room below. */
function placeUnder(anchor: HTMLElement, width: number, height: number) {
  const a = anchor.getBoundingClientRect();
  const left = Math.max(16, Math.min(a.left, window.innerWidth - width - 16));
  const below = a.bottom + 6;
  const top = below + height + 8 > window.innerHeight && a.top - height - 6 > 8 ? a.top - height - 6 : below;
  return { top, left };
}

/**
 * The Note popover (CD-571, 280 px glass): "T-6, Thu 15 Oct", the cell's hours and a note of up to
 * 500 characters for the approver. `readOnly` (a locked cell, the Approval week): the hours and the
 * note as text. Portalled under the cell; closes on Cancel, Escape, a click outside or scrolling the
 * page. A confirmation opened by Save (over the limit, CD-336) is not "outside".
 */
export function NotePopover({
  row,
  day,
  cell,
  format,
  anchor,
  onSave,
  onClose,
  readOnly,
}: {
  row: ApiTimesheetRow;
  day: ApiTimesheetDay;
  cell: ApiCell;
  format: TimeFormat;
  anchor: HTMLElement;
  onSave?: SaveCell;
  onClose: () => void;
  readOnly?: boolean;
}) {
  const { flash } = useStore();
  const { audience } = useContext(GridScope);
  const [hours, setHours] = useState(cell.minutes ? shortHours(cell.minutes, format) : '');
  const [note, setNote] = useState(cell.note ?? '');
  const [saving, setSaving] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setAt(placeUnder(anchor, el.offsetWidth, el.offsetHeight));
  }, [anchor]);
  useEffect(() => {
    const outside = (t: EventTarget | null) => {
      const el = t instanceof Element ? t : null;
      if (!el) return t !== null && !ref.current?.contains(t as Node);
      if (ref.current?.contains(el) || anchor.contains(el)) return false;
      return !el.closest('.gs-dialog-wrap, .gs-scrim');
    };
    const onDown = (e: MouseEvent) => outside(e.target) && close.current();
    const onScroll = (e: Event) => outside(e.target) && close.current();
    const onResize = () => close.current();
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [anchor]);

  const save = async () => {
    const minutes = parseHours(hours);
    if (minutes === null) return flash('Type hours like 7.5, 7,5 or 7:30');
    if (minutes === 0 && note.trim()) return flash('Enter the hours first');
    setSaving(true);
    const ok = await onSave!(row, day.date, minutes, note);
    setSaving(false);
    if (ok) onClose();
  };
  const title = `${rowCode(row)}, ${dayLabel(day.date)}`;
  return createPortal(
    <div
      ref={ref}
      className="gs-tokens tsg-pop tsg-note"
      style={at ?? { top: 0, left: 0, opacity: 0 }}
      role="dialog"
      aria-label={title}
      data-testid="ts-note"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
        anchor.querySelector<HTMLElement>('input:not([readonly])')?.focus();
      }}
    >
      <b className="tsg-note-title">{title}</b>
      {readOnly || !onSave ? (
        <>
          <span className="tsg-note-hours">{cell.minutes ? `${shortHours(cell.minutes, format)} h` : 'No hours'}</span>
          {cell.note && <p className="tsg-note-text">{cell.note}</p>}
          <div className="gs-sheet-actions">
            <button type="button" className="gs-btn small" autoFocus onClick={onClose}>
              Close
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="gs-label">
            Hours
            <input className="gs-input s" value={hours} onChange={(e) => setHours(e.target.value)} autoFocus inputMode="decimal" data-testid="ts-note-hours" />
          </label>
          <label className="gs-label">
            Note
            <textarea className="gs-input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="ts-note-text" />
          </label>
          <span className="tsg-help">Up to 500 characters, visible to {audience}.</span>
          <div className="gs-sheet-actions">
            <button type="button" className="gs-btn small" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="gs-btn small primary" disabled={saving} onClick={() => void save()} data-testid="ts-note-save">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}

/**
 * The amber strip of a rejected day with a comment (CD-571 "Rejection strip"): "Wednesday 14 Oct
 * was rejected by Dragan Popović, Thu 15 Oct, 09:12" (who and when only when known), then the
 * comment in ink, without quotes. It goes once the day is resubmitted.
 */
export function RejectionStrip({ day, when }: { day: ApiTimesheetDay; when: (iso: string) => string }) {
  return (
    <div className="tsg-strip" data-testid="ts-rejected-note" data-date={day.date}>
      <b>
        {longDay(day.date)} was rejected{day.returnedBy ? ` by ${day.returnedBy}` : ''}
        {day.returnedAt ? `, ${when(day.returnedAt)}` : ''}
      </b>
      {day.comment && <span className="tsg-strip-comment">{day.comment}</span>}
    </div>
  );
}

/**
 * One chip per day for the phone view (CD-571, board TS-Phone): "Mon 12" over its hours ("-" when
 * none) and the day's tag when it isn't Draft; the picked one white with an amber ring.
 */
export function DayChips({
  week,
  picked,
  onPick,
  readOnly,
}: {
  week: Pick<ApiTimesheetWeek, 'days' | 'settings'>;
  picked: string;
  onPick: (date: string) => void;
  /** The Approval week (CD-573): the header's tags, "Resubmitted", and "Holiday" or "Time off" on an open day. */
  readOnly?: boolean;
}) {
  const format = week.settings.timeFormat;
  return (
    <div className="tsg-chips" role="tablist" aria-label="Days of the week">
      {week.days.map((d) => (
        <button key={d.date} type="button" role="tab" aria-selected={d.date === picked} className={'tsg-chip' + (d.date === picked ? ' on' : '')} data-testid="ts-day-chip" data-date={d.date} onClick={() => onPick(d.date)}>
          <span>
            {DAY_SHORT[weekday(d.date)]} {Number(d.date.slice(8))}
          </span>
          <b>{dayTotal(d) ? shortHours(dayTotal(d), format) : '-'}</b>
          {readOnly ? <ReadOnlyDayTag day={d} /> : d.status !== 'draft' && <DayTag day={d} />}
        </button>
      ))}
    </div>
  );
}

/** The day that the phone view starts on: today when it is in the week, else Monday. */
export const startDay = (week: Pick<ApiTimesheetWeek, 'days' | 'today'>) => (week.days.some((d) => d.date === week.today) ? week.today : week.days[0]!.date);

/** Arrows and Enter move between editable cells (spreadsheet style; typing replaces the value). */
function useCellKeys(wrap: RefObject<HTMLElement | null>, rows: number, cols: number) {
  return (e: KeyboardEvent<HTMLElement>) => {
    const at = (e.target as HTMLElement).dataset.cell;
    if (!at || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
    const [r, c] = at.split(':').map(Number) as [number, number];
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], Enter: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    for (let nr = r + step[0]!, nc = c + step[1]!; nr >= 0 && nr < rows && nc >= 0 && nc < cols; nr += step[0]!, nc += step[1]!) {
      const next = wrap.current?.querySelector<HTMLInputElement>(`[data-cell="${nr}:${nc}"]`);
      if (next) {
        next.focus();
        return;
      }
    }
  };
}

/** The week's rows in their order (CD-571): tasks and the projects' own rows, then work orders, with no group labels. */
const orderedRows = (week: ApiTimesheetWeek) => [...week.rows.filter((r) => r.kind !== 'work_order'), ...week.rows.filter((r) => r.kind === 'work_order')];

/** The time off, holiday and pending rows (CD-170): each like any other row, every cell locked, no note. */
function autoRows(week: ApiTimesheetWeek) {
  const format = week.settings.timeFormat;
  const out: { key: string; testId: string; label: string; sub: string; cells: string[]; total: string }[] = [];
  const hours = (mins: number[]) => ({ cells: mins.map((m) => (m ? shortHours(m, format) : '')), total: shortHours(mins.reduce((a, m) => a + m, 0), format) });
  for (const label of new Set(week.days.flatMap((d) => (d.absence ? [d.absence.label] : [])))) {
    out.push({ key: `a:${label}`, testId: 'ts-absence-row', label, sub: 'From Time off', ...hours(week.days.map((d) => (d.absence?.label === label ? d.absence.minutes : 0))) });
  }
  for (const name of new Set(week.days.flatMap((d) => (d.holiday ? [d.holiday.name] : [])))) {
    out.push({ key: `h:${name}`, testId: 'ts-holiday-row', label: `Public holiday, ${name}`, sub: 'From the holiday calendar', ...hours(week.days.map((d) => (d.holiday?.name === name ? d.holiday.minutes : 0))) });
  }
  for (const label of new Set(week.days.flatMap((d) => (d.pendingAbsence ? [d.pendingAbsence] : [])))) {
    out.push({ key: `p:${label}`, testId: 'ts-pending-row', label, sub: 'No hours until it is approved', cells: week.days.map((d) => (d.pendingAbsence === label ? 'pending' : '')), total: '' });
  }
  return out;
}

/**
 * The Approval week's second line (CD-573): the project (or the company), and ", limit 6 h" when the
 * person has a limit on the task; the approver isn't the one over it, so no "your limit".
 */
export function readOnlySubLine(row: ApiTimesheetRow, format: TimeFormat): string {
  const path = row.path.split(' › ');
  const where = (row.kind === 'project' ? path[0] : path[path.length - 1]) ?? '';
  return [where, row.kind === 'task' && row.limit ? `limit ${shortHours(row.limit.limitMinutes, format)} h` : ''].filter(Boolean).join(', ');
}

/** A read-only day header's tag (CD-573): "Resubmitted" (blue) for a submitted day sent again after a return; else as on My week. */
function ReadOnlyDayTag({ day, title }: { day: ApiTimesheetDay; title?: string }) {
  const tag = dayTag(day);
  if (!tag) return null;
  const resubmitted = day.status === 'submitted' && !!day.resubmittedAt;
  return (
    <Tag tone={resubmitted ? 'blue' : tag.tone} small title={title}>
      {resubmitted ? 'Resubmitted' : tag.label}
    </Tag>
  );
}

function RowLabel({ row, format, readOnly }: { row: ApiTimesheetRow; format: TimeFormat; readOnly?: boolean }) {
  const sub = readOnly ? { text: readOnlySubLine(row, format), over: false } : subLine(row, format);
  const label = rowLabel(row);
  return (
    <span className="tsg-lab">
      <Link to={rowPath(row)} title={label}>
        {label}
      </Link>
      <span className={'tsg-sub' + (sub.over ? ' over' : '')} data-testid="ts-row-sub" title={sub.text}>
        {sub.text}
      </span>
    </span>
  );
}

const xIcon = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** Which cell's note is open, anchored where. */
type OpenNote = { key: string; date: string; anchor: HTMLElement; readOnly: boolean };

function useNote(week: ApiTimesheetWeek, readOnly: boolean | undefined) {
  const closed = weekClosed(week);
  const [note, setNote] = useState<OpenNote | null>(null);
  const close = useCallback(() => setNote(null), []);
  const open = (row: ApiTimesheetRow, day: ApiTimesheetDay, anchor: HTMLElement) => {
    const cell = row.cells[day.date] ?? EMPTY;
    setNote({ key: row.key, date: day.date, anchor, readOnly: !!readOnly || !cellState(row, day, cell, closed).editable });
  };
  const row = note ? week.rows.find((r) => r.key === note.key) : undefined;
  const day = note ? week.days.find((d) => d.date === note.date) : undefined;
  return { note, open, close, row, day };
}

/** A week takes new rows while a day is editable and it isn't fully submitted or approved (CD-336). */
export const canAddRows = (week: ApiTimesheetWeek) => week.days.some((d) => d.editable) && !['submitted', 'partly_approved', 'approved'].includes(week.status);

/**
 * The week's grid (CD-571, board TS-Week): a glass card with the day header (day name, date, the
 * day's tag), a row per task, project and work order (typing replaces, saved when the cell is left,
 * arrows and Tab move, Shift+Enter or ⋮ opens the note), the time off, holiday and pending rows,
 * "+ Task or project", and the Total row (never coloured). Narrower than the grid, it scrolls sideways
 * inside its card.
 */
export function Grid({
  week,
  onSave,
  onAdd,
  onRemove,
  employeeId,
  readOnly,
  marks,
  dayExtra,
  tagTitle,
  audience = 'your manager',
}: {
  week: ApiTimesheetWeek;
  onSave?: SaveCell;
  onAdd?: (item: ApiLoggable) => Promise<void>;
  /** The row's × (CD-354). */
  onRemove?: (row: ApiTimesheetRow) => Promise<void>;
  /** An Admin entering time for this employee (CD-317): the picker lists what they can log on. */
  employeeId?: string;
  /** The Approval week (CD-573): no inputs, no add row, notes read-only. */
  readOnly?: boolean;
  marks?: CellMarks;
  /** Under each day's tag in the header: the Approval week's per-day controls (CD-573). */
  dayExtra?: (day: ApiTimesheetDay) => ReactNode;
  /** Read-only: the hover text of a day's header tag (the Approved snapshot, CD-573). */
  tagTitle?: (day: ApiTimesheetDay) => string | undefined;
  /** Who reads the notes: "your manager", or "the manager" on behalf (CD-571 review). */
  audience?: string;
}) {
  const format = week.settings.timeFormat;
  const wrap = useRef<HTMLDivElement>(null);
  const rows = orderedRows(week);
  const onKeyDown = useCellKeys(wrap, rows.length, 7);
  const note = useNote(week, readOnly);
  const canAdd = !readOnly && !!onAdd && canAddRows(week);
  const totalMinutes = week.days.reduce((a, d) => a + dayTotal(d), 0);
  const expected = week.days.reduce((a, d) => a + dayExpected(d), 0);
  const scope = { closed: weekClosed(week), audience };
  /** A row can go while none of its hours are on a submitted or approved day. */
  const removable = (row: ApiTimesheetRow) => week.days.every((d) => !(row.cells[d.date]?.minutes ?? 0) || d.status === 'draft' || d.status === 'rejected');

  return (
    <GridScope.Provider value={scope}>
    <section className="gs-glass tsg-card tsg-grid-card">
      <div ref={wrap} className="tsg-grid" onKeyDown={onKeyDown} data-testid="ts-grid">
        <div className="tsg-row head">
          <span className="tsg-th">{readOnly ? 'Task, project or work order' : 'Task or project'}</span>
          {week.days.map((d) => (
            <span key={d.date} className={'tsg-dh' + (isWeekend(d.date) ? ' we' : '')} data-testid="ts-day" data-date={d.date} data-status={d.status}>
              <span>{DAY_SHORT[weekday(d.date)]}</span>
              <b>{shortDate(d.date)}</b>
              {!dayTag(d) ? <span className="tsg-dh-gap" /> : readOnly ? <ReadOnlyDayTag day={d} title={tagTitle?.(d)} /> : <DayTag day={d} />}
              {dayExtra?.(d)}
            </span>
          ))}
          <span className="tsg-th center">Total</span>
          <span />
        </div>
        {rows.map((row, r) => (
          <div className="tsg-row" key={row.key} data-testid="ts-row" data-row={row.id}>
            <RowLabel row={row} format={format} readOnly={readOnly} />
            {week.days.map((day, c) => (
              <TimeCell key={day.date} row={row} day={day} cell={row.cells[day.date] ?? EMPTY} format={format} r={r} c={c} onSave={onSave} readOnly={readOnly} mark={marks?.(row, day)} onNote={(el) => note.open(row, day, el)} />
            ))}
            <span className="tsg-tot" data-testid="ts-row-total">
              {row.minutes ? shortHours(row.minutes, format) : ''}
            </span>
            {/* The row's × (CD-354): gone from the week with its hours, unless some are on a submitted or approved day. */}
            {onRemove && !readOnly && removable(row) ? (
              <button type="button" className="tsg-rowx" aria-label={`Remove ${rowLabel(row)} from this week`} title="Remove this row and its hours from the week" onClick={() => void onRemove(row)} data-testid="ts-row-remove">
                {xIcon}
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
        {autoRows(week).map((a) => (
          <div className="tsg-row" key={a.key} data-testid={a.testId}>
            <span className="tsg-lab">
              <b title={a.label}>{a.label}</b>
              <span className="tsg-sub">{a.sub}</span>
            </span>
            {a.cells.map((text, i) => (
              <span key={week.days[i]!.date} className="tsg-cw">
                <span className="tsg-c locked" aria-label={`${a.label}, ${dayLabel(week.days[i]!.date)}${text ? `, ${text}` : ''}`}>
                  {text}
                </span>
              </span>
            ))}
            <span className="tsg-tot">{a.total}</span>
            <span />
          </div>
        ))}
        {/* "+ Task or project" under the time off and holiday rows, right above Total (Aleksandar, 7 Dec). */}
        {canAdd && (
          <div className="tsg-row add">
            <span>
              <TaskPicker week={week} employeeId={employeeId} onAdd={onAdd!} />
            </span>
          </div>
        )}
        <div className="tsg-row total" data-testid="ts-total-entered">
          <span className="tsg-lab">
            <b>Total</b>
            <span className="tsg-sub" data-testid="ts-expected-note">
              Expected {shortHours(expected, format)} h
            </span>
          </span>
          {/* Each day's hours, time off and a holiday's hours off included; an empty day stays empty (CD-571 review). */}
          {week.days.map((d) => (
            <span key={d.date} className="tsg-tot" data-testid="ts-day-total" data-date={d.date} data-expected={shortHours(dayExpected(d), format)} title={dayTitle(d, format)}>
              {dayTotal(d) ? shortHours(dayTotal(d), format) : ''}
            </span>
          ))}
          <span className="tsg-tot" data-testid="ts-week-total" title={`${shortHours(totalMinutes, format)} of ${shortHours(expected, format)} h expected`}>
            {totalMinutes ? shortHours(totalMinutes, format) : ''}
          </span>
          <span />
        </div>
      </div>
      {note.note && note.row && note.day && (
        <NotePopover key={`${note.note.key}:${note.note.date}`} row={note.row} day={note.day} cell={note.row.cells[note.note.date] ?? EMPTY} format={format} anchor={note.note.anchor} onSave={onSave} readOnly={note.note.readOnly} onClose={note.close} />
      )}
    </section>
    </GridScope.Provider>
  );
}

/** A day total's hover text: "7.5 of 8 h expected" (a holiday's hours count on both sides). */
function dayTitle(d: ApiTimesheetDay, format: TimeFormat) {
  return dayExpected(d) ? `${shortHours(dayTotal(d), format)} of ${shortHours(dayExpected(d), format)} h expected` : undefined;
}

/**
 * The phone view (CD-571, board TS-Phone, 600 px and below): one day at a time. A glass card for
 * the picked day ("Thursday 15 Oct", "7.5 of 8 h", not coloured), one row per week row with the
 * day's cell (same states and ⋮), the time off, holiday and pending rows, then "+ Task or project"
 * (Aleksandar, 7 Dec: the add row goes last, as on the desktop).
 * No × at this width. The chips, the strip and the week total are the page's.
 */
export function DayView({ week, date, onSave, onAdd, employeeId, audience = 'your manager' }: { week: ApiTimesheetWeek; date: string; onSave: SaveCell; onAdd: (item: ApiLoggable) => Promise<void>; employeeId?: string; audience?: string }) {
  const format = week.settings.timeFormat;
  const wrap = useRef<HTMLDivElement>(null);
  const rows = orderedRows(week);
  const onKeyDown = useCellKeys(wrap, rows.length, 1);
  const note = useNote(week, false);
  const i = Math.max(0, week.days.findIndex((d) => d.date === date));
  const day = week.days[i]!;
  return (
    <GridScope.Provider value={{ closed: weekClosed(week), audience }}>
    <section className="gs-glass tsg-card tsg-day-card" aria-label={longDay(day.date)}>
      <div className="tsg-day-head">
        <h2>{longDay(day.date)}</h2>
        {/* "7.5 of 8 h"; a day without expected hours (a holiday, the weekend) just its hours. */}
        <span data-testid="ts-day-hours" title={dayTitle(day, format)}>
          {shortHours(dayTotal(day), format)}
          {dayExpected(day) ? ` of ${shortHours(dayExpected(day), format)}` : ''} h
        </span>
      </div>
      <div ref={wrap} onKeyDown={onKeyDown} data-testid="ts-grid">
        {rows.map((row, r) => {
          const sub = subLine(row, format);
          return (
            <div className="tsg-day-row" key={row.key} data-testid="ts-row" data-row={row.id}>
              <span className="tsg-lab">
                <Link to={rowPath(row)}>{rowLabel(row)}</Link>
                <span className={'tsg-sub' + (sub.over ? ' over' : '')} data-testid="ts-row-sub">
                  {sub.text}
                </span>
              </span>
              {/* Keyed by the day: switching days mounts a fresh cell, so a save still in flight for the day before can't write its text into this one (review on #291). */}
              <TimeCell key={day.date} row={row} day={day} cell={row.cells[day.date] ?? EMPTY} format={format} r={r} c={0} onSave={onSave} onNote={(el) => note.open(row, day, el)} />
            </div>
          );
        })}
        {autoRows(week)
          .filter((a) => a.cells[i])
          .map((a) => (
            <div className="tsg-day-row" key={a.key} data-testid={a.testId}>
              <span className="tsg-lab">
                <b>{a.label}</b>
                <span className="tsg-sub">{a.sub}</span>
              </span>
              <span className="tsg-cw">
                <span className="tsg-c locked">{a.cells[i]}</span>
              </span>
            </div>
          ))}
        {canAddRows(week) && (
          <div className="tsg-day-row add">
            <TaskPicker week={week} employeeId={employeeId} onAdd={onAdd} />
          </div>
        )}
      </div>
      {note.note && note.row && note.day && (
        <NotePopover key={`${note.note.key}:${note.note.date}`} row={note.row} day={note.day} cell={note.row.cells[note.note.date] ?? EMPTY} format={format} anchor={note.note.anchor} onSave={onSave} readOnly={note.note.readOnly} onClose={note.close} />
      )}
    </section>
    </GridScope.Provider>
  );
}

/** Under the grid: "Thu 15 Oct: [flag], [flag]" for each day with absence flags (CD-170). */
export function AbsenceFlags({ days }: { days: ApiTimesheetDay[] }) {
  const flagged = days.filter((d) => d.flags.length);
  if (!flagged.length) return null;
  return (
    <div className="tsg-flags" data-testid="ts-absence-flags">
      {flagged.map((d) => (
        <span key={d.date}>
          {dayLabel(d.date)}: {d.flags.join(', ')}
        </span>
      ))}
    </div>
  );
}

/** True at 600 px and below (CD-571, board TS-Phone): the page shows one day at a time. */
export function useOneDay(): boolean {
  const query = '(max-width: 600px)';
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}
