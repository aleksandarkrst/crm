import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiMeeting } from '../../lib/api';
import type { MeetingDraft } from '../../modals/NewMeetingDialog';
import { addDays, daysBetween, instantToZoned, timeOf, todayIn, weekdayOf, zonedToInstant } from '../../store/time';
import { hourSpan } from '../../store/meetingWeek';
import { layoutDays, MIN_BLOCK, type Segment } from './layout';
import { blockTitle, meetingKind, whereWho } from './parts';

/** Pixels per hour of the week grid (board C-Meetings: ten hours fill the card). */
export const HOUR = 60;
const PX = HOUR / 60;
const SNAP = 15;
const MINUTE = 60_000;
/** A press that moves less than this (px) is a click. */
const CLICK = 4;
const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Drag {
  id: string;
  mode: 'move' | 'resize';
  day: number;
  /** The segment grabbed (multi-day meetings move by the part that was grabbed). */
  seg: Segment;
  x0: number;
  y0: number;
  colWidth: number;
  dDay: number;
  dMin: number;
  moved: boolean;
}

/** Dragging over empty slots to make a meeting: from the slot pressed to the pointer, in 15-minute steps. */
interface Making {
  day: number;
  y0: number;
  /** The minute of the day pressed. */
  at: number;
  start: number;
  end: number;
  moved: boolean;
}

/** Moving the draft block, or dragging its lower edge. */
interface Adjust {
  mode: 'move' | 'resize';
  x0: number;
  y0: number;
  colWidth: number;
  /** The draft when grabbed, and its column then. */
  from: MeetingDraft;
  day: number;
}

/**
 * The week on the Calendar (CD-540, board C-Meetings): a glass card with a 56px time column and a
 * column per day, Monday to Friday (a weekend day joins when a meeting falls on it). The hours are
 * 8:00 to 18:00 and grow to show a meeting outside them. A meeting is a block placed by its start
 * and end: green with white text for a client, light blue for an internal one; overlapping meetings
 * sit side by side. A red line with a dot marks the current time in today's column.
 *
 * Clicking a block opens the meeting. A planned meeting the user may edit can be dragged to
 * another time or day, and its lower edge dragged to change the end, in 15-minute steps (CD-130).
 * A click on an empty slot makes an hour from the half hour clicked, a drag the slots dragged
 * over (`onCreate`). On the Calendar that draws the draft block (`draft`, as in Google Calendar):
 * the New meeting sheet opens next to it, and the block can be dragged to another time or day and
 * its lower edge dragged to change the length (`onDraftMove`); the sheet's times follow. While a
 * draft is open (or was just closed by this press, `busy`), a click on the grid only closes it.
 */
