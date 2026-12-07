import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { paths } from '../../lib/paths';
import { type ApiCalendar, TIME_OFF_TYPE_LABEL, timeOffApi, type TimeOffType } from '../../lib/timeOffApi';
import { useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';

// Time off → Timeline, the team calendar (moved as it was from timeoff/Approvals.tsx in CD-576; its redesign is CD-578).

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const shiftMonth = (month: string, by: number) => {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};
const LEGEND: { type: TimeOffType | 'sick_leave'; label: string }[] = [
  { type: 'vacation', label: 'Vacation' },
  { type: 'paid_leave', label: 'Paid leave' },
  { type: 'unpaid_leave', label: 'Unpaid leave' },
  { type: 'other_absence', label: 'Other absence' },
  { type: 'sick_leave', label: 'Sick leave' },
];
const cellLabel = (type: TimeOffType | 'sick_leave') => (type === 'sick_leave' ? 'Sick leave' : TIME_OFF_TYPE_LABEL[type]);

/**
 * The team calendar (CD-166, spec 9.5): a month, employees as rows and days as columns, weekends
 * and holidays shaded, a cell per absence (pending hatched lighter). Managers see their reports,
 * Admins everyone with unit and manager filters, employees themselves.
 */
export function CalendarTab({ month, onMonth }: { month: string; onMonth: (m: string) => void }) {
  const { s, session, employeeCard } = useStore();
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const [unitId, setUnitId] = useState('');
  const [managerId, setManagerId] = useState('');
  const { data, error } = useProjectsRead<ApiCalendar>(true, () => timeOffApi.calendar(month, { unitId: unitId || undefined, managerId: managerId || undefined }), `timeoff:calendar:${month}:${unitId}:${managerId}`, 'timeOffRev');
  const orgRev = s.orgRev;
  useEffect(() => {
    if (admin) void employeeCard.ensurePickers();
  }, [admin, employeeCard, orgRev]);
  if (error) return <EmptyState title="The calendar could not be loaded" text={error} />;
  const title = `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
  const daysInMonth = data ? Number(data.to.slice(8, 10)) : 0;
  const dates = Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const holidays = new Map((data?.holidays ?? []).map((h) => [h.date, h.name]));
  const byCell = new Map((data?.cells ?? []).map((c) => [`${c.employeeId}:${c.date}`, c]));
  const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const units = s.peoplePickers?.units ?? [];
  const managers = (s.peoplePickers?.employees ?? []).filter((e) => e.status !== 'inactive');
  return (
    <div className="bal-page" data-testid="calendar-tab">
      <div className="bal-filters">
        <button type="button" className="btn-plain" style={{ padding: '7px 10px' }} aria-label="Previous month" onClick={() => onMonth(shiftMonth(month, -1))}>
          ←
        </button>
        <span style={{ fontSize: 15, fontWeight: 600, minWidth: 140, textAlign: 'center' }} data-testid="calendar-month">
          {title}
        </span>
        <button type="button" className="btn-plain" style={{ padding: '7px 10px' }} aria-label="Next month" onClick={() => onMonth(shiftMonth(month, 1))}>
          →
        </button>
        {admin && (
          <>
            <select className="form-input" value={unitId} onChange={(e) => setUnitId(e.target.value)} aria-label="Unit">
              <option value="">All units</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <select className="form-input" value={managerId} onChange={(e) => setManagerId(e.target.value)} aria-label="Manager">
              <option value="">All managers</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      {!data ? (
        <div className="ts-help">Loading</div>
      ) : data.employees.length === 0 ? (
        <span className="emp-note">Nobody to show.</span>
      ) : (
        <div className="cal-wrap">
          <table className="cal-table">
            <thead>
              <tr>
                <th className="cal-name">Employee</th>
                {dates.map((date) => (
                  <th key={date} className={weekday(date) >= 5 || holidays.has(date) ? 'cal-off' : undefined} title={holidays.get(date)}>
                    <span style={{ display: 'block', fontSize: 10 }}>{DAY_SHORT[weekday(date)]}</span>
                    {Number(date.slice(8, 10))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.employees.map((e) => (
                <tr key={e.id} data-testid="calendar-row">
                  <td className="cal-name">
                    <Link to={paths.employee(e.id)} style={{ color: 'var(--ink)', fontWeight: 500 }}>
                      {e.fullName}
                    </Link>
                    {e.unitName && <span className="emp-note"> · {e.unitName}</span>}
                  </td>
                  {dates.map((date) => {
                    const cell = byCell.get(`${e.id}:${date}`);
                    const off = weekday(date) >= 5;
                    const holiday = holidays.get(date);
                    return (
                      <td key={date} className={holiday ? 'cal-holiday' : off ? 'cal-off' : undefined} title={cell ? `${cellLabel(cell.type)}${cell.status === 'pending' ? (cell.type === 'sick_leave' ? ' (not confirmed yet)' : ' (pending)') : ''}` : holiday}>
                        {cell && <span className="cal-day" data-type={cell.type} data-status={cell.status} aria-label={`${e.fullName}: ${cellLabel(cell.type)}${cell.status === 'pending' ? (cell.type === 'sick_leave' ? ', not confirmed yet' : ', pending') : ''}`} />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="cal-legend">
        {LEGEND.map((l) => (
          <span key={l.type}>
            <span className="cal-day" data-type={l.type} />
            {l.label}
          </span>
        ))}
        <span>
          <span className="cal-day" data-type="vacation" data-status="pending" />
          Pending
        </span>
        <span>
          <span className="cal-day cal-off" style={{ border: '1px solid var(--border)', boxSizing: 'border-box' }} />
          Weekend
        </span>
        <span>
          <span className="cal-day cal-holiday" style={{ border: '1px solid var(--border)', boxSizing: 'border-box' }} />
          Holiday
        </span>
      </div>
    </div>
  );
}
