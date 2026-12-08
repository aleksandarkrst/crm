import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { FilterEmpty, FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { paths } from '../lib/paths';
import { addDays, type ApiApprovalRow, type ApiApprovals, approvalsApi, dayLabel, shortHours } from '../lib/timesheetApi';
import { approvalFields, approvalFilterSet, approveLabel, approveTexts, normalizeApprovalFilter, phoneWeekLabel, rowActions, weekTagLabel } from '../store/approvalList';
import { applyFilters, clearAll, type FilterValue } from '../store/filters';
import { projectError } from '../store/projects';
import { useStore } from '../store/store';
import { useApprovals } from '../store/timesheet';
import { usePageFilters } from '../store/usePageFilters';
import { DaySquares } from './approvals/parts';
import { RejectDialog } from './approvals/RejectDialog';
import { RowMenu } from './settings/parts';
import { askTimesheetConfirm, TimesheetConfirmHost } from './timesheet/confirm';
import { Tag, WEEK_TONE } from './timesheet/tags';
import '../styles/approvals.css';

/** Phones (≤600 px, board AP-Phone): each person is a card. */
const PHONE = '(max-width: 600px)';
function usePhoneCards(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE);
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

function Arrow({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'left' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
    </svg>
  );
}

/** The week's status tag, then Late, Auto-submitted, Resubmitted and Entered on behalf when they apply (tones from CD-571). */
function StatusTags({ r }: { r: ApiApprovalRow }) {
  return (
    <span className="tsg-apl-tags">
      <Tag tone={WEEK_TONE[r.status]} testId="ap-week-tag">
        {weekTagLabel(r.status, r.statusLabel)}
      </Tag>
      {r.late && <Tag tone="red">Late</Tag>}
      {r.autoSubmitted && <Tag tone="grey">Auto-submitted</Tag>}
      {r.resubmitted > 0 && <Tag tone="blue">Resubmitted</Tag>}
      {r.onBehalf && <Tag tone="grey">Entered on behalf</Tag>}
    </span>
  );
}

/**
 * Approvals (CD-157; redesigned in CD-572, boards AP-List, AP-Empty, AP-Phone): the people whose
 * timesheets the caller approves, for one week. One row: the week switch, the deadline and the
 * Status chip (Any, Not submitted, Late, Rejected, Waiting for me; one at a time, remembered). Then
 * a glass table, one row per person: name and job title, the status tags, a square per day, the
 * hours and a plain ⋯ (Aleksandar, 7 Dec: row actions live in a ⋯ menu) with Details, Approve and
 * Reject. The name and Details go to the person's Approval week, where days are approved or
 * rejected one by one. At phone width each person is a card with the ⋯ top right.
 */
export function Approvals() {
  const { s, flash } = useStore();
  const [params, setParams] = useSearchParams();
  const weekParam = params.get('week') ?? undefined;
  const { data, error, set, refused } = useApprovals(weekParam);
  const fields = useMemo(approvalFields, []);
  const [filters, saveFilters] = usePageFilters('approvals', clearAll(fields));
  const setFilters = (v: FilterValue) => saveFilters(normalizeApprovalFilter(v));
  const [rejecting, setRejecting] = useState<ApiApprovalRow | null>(null);
  const navigate = useNavigate();
  // One Approve at a time per person: from the confirm until the list is read again (review on #293).
  const approving = useRef(new Set<string>());
  const [, setApproving] = useState(0);
  const phone = usePhoneCards();
  const go = (monday: string | null) => setParams(monday ? { week: monday } : {});

  /** Asks in the Timesheet's shared glass confirm (CD-571: plain sheet, amber Approve), then approves and reloads the list. */
  const approve = async (a: ApiApprovals, r: ApiApprovalRow) => {
    const id = r.employee.id;
    if (approving.current.has(id)) return;
    const t = approveTexts(a.approvalMode, a.weekNumber, r.employee.name, r.waiting, shortHours(r.enteredMinutes, a.timeFormat));
    approving.current.add(id);
    setApproving((n) => n + 1);
    try {
      if (!(await askTimesheetConfirm({ title: t.title, text: t.text, confirmLabel: 'Approve' }))) return;
      await approvalsApi.approve(id, a.weekStart);
      set(await approvalsApi.list(weekParam));
      flash(t.done);
    } catch (err) {
      flash(projectError(err), 5000, true);
    } finally {
      approving.current.delete(id);
      setApproving((n) => n + 1);
    }
  };

  /** Whole week mode's Reject (the reject-week dialog, its comment required); the dialog shows a failure itself. */
  const reject = async (a: ApiApprovals, r: ApiApprovalRow, comment: string): Promise<string | null> => {
    try {
      await approvalsApi.return(r.employee.id, a.weekStart, comment);
      setRejecting(null);
      set(await approvalsApi.list(weekParam));
      flash(`Week ${a.weekNumber} rejected for ${r.employee.name}`);
      return null;
    } catch (err) {
      return projectError(err);
    }
  };

  // Approvals is for managers, Admins and the owner (CD-521): anyone else lands on their own Timesheet.
  if (refused) return <Navigate to={paths.timesheet()} replace />;
  if (!data) {
    return (
      <Screen title="Approvals">
        <section className="gs-glass tsg-apl-card">
          <div className="cl-empty">{error ? `Approvals could not be loaded: ${error}` : 'Loading'}</div>
        </section>
      </Screen>
    );
  }
  const a = data;
  const deadline = `${dayLabel(a.deadline.date)}, ${a.deadline.time}`;
  const timeZone = s.workspace?.timezone;
  const rows = applyFilters(a.rows, fields, filters, { today: a.thisWeek });
  const hours = (r: ApiApprovalRow) => `${shortHours(r.enteredMinutes, a.timeFormat)} of ${shortHours(r.expectedMinutes, a.timeFormat)} h`;
  const week = (r: ApiApprovalRow) => paths.approval(r.employee.id, a.weekStart);
  /**
   * The row's ⋯: Details always; Reject (red) when days wait for a caller with a right; Approve when, in
   * Whole week mode, the week can also be approved, and off while that person's Approve is running.
   * Day by day's Reject opens the week, where the days are picked.
   */
  const menu = (r: ApiApprovalRow) => {
    const can = rowActions(r, a.approvalMode);
    return (
      <RowMenu
        label={`Actions for ${r.employee.name}, week ${a.weekNumber}`}
        testId="ap-row-menu"
        buttonClass="tsg-apl-more"
        items={[
          { label: 'Details', testId: 'ap-details', onClick: () => navigate(week(r)) },
          ...(can.approve ? [{ label: approveLabel(a.approvalMode, r.waiting), testId: 'ap-approve', disabled: approving.current.has(r.employee.id), onClick: () => void approve(a, r) }] : []),
          ...(can.reject ? [{ label: 'Reject', danger: true, testId: 'ap-reject', onClick: () => (a.approvalMode === 'week' ? setRejecting(r) : navigate(week(r))) }] : []),
        ]}
      />
    );
  };
  const who = (r: ApiApprovalRow) => (
    <span className="tsg-apl-who">
      <Link to={week(r)} className="tsg-apl-name">
        {r.employee.name}
      </Link>
      {r.employee.jobTitle && <span className="tsg-apl-sub">{r.employee.jobTitle}</span>}
    </span>
  );
  const readOnly = (r: ApiApprovalRow) => !r.right && <span className="tsg-apl-readonly">Read only</span>;

  return (
    <Screen title="Approvals">
      <div className="tsg-apl">
        <div className={'tsg-apl-bar' + (approvalFilterSet(filters) ? ' set' : '')}>
          <span className="tsg-apl-week">
            <button type="button" className="tsg-apl-arrow" aria-label="Previous week" data-testid="ap-prev" onClick={() => go(addDays(a.weekStart, -7))}>
              <Arrow dir="left" />
            </button>
            {!phone && (
              <button type="button" className="gs-btn tsg-apl-btn" data-testid="ap-this-week" onClick={() => go(null)} disabled={!weekParam}>
                Latest due
              </button>
            )}
            <button type="button" className="tsg-apl-arrow" aria-label="Next week" data-testid="ap-next" onClick={() => go(addDays(a.weekStart, 7))} disabled={a.weekStart >= a.thisWeek}>
              <Arrow dir="right" />
            </button>
            <b className="tsg-apl-label" data-testid="ap-week-label">
              {phone ? phoneWeekLabel(a.label) : a.label}
            </b>
          </span>
          <span className="tsg-apl-due" data-testid="ap-deadline">
            {a.deadlinePassed ? `Deadline was ${deadline}` : `Due ${deadline}`}
          </span>
          {a.rows.length > 0 && (
            <span className="tsg-apl-filter">
              <FilterRow fields={fields} value={filters} onChange={setFilters} />
            </span>
          )}
        </div>

        {a.rows.length === 0 ? (
          <section className="gs-glass tsg-apl-card tsg-apl-empty" data-testid="ap-empty">
            <span className="tsg-apl-empty-tile" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 12l2 2 4-4M5 5h14v14H5z" />
              </svg>
            </span>
            <b>Nobody to approve for</b>
            <span className="gs-sub">Approvals lists the timesheets of your direct reports. Admins see every employee with a required timesheet.</span>
          </section>
        ) : rows.length === 0 ? (
          <section className="gs-glass tsg-apl-card">
            <FilterEmpty noun="people" onClear={() => setFilters(clearAll(fields))} />
          </section>
        ) : phone ? (
          <div className="tsg-apl-cards" data-testid="ap-table">
            {rows.map((r) => (
              <section className="gs-glass tsg-apl-card tsg-apl-person" key={r.employee.id} data-testid="ap-row" data-employee={r.employee.id} data-status={r.status}>
                <span className="tsg-apl-person-head">
                  {who(r)}
                  <b className="tsg-apl-hours">{hours(r)}</b>
                  {menu(r)}
                </span>
                <StatusTags r={r} />
                <DaySquares days={r.days} />
                {readOnly(r)}
              </section>
            ))}
          </div>
        ) : (
          <section className="gs-glass tsg-apl-card tsg-apl-fit">
            <div className="cl-scroll">
              <table className="cl-table tsg-apl-table" data-testid="ap-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th className="tsg-apl-c-status">Status</th>
                    <th className="tsg-apl-c-days">Days</th>
                    <th className="tsg-apl-c-entered">Entered</th>
                    <th className="tsg-apl-c-actions" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.employee.id} data-testid="ap-row" data-employee={r.employee.id} data-status={r.status}>
                      <td>{who(r)}</td>
                      <td>
                        <StatusTags r={r} />
                      </td>
                      <td>
                        <DaySquares days={r.days} />
                        {/* In a narrow card the Entered column folds in under the squares. */}
                        <span className="tsg-apl-days-hours">{hours(r)}</span>
                      </td>
                      <td className="tsg-apl-c-entered">{hours(r)}</td>
                      <td>
                        <span className="tsg-apl-actions">
                          {readOnly(r)}
                          {menu(r)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {rows.length > 0 && (
          <p className="tsg-apl-legend">
            Day squares: green approved, blue submitted, amber rejected, grey draft, hatched no entry needed.
            {timeZone ? ` Times in ${timeZone}.` : ''}
          </p>
        )}
      </div>

      <TimesheetConfirmHost />
      {rejecting && (
        <RejectDialog
          weekNumber={a.weekNumber}
          waiting={rejecting.days.filter((d) => d.status === 'submitted').map((d) => ({ date: d.date, minutes: d.minutes }))}
          dayMode={false}
          firstName={rejecting.employee.name.split(' ')[0]!}
          format={a.timeFormat}
          onClose={() => setRejecting(null)}
          onReject={(comment) => reject(a, rejecting, comment)}
        />
      )}
    </Screen>
  );
}