export function TimeGrid({
  days,
  meetings,
  tz,
  onOpen,
  onCreate,
  canDrag,
  onReschedule,
  empty,
  draft,
  onDraftMove,
  busy,
}: {
  days: string[];
  meetings: ApiMeeting[];
  tz: string;
  onOpen: (id: string) => void;
  onCreate: (startIso: string, endIso: string) => void;
  canDrag: (m: ApiMeeting) => boolean;
  onReschedule: (m: ApiMeeting, startsAt: string, endsAt: string) => void;
  /** Shown centred over the empty grid ("No meetings this week."). */
  empty?: string | null;
  /** The meeting being made, shown as the draft block, and its moves. */
  draft?: MeetingDraft | null;
  onDraftMove?: (start: number, end: number) => void;
  /** True when this press on the grid should only close the New meeting sheet. */
  busy?: (e: Event) => boolean;
}) {
  const layout = useMemo(() => layoutDays(days, meetings, tz), [days, meetings, tz]);
  const draftZ = draft ? instantToZoned(draft.start, tz) : null;
  const draftDay = draftZ ? days.indexOf(draftZ.date) : -1;
  const draftTop = draftZ ? draftZ.minutes : 0;
  const draftBottom = draft && draftZ ? Math.min(1440, draftTop + (draft.end - draft.start) / MINUTE) : 0;
  // The hours grow to show the draft too.
  const { first, last } = useMemo(() => hourSpan(draftDay >= 0 ? [...layout, [{ top: draftTop, bottom: draftBottom }]] : layout, MIN_BLOCK), [layout, draftDay, draftTop, draftBottom]);
  const top0 = first * 60;
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [making, setMaking] = useState<Making | null>(null);
  const makingRef = useRef<Making | null>(null);
  const adjustRef = useRef<Adjust | null>(null);
  const today = todayIn(tz);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const nowZ = instantToZoned(now, tz);
  const nowShown = nowZ.minutes >= top0 && nowZ.minutes <= last * 60;
  const cols = `56px repeat(${days.length}, minmax(0, 1fr))`;

  // ------------------------------------------------------------ moving and resizing meetings
  const update = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const startDrag = (e: React.PointerEvent, seg: Segment, day: number, mode: Drag['mode']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // No text selection or native drag while the pointer moves the block.
    e.preventDefault();
    const col = (e.currentTarget as HTMLElement).closest('.cal-col') as HTMLElement | null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    update({ id: seg.m.id, mode, day, seg, x0: e.clientX, y0: e.clientY, colWidth: col?.getBoundingClientRect().width || 1, dDay: 0, dMin: 0, moved: false });
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dy = e.clientY - d.y0;
    const dx = e.clientX - d.x0;
    const moved = d.moved || Math.abs(dy) > CLICK || Math.abs(dx) > CLICK;
    let dMin = Math.round(dy / PX / SNAP) * SNAP;
    if (d.mode === 'move') {
      // A moved meeting starts within the day it was started on: the column under the pointer picks the
      // day, so minutes past midnight must not move it a day more (Bugbot on #266). The draft block does the same.
      const at = instantToZoned(d.seg.m.startsAt, tz).minutes;
      dMin = Math.max(-at, Math.min(1440 - SNAP - at, dMin));
    }
    const dDay = d.mode === 'move' ? Math.max(-d.day, Math.min(days.length - 1 - d.day, Math.round(dx / d.colWidth))) : 0;
    if (moved !== d.moved || dMin !== d.dMin || dDay !== d.dDay) update({ ...d, moved, dMin, dDay });
  };
  const endDrag = () => {
    const d = dragRef.current;
    update(null);
    if (!d) return;
    // A click opens the meeting; a click on its lower edge does nothing.
    if (!d.moved) return d.mode === 'move' ? onOpen(d.id) : undefined;
    if (!d.dMin && !d.dDay) return;
    const m = d.seg.m;
    const start = Date.parse(m.startsAt);
    const end = Date.parse(m.endsAt);
    if (d.mode === 'move') {
      const a = instantToZoned(start, tz);
      const minutes = Math.round((a.minutes + d.dMin) / SNAP) * SNAP;
      // The columns can skip the weekend: the column dropped on decides the day (a meeting that
      // began the day before keeps that day before).
      const day = addDays(days[d.day + d.dDay]!, daysBetween(days[d.day]!, a.date));
      const next = zonedToInstant(day, minutes, tz);
      onReschedule(m, new Date(next).toISOString(), new Date(next + (end - start)).toISOString());
    } else {
      const b = instantToZoned(end, tz);
      const minutes = Math.round((b.minutes + d.dMin) / SNAP) * SNAP;
      const next = Math.max(start + SNAP * MINUTE, zonedToInstant(b.date, minutes, tz));
      onReschedule(m, m.startsAt, new Date(next).toISOString());
    }
  };

  // ------------------------------------------------------------ making a meeting
  const setMake = (m: Making | null) => {
    makingRef.current = m;
    setMaking(m);
  };
  /** The minute of the day under the pointer in this column. */
  const minuteAt = (e: React.PointerEvent, col: HTMLElement) => Math.max(0, Math.min(1440, top0 + (e.clientY - col.getBoundingClientRect().top) / PX));
  const startMaking = (e: React.PointerEvent<HTMLDivElement>, day: number) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.cal-block')) return;
    e.preventDefault();
    if (busy?.(e.nativeEvent)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = Math.min(1439, minuteAt(e, e.currentTarget));
    const start = Math.floor(at / SNAP) * SNAP;
    setMake({ day, y0: e.clientY, at, start, end: start + SNAP, moved: false });
  };
  const moveMaking = (e: React.PointerEvent<HTMLDivElement>) => {
    const m = makingRef.current;
    if (!m) return;
    const moved = m.moved || Math.abs(e.clientY - m.y0) > CLICK;
    if (!moved) return;
    const pressed = Math.floor(m.at / SNAP) * SNAP;
    const to = Math.round(minuteAt(e, e.currentTarget) / SNAP) * SNAP;
    const start = Math.min(pressed, to);
    const end = Math.max(pressed + SNAP, to, start + SNAP);
    if (moved !== m.moved || start !== m.start || end !== m.end) setMake({ ...m, moved, start, end });
  };
  const endMaking = () => {
    const m = makingRef.current;
    setMake(null);
    if (!m) return;
    // A click: an hour from the half hour clicked.
    const start = m.moved ? m.start : Math.floor(m.at / 30) * 30;
    const end = m.moved ? m.end : start + 60;
    const day = days[m.day]!;
    onCreate(new Date(zonedToInstant(day, start, tz)).toISOString(), new Date(zonedToInstant(day, Math.min(end, 1440), tz)).toISOString());
  };

  // ------------------------------------------------------------ the draft block: moved, its lower edge dragged
  const startAdjust = (e: React.PointerEvent, mode: Adjust['mode']) => {
    if (!draft || !onDraftMove || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const col = (e.currentTarget as HTMLElement).closest('.cal-col') as HTMLElement | null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    adjustRef.current = { mode, x0: e.clientX, y0: e.clientY, colWidth: col?.getBoundingClientRect().width || 1, from: draft, day: draftDay };
  };
  const moveAdjust = (e: React.PointerEvent) => {
    const a = adjustRef.current;
    if (!a || !onDraftMove) return;
    const dMin = Math.round((e.clientY - a.y0) / PX / SNAP) * SNAP;
    if (a.mode === 'resize') {
      const end = Math.max(a.from.start + SNAP * MINUTE, a.from.end + dMin * MINUTE);
      if (end !== draft?.end) onDraftMove(a.from.start, end);
      return;
    }
    // The columns can skip the weekend: the column it is over decides the day.
    const col = Math.max(0, Math.min(days.length - 1, a.day + Math.round((e.clientX - a.x0) / a.colWidth)));
    const z = instantToZoned(a.from.start, tz);
    const minutes = Math.max(0, Math.min(1440 - SNAP, Math.round((z.minutes + dMin) / SNAP) * SNAP));
    const start = zonedToInstant(days[col]!, minutes, tz);
    if (start !== draft?.start) onDraftMove(start, start + (a.from.end - a.from.start));
  };
  const endAdjust = () => {
    adjustRef.current = null;
  };
  // What the draft block shows: the slots being dragged over, or the draft.
  const shown = making?.moved
    ? { day: making.day, top: making.start, bottom: making.end, start: timeOf(making.start), end: timeOf(making.end) }
    : draft && draftZ && draftDay >= 0
      ? { day: draftDay, top: draftTop, bottom: Math.max(draftBottom, draftTop + SNAP), start: draftZ.time, end: instantToZoned(draft.end, tz).time }
      : null;

  return (
    <div className="gs-glass cal-grid" data-testid="time-grid" data-first-hour={first}>
      <div className="cal-grid-head" style={{ gridTemplateColumns: cols }}>
        <span />
        {days.map((d) => (
          <span key={d} className={d === today ? 'cal-day-head today' : 'cal-day-head'} data-day-head={d}>
            <b>{Number(d.slice(8))}</b>
            {WEEKDAY[weekdayOf(d)]}
          </span>
        ))}
      </div>
      <div className="cal-grid-body" style={{ gridTemplateColumns: cols, height: (last - first) * HOUR }}>
        <div className="cal-hours" aria-hidden>
          {hours.map((h) => (
            <span key={h} style={{ top: (h - first) * HOUR }}>
              {`${h}:00`}
            </span>
          ))}
        </div>
        {days.map((day, i) => (
          <div
            key={day}
            className={'cal-col' + (day === today ? ' today' : '')}
            data-day={day}
            style={{ backgroundSize: `100% ${HOUR}px` }}
            onPointerDown={(e) => startMaking(e, i)}
            onPointerMove={moveMaking}
            onPointerUp={endMaking}
            onPointerCancel={() => setMake(null)}
            title="Click or drag to schedule a meeting"
          >
            {day === today && nowShown && (
              <span className="cal-now" data-testid="cal-now" style={{ top: (nowZ.minutes - top0) * PX }} aria-hidden>
                <span />
              </span>
            )}
            {layout[i]!.map((seg) => {
              const m = seg.m;
              const dragging = drag?.id === m.id;
              const draggable = canDrag(m);
              const len = seg.bottom - seg.top;
              const width = 100 / seg.cols;
              return (
                <div
                  key={m.id}
                  className={`cal-block is-${meetingKind(m)}${m.status === 'cancelled' ? ' is-cancelled' : ''}${len < 45 ? ' compact' : ''}${dragging && drag.moved ? ' is-dragging' : ''}${draggable ? ' can-drag' : ''}`}
                  data-meeting-id={m.id}
                  data-kind={meetingKind(m)}
                  title={blockTitle(m, tz)}
                  role="link"
                  tabIndex={0}
                  style={{ top: (seg.top - top0) * PX, height: Math.max(len, MIN_BLOCK) * PX - 4, left: `calc(${seg.col * width}% + 4px)`, width: `calc(${width}% - 8px)` }}
                  onPointerDown={draggable ? (e) => startDrag(e, seg, i, 'move') : (e) => e.stopPropagation()}
                  onPointerMove={draggable ? moveDrag : undefined}
                  onPointerUp={draggable ? endDrag : (e) => e.stopPropagation()}
                  onPointerCancel={draggable ? () => update(null) : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!draggable) onOpen(m.id);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && onOpen(m.id)}
                >
                  <b className="cal-block-title">{m.title}</b>
                  <span className="cal-block-sub">{whereWho(m)}</span>
                  {draggable && !seg.toAfter && (
                    <span
                      className="cal-resize"
                      aria-hidden
                      data-testid="cal-resize"
                      onPointerDown={(e) => startDrag(e, seg, i, 'resize')}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onClick={(e) => e.stopPropagation()}
                    />
                  )}
                </div>
              );
            })}
            {shown?.day === i && (
              <div
                className={`cal-block cal-draft is-${draft?.kind ?? 'client'}${shown.bottom - shown.top < 45 ? ' compact' : ''}`}
                data-testid="cal-draft"
                aria-label="New meeting"
                style={{ top: (shown.top - top0) * PX, height: (shown.bottom - shown.top) * PX - 4, left: 4, width: 'calc(100% - 8px)' }}
                onPointerDown={(e) => startAdjust(e, 'move')}
                onPointerMove={moveAdjust}
                onPointerUp={endAdjust}
                onPointerCancel={endAdjust}
                onClick={(e) => e.stopPropagation()}
              >
                <b className="cal-block-title">{(!making?.moved && draft?.title.trim()) || 'New meeting'}</b>
                <span className="cal-block-sub" data-testid="cal-draft-time">
                  {shown.start} to {shown.end}
                </span>
                {!making?.moved && draft && (
                  <span
                    className="cal-resize"
                    aria-hidden
                    data-testid="cal-draft-resize"
                    onPointerDown={(e) => startAdjust(e, 'resize')}
                    onPointerMove={moveAdjust}
                    onPointerUp={endAdjust}
                    onClick={(e) => e.stopPropagation()}
                  />
                )}
              </div>
            )}
          </div>
        ))}
        {drag?.moved && <DragGhost drag={drag} days={days} tz={tz} top0={top0} />}
        {empty && (
          <p className="cal-empty" data-testid="cal-empty">
            {empty}
          </p>
        )}
      </div>
    </div>
  );
}

