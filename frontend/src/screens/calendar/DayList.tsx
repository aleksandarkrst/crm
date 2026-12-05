import { useMemo } from 'react';
import type { ApiMeeting } from '../../lib/api';
import { instantToZoned, todayIn, weekdayOf, zonedToInstant } from '../../store/time';
import { bucketByDay } from './layout';
import { meetingKind, whereWho } from './parts';

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * The week on a phone (CD-130, glass in CD-540): the days as a list, each meeting coloured as on
 * the grid. "New meeting" on a day opens the dialog at 09:00.
 */
export function DayList({ days, meetings, tz, onOpen, onCreate, empty }: { days: string[]; meetings: ApiMeeting[]; tz: string; onOpen: (id: string) => void; onCreate: (startIso: string) => void; empty?: string | null }) {
  const byDay = useMemo(() => bucketByDay(days, meetings, tz), [days, meetings, tz]);
  const today = todayIn(tz);
  return (
    <div className="gs-glass cl-card cal-list" data-testid="day-list">
      {empty && <p className="cal-list-empty">{empty}</p>}
      {days.map((d) => {
        const list = byDay.get(d) ?? [];
        if (empty) return null;
        return (
          <section key={d} className="cal-list-day" data-day={d}>
            <div className={d === today ? 'cal-list-head today' : 'cal-list-head'}>
              <span>
                <b>{Number(d.slice(8))}</b>
                {WEEKDAY[weekdayOf(d)]}
              </span>
              <button type="button" className="gs-x plain" aria-label={`New meeting on ${WEEKDAY[weekdayOf(d)]} ${Number(d.slice(8))}`} onClick={() => onCreate(new Date(zonedToInstant(d, 9 * 60, tz)).toISOString())}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            </div>
            {list.map((m) => {
              const a = instantToZoned(m.startsAt, tz);
              const b = instantToZoned(m.endsAt, tz);
              return (
                <button key={m.id} type="button" className={`cal-list-item is-${meetingKind(m)}${m.status === 'cancelled' ? ' is-cancelled' : ''}`} data-meeting-id={m.id} onClick={() => onOpen(m.id)}>
                  <span className="cal-list-time">
                    {a.date === d ? a.time : '…'} to {b.date === d ? b.time : '…'}
                  </span>
                  <span className="cal-list-main">
                    <b className="cal-block-title">{m.title}</b>
                    <span className="cal-block-sub">{whereWho(m)}</span>
                  </span>
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
