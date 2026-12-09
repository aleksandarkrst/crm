import { type CSSProperties, type UIEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../../lib/paths';
import { type ApiCalendar, timeOffApi } from '../../lib/timeOffApi';
import { useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import type { FilterValue } from '../../store/filters';
import { usePageFilters } from '../../store/usePageFilters';
import { type AbsenceSpan, absenceBars, absenceLines, isWeekend, kindName, monthDates, monthTitle, personLine, shiftMonth, TIMELINE_KINDS, type TimelineBar, type TimelineKind, weekdayShort } from '../../store/timeOffTimeline';
import { useTimeOffNames, ValueChip } from './parts';
import '../../styles/timeoff-timeline.css';

type Cell = ApiCalendar['cells'][number];

/** An absence's real first and last day by its key ("request:id", "sick:id"); null when it can't be read. */
async function spanOf(key: string): Promise<[string, AbsenceSpan] | null> {
  const [kind, id] = key.split(':') as [string, string];
  try {
    const r = kind === 'sick' ? await timeOffApi.sickLeave.get(id) : await timeOffApi.requests.get(id);
    return [key, { first: r.startDate, last: r.endDate ?? null }];
  } catch {
    return null;
  }
}

/** The remembered chips: `unit` and `manager`, one id each in `vals`, or none for All. */
const TIMELINE_FILTERS: FilterValue = { order: ['unit', 'manager'], f: {} };

/** True at 600 px and below (board TO-Timeline-Phone): one strip per person instead of the table. */
function usePhone(): boolean {
  const query = '(max-width: 600px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

const Chevron = ({ d }: { d: string }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

/** A legend swatch: a small rounded square, solid in its kind's colour or hatched (`tot-ab`). */
const Square = ({ kind, pending }: { kind: TimelineKind; pending: boolean }) => <span className="tot-ab" data-kind={kind} data-status={pending ? 'pending' : 'approved'} aria-hidden />;

/** An absence's bar (Aleksandar, 8 Dec): `data-*` for the kind, the status, its first day and span; square ends at the month's edges. */
const barProps = (b: TimelineBar, dates: string[]) => ({
  className: 'tot-abar' + (b.openStart ? ' open-start' : '') + (b.openEnd ? ' open-end' : ''),
  'data-kind': b.kind,
  'data-status': b.pending ? 'pending' : 'approved',
  'data-start': dates[b.start],
  'data-span': b.span,
  title: b.label,
});

/**
 * Time off → Timeline (CD-578, boards TO-Timeline and TO-Timeline-Phone; the team calendar of CD-166
 * before): who is away when, for one month. ‹ › and the month, the Unit and Manager chips for Admins,
 * then a glass card with one row per person and one column per day: weekends and holidays shaded, each
 * absence one bar from its first to its last day in its kind's colour (Vacation teal, Paid time off light teal,
 * Unpaid time off amber with Other absence, Sick leave slate), pending ones hatched; the legend under it. Managers see
 * their reports and themselves, members themselves (the API decides). At 600 px and below each person
 * is a block: the unit and their absences in words, and a strip of the month's days.
 */
export function CalendarTab({ month, onMonth }: { month: string; onMonth: (m: string) => void }) {
  const { s, session, employeeCard } = useStore();
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const names = useTimeOffNames();
  const phone = usePhone();
  // The Unit and Manager chips are remembered per person and workspace in this browser (Aleksandar, 8 Dec), as the
  // CRM list pages and Work orders keep theirs. A saved unit or manager that no longer exists counts as All.
  const [saved, save] = usePageFilters('timeoff-timeline', TIMELINE_FILTERS);
  const pickers = s.peoplePickers;
  const kept = (id: string | undefined, known: { id: string }[] | undefined) => (id && (!known || known.some((x) => x.id === id)) ? id : null);
  const unitId = admin ? kept(saved.f.unit?.vals?.[0], pickers?.units) : null;
  const managerId = admin ? kept(saved.f.manager?.vals?.[0], pickers?.employees.filter((e) => e.status !== 'inactive')) : null;
  const pick = (field: 'unit' | 'manager') => (v: string | null) => save({ ...saved, f: { ...saved.f, [field]: { vals: v ? [v] : [] } } });
  // Which view the days were scrolled in (month and chips): a new month or filter starts unscrolled, without the edge shadow.
  const view = `${month}:${unitId ?? ''}:${managerId ?? ''}`;
  const [scrolledIn, setScrolledIn] = useState<string | null>(null);
  const scrolled = scrolledIn === view;
  const { data, error } = useProjectsRead<ApiCalendar>(
    true,
    () => timeOffApi.calendar(month, { unitId: unitId ?? undefined, managerId: managerId ?? undefined }),
    `timeoff:calendar:${month}:${unitId ?? ''}:${managerId ?? ''}`,
    'timeOffRev',
  );
  // The months either side, so an absence that goes on past the month's edge runs to it, square there (cached as one moves).
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const filters = { unitId: unitId ?? undefined, managerId: managerId ?? undefined };
  const beforeRead = useProjectsRead<ApiCalendar>(true, () => timeOffApi.calendar(prev, filters), `timeoff:calendar:${prev}:${unitId ?? ''}:${managerId ?? ''}`, 'timeOffRev').data;
  const afterRead = useProjectsRead<ApiCalendar>(true, () => timeOffApi.calendar(next, filters), `timeoff:calendar:${next}:${unitId ?? ''}:${managerId ?? ''}`, 'timeOffRev').data;
  // A read keeps its last answer until the next lands (or for good, if it fails): only a neighbour's own month counts.
  const before = beforeRead?.month === prev ? beforeRead : null;
  const after = afterRead?.month === next ? afterRead : null;
  const orgRev = s.orgRev;
  useEffect(() => {
    if (admin) void employeeCard.ensurePickers();
  }, [admin, employeeCard, orgRev]);

  // The days come from the month in the URL; the API's `to` agrees with them.
  const dates = data && data.month === month ? monthDates(month) : [];
  const holidays = new Map((data?.holidays ?? []).map((h) => [h.date, h.name]));
  const holidaySet = new Set(holidays.keys());
  const cellsOf = (employeeId: string, from: ApiCalendar | null | undefined = data) => (from?.cells ?? []).filter((c): c is Cell => c.employeeId === employeeId);
  const aroundOf = (employeeId: string) => [...cellsOf(employeeId, before), ...cellsOf(employeeId, after)];
  // The absences that cross the month's edge can run past the months either side (a long unpaid leave, a sick leave of
  // months): their real first and last day come from the request or the sick leave itself, for the labels.
  const crossing = (data && data.month === month ? data.employees : [])
    .flatMap((e) => absenceBars(cellsOf(e.id), month, aroundOf(e.id), names))
    .filter((b) => b.openStart || b.openEnd)
    .map((b) => b.key);
  const wanted = [...new Set(crossing)].sort();
  const spansRead = useProjectsRead<[string, AbsenceSpan][]>(wanted.length > 0, () => Promise.all(wanted.map(spanOf)).then((r) => r.filter((x): x is [string, AbsenceSpan] => !!x)), `timeoff:spans:${wanted.join(',')}`, 'timeOffRev').data;
  const spans = new Map((spansRead ?? []).filter(([k]) => wanted.includes(k)));
  const barsOf = (employeeId: string) => absenceBars(cellsOf(employeeId), month, aroundOf(employeeId), names, spans);
  const units = (s.peoplePickers?.units ?? []).map((u) => ({ value: u.id, label: u.name }));
  const managers = (s.peoplePickers?.employees ?? []).filter((e) => e.status !== 'inactive').map((e) => ({ value: e.id, label: e.fullName }));
  const shade = (date: string) => (holidays.has(date) ? 'hol' : isWeekend(date) ? 'off' : undefined);
  const onScroll = (e: UIEvent<HTMLDivElement>) => setScrolledIn(e.currentTarget.scrollLeft > 0 ? view : null);
  // No legend without rows ("Nobody to show.") or when the month could not be loaded; it stays while a month loads.
  const nobody = !!error || (!!data && data.month === month && data.employees.length === 0);

  const body = () => {
    if (error)
      return (
        <div className="tog-problem">
          <h2>The calendar could not be loaded</h2>
          <p>{error}</p>
        </div>
      );
    if (!data || data.month !== month) return <p className="tot-empty">Loading</p>;
    if (data.employees.length === 0)
      return (
        <p className="tot-empty" data-testid="calendar-empty">
          Nobody to show.
        </p>
      );
    if (phone)
      return data.employees.map((e) => {
        const line = personLine(e.unitName, absenceLines(cellsOf(e.id), month, holidaySet, names));
        return (
          <div key={e.id} className="tot-person" data-testid="calendar-strip" data-id={e.id}>
            <span className="tog-cell2">
              <Link to={paths.employee(e.id)} className="tot-name">
                {e.fullName}
              </Link>
              {line && <span className="tot-line">{line}</span>}
            </span>
            <span className="tot-strip" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }} aria-hidden>
              {dates.map((date, i) => (
                <i key={date} className={shade(date)} style={{ gridColumn: i + 1 }} />
              ))}
              {barsOf(e.id).map((b) => (
                <b key={`${b.key}:${b.start}`} {...barProps(b, dates)} style={{ gridColumn: `${b.start + 1} / span ${b.span}` }} />
              ))}
            </span>
          </div>
        );
      });
    return (
      <div className={'tot-scroll' + (scrolled ? ' scrolled' : '')} onScroll={onScroll}>
        <table className="tot-table" data-testid="calendar-table" style={{ '--tot-days': dates.length } as CSSProperties}>
          <thead>
            <tr>
              <th className="tot-nm">Employee</th>
              {dates.map((date) => (
                <th key={date} className={shade(date)} title={holidays.get(date)} data-date={date}>
                  <span>{weekdayShort(date)}</span>
                  {Number(date.slice(8, 10))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.employees.map((e) => {
              const bars = new Map(barsOf(e.id).map((b) => [b.start, b]));
              return (
                <tr key={e.id} data-testid="calendar-row" data-id={e.id}>
                  <td className="tot-nm">
                    <span className="tot-nm-in" title={e.unitName ? `${e.fullName}, ${e.unitName}` : e.fullName}>
                      <Link to={paths.employee(e.id)} className="tot-name">
                        {e.fullName}
                      </Link>
                      {e.unitName && <span className="tot-unit">, {e.unitName}</span>}
                    </span>
                  </td>
                  {dates.map((date, i) => {
                    const bar = bars.get(i);
                    return (
                      <td key={date} className={[shade(date), bar && 'has-bar'].filter(Boolean).join(' ') || undefined} title={holidays.get(date)} data-date={date}>
                        {bar && <span {...barProps(bar, dates)} role="img" aria-label={`${e.fullName}: ${bar.label}`} style={{ '--span': bar.span } as CSSProperties} />}
                      </td>
                  );
                })}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="tog-page tot-page" data-testid="calendar-tab">
      <div className="tog-bar tot-bar">
        <span className="tot-month">
          <button type="button" className="gs-iconb tot-arrow" aria-label="Previous month" data-testid="calendar-prev" onClick={() => onMonth(shiftMonth(month, -1))}>
            <Chevron d="M15 6l-6 6 6 6" />
          </button>
          <button type="button" className="gs-iconb tot-arrow" aria-label="Next month" data-testid="calendar-next" onClick={() => onMonth(shiftMonth(month, 1))}>
            <Chevron d="M9 6l6 6-6 6" />
          </button>
          <b data-testid="calendar-month">{monthTitle(month)}</b>
        </span>
        {admin && (
          <span className="tot-chips">
            <ValueChip id="unit" label="Unit" allLabel="All" value={unitId} options={units} onPick={pick('unit')} />
            <ValueChip id="manager" label="Manager" allLabel="All" value={managerId} options={managers} onPick={pick('manager')} />
          </span>
        )}
      </div>

      <section className={'gs-glass tog-card tot-card' + (phone ? ' tot-phone' : '')} data-testid="calendar-card">
        {body()}
      </section>

      {!nobody && (
        <div className="tot-legend" data-testid="calendar-legend">
          {TIMELINE_KINDS.map((k) => (
            <span key={k} data-kind={k}>
              <Square kind={k} pending={false} />
              {kindName(k, names)}
            </span>
          ))}
          <span>
            <Square kind="vacation" pending />
            Pending
          </span>
          <span>
            <i className="tot-key off" aria-hidden />
            Weekend
          </span>
          <span>
            <i className="tot-key hol" aria-hidden />
            Holiday
          </span>
        </div>
      )}
    </div>
  );
}
