import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../../lib/paths';
import { useStore } from '../../store/store';
import { Tag } from '../timesheet/tags';
import { Card, dateLabel, Row } from './parts';

/** "10 Oct 2026, 11:34" on the workspace's clock: the same form as the deadline next to it (CD-336). */
function instantLabel(iso: string, timeZone: string | undefined): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${dateLabel(`${parts.year}-${parts.month}-${parts.day}`)}, ${parts.hour}:${parts.minute}`;
}

/**
 * The read-only CD-161 card (glass since CD-589, board HRM-Person); server permissions decide whether
 * it is visible. Nothing is shown until the server answered, so someone who may not see it (a peer)
 * never gets a loading box; a re-read keeps the figures on screen (store/employeeCard.ts).
 */
export function TimesheetSection({ id }: { id: string }) {
  const { s, employeeCard } = useStore();
  useEffect(() => {
    void employeeCard.loadMyEmployeeId();
  }, [employeeCard]);
  useEffect(() => {
    void employeeCard.timesheetSummary(id);
  }, [id, s.timesheetRev, s.peopleRev, employeeCard]);
  const result = s.employeeTimesheets[id];
  if (!result || result.status === 'loading' || result.status === 'hidden') return null;
  const summary = result.status === 'ready' ? result.summary : undefined;
  const own = s.myEmployeeId === id;
  return (
    <Card
      title="Timesheet"
      testId="employee-timesheet"
      aside={
        summary?.applicable && (
          <span className="emr-aside">
            <span className="emr-sub">
              {dateLabel(summary.from)} to {dateLabel(summary.through)}
            </span>
            {own && (
              <Link className="emr-link" to={paths.timesheet(summary.lastWeek.weekStart)}>
                Open timesheet
              </Link>
            )}
          </span>
        )
      }
    >
      {!summary ? (
        <p className="emr-cnote" role="alert">
          Timesheet summary could not be loaded.
        </p>
      ) : !summary.applicable ? (
        <p className="emr-cnote">Not applicable: timesheet not required.</p>
      ) : (
        <>
          <div className="emr-figs two">
            <span className="emr-fig">
              <span>Late (12 months)</span>
              <b>{summary.lateCount}</b>
              <i>{summary.autoSubmittedCount} auto-submitted</i>
            </span>
            <span className="emr-fig">
              <span>Weeks with returned days</span>
              <b>{summary.returnedWeekCount}</b>
              <i>Last 12 months</i>
            </span>
          </div>
          <div className="emr-kvs">
            <Row label="Last week">
              {summary.lastWeek.statusLabel}
              {summary.lastWeek.late ? ', late' : ''}
            </Row>
          </div>
          <p className="emr-subh">Recent late weeks</p>
          {summary.recent.length === 0 ? (
            <p className="emr-cnote">No late submissions in the last 12 months.</p>
          ) : (
            summary.recent.map((week) => (
              <div key={week.weekStart} className="emr-rowl">
                <span className="emr-ct2">
                  <b>{week.label}</b>
                  <span className="emr-sub">
                    Deadline {dateLabel(week.deadline.date)}, {week.deadline.time}
                    {week.firstSubmittedAt ? `. First submitted ${instantLabel(week.firstSubmittedAt, s.workspace?.timezone)}` : ''}
                  </span>
                </span>
                <span className="emr-tags">
                  <Tag tone="grey">{week.detail}</Tag>
                  {week.onBehalf && <Tag tone="grey">Entered on behalf</Tag>}
                </span>
              </div>
            ))
          )}
          {/* Enter time on behalf (CD-317) is hidden since 8 Dec (Aleksandar): it comes back later. The route stays.
          {admin && !own && <Link to={paths.timesheet(summary.lastWeek.weekStart, id)} data-testid="emp-enter-on-behalf">Enter time on behalf</Link>} */}
          <p className="emr-cnote emr-cnote-line">Visible to the employee, their managers and Admins. The count cannot be edited.</p>
        </>
      )}
    </Card>
  );
}