/** Where the dragged meeting would go, with its new time. */
function DragGhost({ drag, days, tz, top0 }: { drag: Drag; days: string[]; tz: string; top0: number }) {
  const seg = drag.seg;
  const day = drag.day + drag.dDay;
  const top = drag.mode === 'move' ? seg.top + drag.dMin : seg.top;
  const bottom = Math.max(top + SNAP, drag.mode === 'move' ? seg.bottom + drag.dMin : seg.bottom + drag.dMin);
  const start = Date.parse(seg.m.startsAt);
  const a = instantToZoned(start, tz);
  // As endDrag saves it: a move keeps the length; a resize puts the end on a 15-minute step.
  const moved = Math.round((a.minutes + drag.dMin) / SNAP) * SNAP;
  const startLabel = drag.mode === 'move' ? timeOf(moved) : a.time;
  const endLabel = drag.mode === 'move' ? timeOf(moved + Math.round((Date.parse(seg.m.endsAt) - start) / MINUTE)) : timeOf(Math.round(bottom / SNAP) * SNAP);
  return (
    <div
      className={`cal-block cal-ghost is-${meetingKind(seg.m)}`}
      aria-hidden
      data-testid="cal-ghost"
      style={{
        top: (top - top0) * PX,
        height: (bottom - top) * PX - 4,
        left: `calc(56px + (100% - 56px) * ${day} / ${days.length} + 4px)`,
        width: `calc((100% - 56px) / ${days.length} - 8px)`,
      }}
    >
      <b className="cal-block-title">{seg.m.title}</b>
      <span className="cal-block-sub">
        {startLabel} to {endLabel}
      </span>
    </div>
  );
}
