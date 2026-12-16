import { useState } from 'react';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { DateRangePicker } from '../components/DateRangePicker';
import { EmptyState } from '../components/EmptyState';
import { Screen } from '../components/Layout';
import { paths } from '../lib/paths';
import { addDays, type ApiStatusRow } from '../lib/timesheetApi';
import { initialsOf } from '../store/selectors';
import { useStore } from '../store/store';
import { useTeamStatus } from '../store/timesheet';
import { chipOptions, longDate, readStatus, scopedRows, shownRows, STATUS_VALUE_LABEL, type StatusFilter, statusFilterChanged, statusGroups, statusOptions, statusValue, type StatusValue, teamCell, tileCounts } from '../store/teamStatusView';
import { Switch } from './settings/parts';
import { ValueChip } from './timeoff/parts';
import { Tag, type TagTone } from './timesheet/tags';

type Param = 'date' | 'department' | 'team' | 'manager' | 'status' | 'q' | 'all' | 'group';

const TONE: Record<StatusValue, TagTone> = { working: 'green', time_off: 'amber', public_holiday: 'grey', non_working: 'grey', not_employed: 'grey' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "17 Sep 2026", for the date field's limits. */
const dayText = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const chevron = (d: string) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

/**
 * Employees → Today's status (CD-591, boards HRM-Status and HRM-Status-Phone; CD-162 before): who is
 * working on a day and who is away, for managers (their direct and indirect reports), Admins and the
 * owner (everyone). The day row, two tiles (Working and Time off, each "of N"; a click filters), the
 * CRM chips with Group by department on the right (Show former and future employees is a switch in the Status
 * chip), then the glass table grouped by department. Below 600 px one block per
 * person. The day and the filters stay in the address. Sick leave is Time off; business trips are not
 * shown. The rules are in store/teamStatusView.ts, the Details wording in the backend (team-status.ts).
 */
export function TeamStatus() {
  const { s } = useStore();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') ?? undefined;
  const { data, error } = useTeamStatus(true, date);
  const all = params.get('all') === '1';
  // The search keeps its own text: the address follows a moment later, and reading it back would drop fast typing.
  const [q, setQ] = useState(() => params.get('q') ?? '');
  // The page's own changes replace the address. A push or a pop (the sidebar's "Today's status", Back) comes from
  // outside: the search then reads the address again, so it clears with the chips (CD-591 review).
  const location = useLocation();
  const navigation = useNavigationType();
  const [seenKey, setSeenKey] = useState(location.key);
  if (seenKey !== location.key) {
    setSeenKey(location.key);
    if (navigation !== 'REPLACE') setQ(params.get('q') ?? '');
  }
  const f: StatusFilter = {
    q,
    department: params.get('department'),
    team: params.get('team'),
    manager: params.get('manager'),
    status: readStatus(params.get('status'), all),
    all,
    grouped: params.get('group') !== 'none',
  };
  const go = (next: Partial<Record<Param, string | null>>) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
        else p.delete(k);
        return p;
      },
      { replace: true },
    );
  const search = (text: string) => {
    setQ(text);
    go({ q: text || null });
  };
  const clear = () => {
    setQ('');
    go({ q: null, department: null, team: null, manager: null, status: null, all: null, group: null });
  };

  if (!data) {
    return <Screen title="Today's status">{error ? <EmptyState title="Today's status could not be loaded" text={error} /> : <div className="ems-help">Loading</div>}</Screen>;
  }

  const rows = data.rows;
  // Everything but the Status filter: the tiles count these, so a tile and the table always agree.
  const scoped = scopedRows(rows, f);
  const tiles = tileCounts(scoped);
  const { departments, teams, managers } = chipOptions(rows, f.department);
  const groups = statusGroups(shownRows(scoped, f.status), departments, f.grouped);
  const updated = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: s.workspace?.timezone }).format(new Date(data.updatedAt));
  const toDay = (day: string) => go({ date: day === data.today ? null : day });
  const tile = (status: 'working' | 'time_off') => go({ status: f.status === status ? null : status });

  const tag = (r: ApiStatusRow) => {
    const v = statusValue(r.status);
    return (
      <Tag tone={TONE[v]} testId="tst-tag">
        {STATUS_VALUE_LABEL[v]}
      </Tag>
    );
  };
  const details = (r: ApiStatusRow) =>
    r.detail || r.note ? (
      <span className="ems-detail">
        {r.detail && <span>{r.detail}</span>}
        {r.note && <span className="ems-sub">{r.note}</span>}
      </span>
    ) : (
      <span className="ems-muted">-</span>
    );
  const face = (r: ApiStatusRow) => (
    <span className="emg-face" aria-hidden="true">
      {initialsOf(r.name)}
    </span>
  );
  const name = (r: ApiStatusRow) => (
    <Link to={paths.employee(r.id)} className="ems-name" data-testid="tst-name">
      {r.name}
    </Link>
  );

  return (
    <Screen title="Today's status">
      <div className="ems-page" data-testid="team-status">
        <div className="ems-day">
          <button type="button" className="gs-btn ems-arrow" aria-label="Previous day" data-testid="tst-prev" disabled={data.date <= data.minDate} onClick={() => toDay(addDays(data.date, -1))}>
            {chevron('M15 6l-6 6 6 6')}
          </button>
          <button type="button" className="gs-btn small" data-testid="tst-today" disabled={data.date === data.today} onClick={() => go({ date: null })}>
            Today
          </button>
          <button type="button" className="gs-btn ems-arrow" aria-label="Next day" data-testid="tst-next" disabled={data.date >= data.maxDate} onClick={() => toDay(addDays(data.date, 1))}>
            {chevron('M9 6l6 6-6 6')}
          </button>
          <div className="ems-date">
            <DateRangePicker
              glass
              single
              label="Day"
              testId="tst-date"
              display={(r) => longDate(r.from)}
              value={{ from: data.date, to: data.date }}
              month={data.date.slice(0, 7)}
              placeholder="dd.mm.yyyy"
              disabledDates={(d) => (d < data.minDate || d > data.maxDate ? `Today's status shows ${dayText(data.minDate)} to ${dayText(data.maxDate)}` : null)}
              disabledMessage={`Pick a day from ${dayText(data.minDate)} to ${dayText(data.maxDate)}.`}
              onChange={(r) => r.from !== data.date && toDay(r.from)}
            />
          </div>
          <span className="ems-spacer" />
          <span className="ems-updated" data-testid="tst-updated">
            Updated {updated}
          </span>
        </div>

        <div className="ems-tiles" data-testid="tst-counters">
          <button type="button" className="gs-glass ems-tile" aria-pressed={f.status === 'working'} onClick={() => tile('working')} data-testid="tst-count-working">
            <span className="ems-tile-cap">
              <span className="ems-dot working" aria-hidden />
              Working
            </span>
            <span className="ems-tile-fig">
              <b data-testid="tst-count">{tiles.working}</b>
              <span className="ems-sub">of {tiles.of} {tiles.of === 1 ? 'person' : 'people'}</span>
            </span>
          </button>
          <button type="button" className="gs-glass ems-tile" aria-pressed={f.status === 'time_off'} onClick={() => tile('time_off')} data-testid="tst-count-time_off">
            <span className="ems-tile-cap">
              <span className="ems-dot off" aria-hidden />
              Time off
            </span>
            <span className="ems-tile-fig">
              <b data-testid="tst-count">{tiles.timeOff}</b>
              <span className="ems-sub">of {tiles.of} {tiles.of === 1 ? 'person' : 'people'}</span>
            </span>
            <span className="ems-sub ems-tile-line">Vacation, sick leave and other time off</span>
          </button>
        </div>

        <div className="ems-bar">
          <label className="ems-search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input type="search" placeholder="Search by name" aria-label="Search by name" value={q} onChange={(e) => search(e.target.value)} data-testid="tst-search" />
          </label>
          <ValueChip id="department" label="Department" allLabel="Any" search value={f.department} options={departments.map((d) => ({ value: d.id, label: d.name }))} onPick={(v) => go({ department: v, team: null })} />
          <ValueChip id="team" label="Team" allLabel="Any" search value={f.team} options={teams.map((t) => ({ value: t.id, label: t.name }))} onPick={(v) => go({ team: v })} />
          <ValueChip id="manager" label="Manager" allLabel="Any" search value={f.manager} options={managers.map((m) => ({ value: m.id, label: m.name }))} onPick={(v) => go({ manager: v })} />
          <ValueChip
            id="status"
            label="Status"
            allLabel={f.all ? 'Everyone' : 'Any'}
            active={f.all}
            value={f.status}
            options={statusOptions(f.all).map((v) => ({ value: v, label: STATUS_VALUE_LABEL[v] }))}
            onPick={(v) => go({ status: v })}
            foot={
              <label className="ems-pop-switch">
                Show former and future employees
                <Switch on={f.all} label="Show former and future employees" testId="tst-all" onChange={(on) => go({ all: on ? '1' : null, status: !on && f.status === 'not_employed' ? null : f.status })} />
              </label>
            }
          />
          {statusFilterChanged(f) && (
            <button type="button" className="fr-clear" data-testid="filter-clear" onClick={clear}>
              Clear
            </button>
          )}
          <span className="ems-spacer" />
          <label className="ems-switch">
            <Switch on={f.grouped} label="Group by department" testId="tst-group" onChange={(on) => go({ group: on ? null : 'none' })} />
            Group by department
          </label>
        </div>

        <div className="gs-glass ems-card" data-testid="tst-list">
          {!groups.length ? (
            <div className="emt-empty" data-testid="filter-empty">
              {statusFilterChanged(f) ? (
                <>
                  <b>Nobody matches these filters.</b>
                  <button type="button" className="gs-btn small" onClick={clear}>
                    Clear filters
                  </button>
                </>
              ) : (
                <b>Nobody to show on this day.</b>
              )}
            </div>
          ) : (
            <>
              <table className="emt-table ems-table" data-testid="tst-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Team</th>
                    <th>Status</th>
                    <th>Details</th>
                  </tr>
                </thead>
                {groups.map((g) => (
                  <tbody key={g.id} data-testid={`tst-group-${g.id}`}>
                    {g.name && (
                      <tr className="ems-grp">
                        <td colSpan={4}>{g.name}</td>
                      </tr>
                    )}
                    {g.rows.map((r) => (
                      <tr key={r.id} data-testid={`tst-row-${r.id}`} data-status={statusValue(r.status)}>
                        <td>
                          <span className="emt-person">
                            {face(r)}
                            {name(r)}
                          </span>
                        </td>
                        <td>{teamCell(r, f.grouped)}</td>
                        <td>{tag(r)}</td>
                        <td>{details(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
              <div className="ems-list" data-testid="tst-blocks">
                {groups.map((g) => (
                  <div key={g.id}>
                    {g.name && <div className="ems-grp">{g.name}</div>}
                    {g.rows.map((r) => (
                      <div key={r.id} className="ems-prow" data-testid={`tst-block-${r.id}`} data-status={statusValue(r.status)}>
                        {face(r)}
                        <span className="ems-prow-text">
                          {name(r)}
                          {r.detail && <span className="ems-sub">{r.detail}</span>}
                          {r.note && <span className="ems-sub">{r.note}</span>}
                        </span>
                        {tag(r)}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <p className="ems-note">Working means expected at work; it does not prove presence. Managers see their direct and indirect reports; Admins see everyone. Sick leave never shows its type.</p>
      </div>
    </Screen>
  );
}
