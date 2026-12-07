import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { FilterEmpty, FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { paths } from '../lib/paths';
import { addDays, type ApiApprovalRow, type ApiApprovals, approvalsApi, dayLabel, shortHours } from '../lib/timesheetApi';
import { approvalFields, approvalFilterSet, approveLabel, approveTexts, normalizeApprovalFilter, phoneWeekLabel } from '../store/approvalList';
import { applyFilters, clearAll, type FilterValue } from '../store/filters';
import { projectError } from '../store/projects';
import { useStore } from '../store/store';
import { useApprovals } from '../store/timesheet';
import { usePageFilters } from '../store/usePageFilters';
import { DaySquares } from './approvals/parts';
import { Modal } from './settings/parts';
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

const NOT_YET = 'Approve the week once every required day is submitted';

function Arrow({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'left' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
    </svg>
  );
}

function Tick() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

/** The week's status tag, then Late, Auto-submitted, Resubmitted and Entered on behalf when they apply (tones from CD-571). */
function StatusTags({ r }: { r: ApiApprovalRow }) {
  return (
    <span className="tsg-apl-tags">
      <Tag tone={WEEK_TONE[r.status]} testId="ap-week-tag">
        {r.statusLabel}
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
 * hours, and Approve week (secondary; disabled until it can be approved) with Open. The name and
 * Open go to the person's Approval week, where days are approved or rejected one by one. At phone
 * width each person is a card.
 */
export function Approvals() {
  const { s, flash } = useStore();
  const [params, setParams] = useSearchParams();
  const weekParam = params.get('week') ?? undefined;
  const { data, error, set, refused } = useApprovals(weekParam);
  const fields = useMemo(approvalFields, []);
  const [filters, saveFilters] = usePageFilters('approvals', clearAll(fields));
  const setFilters = (v: FilterValue) => saveFilters(normalizeApprovalFilter(v));
  const [asking, setAsking] = useState<ApiApprovalRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const phone = usePhoneCards();
  const go = (monday: string | null) => setParams(monday ? { week: monday } : {});

  const approve = async (a: ApiApprovals, r: ApiApprovalRow) => {
    setAsking(null);
    const t = approveTexts(a.approvalMode, a.weekNumber, r.employee.name, r.waiting, shortHours(r.enteredMinutes, a.timeFormat));
    setBusy(r.employee.id);
    try {
      await approvalsApi.approve(r.employee.id, a.weekStart);
      set(await approvalsApi.list(weekParam));
      flash(t.done);
    } catch (err) {
      flash(projectError(err), 5000, true);
    }
    setBusy(null);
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
  /** Approve week: on when days wait and the week can be approved; off (saying why) while it can't be yet; none once approved or on a read-only row. */
  const approveState = (r: ApiApprovalRow): 'on' | 'off' | null => {
    if (!r.right || r.status === 'approved' || r.status === 'no_entry') return null;
    if (r.approvable && r.waiting > 0) return 'on';
    return r.waiting > 0 || r.missing.length > 0 || r.returned > 0 ? 'off' : null;
  };
  const approveButton = (r: ApiApprovalRow, card = false) => {
    const state = approveState(r);
    // On a phone card a row that can't be approved yet shows only Open (board AP-Phone).
    if (!state || (card && state === 'off')) return null;
    return (
      <button
        type="button"
        className={'gs-btn tsg-apl-btn' + (card ? ' fill' : '')}
        disabled={state === 'off' || busy === r.employee.id}
        title={state === 'off' ? NOT_YET : undefined}
        data-testid="ap-approve"
        onClick={() => setAsking(r)}
      >
        <Tick />
        {approveLabel(a.approvalMode, r.waiting)}
      </button>
    );
  };
  const open = (r: ApiApprovalRow, card = false) => (
    <Link to={week(r)} className={'gs-btn tsg-apl-btn' + (card ? ' fill' : '')} data-testid="ap-open">
      Open
    </Link>
  );
  const who = (r: ApiApprovalRow) => (
    <span className="tsg-apl-who">
      <Link to={week(r)} className="tsg-apl-name">
        {r.employee.name}
      </Link>
      {r.employee.jobTitle && <span className="tsg-apl-sub">{r.employee.jobTitle}</span>}
    </span>
  );
  const readOnly = (r: ApiApprovalRow) => !r.right && <span className="tsg-apl-readonly">Read only</span>;
  const asked = asking && approveTexts(a.approvalMode, a.weekNumber, asking.employee.name, asking.waiting, shortHours(asking.enteredMinutes, a.timeFormat));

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
                </span>
                <StatusTags r={r} />
                <DaySquares days={r.days} />
                <span className="tsg-apl-actions card">
                  {approveButton(r, true)}
                  {readOnly(r)}
                  {open(r, true)}
                </span>
              </section>
            ))}
          </div>
        ) : (
          <section className="gs-glass tsg-apl-card">
            <div className="cl-scroll">
              <table className="cl-table tsg-apl-table" data-testid="ap-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Status</th>
                    <th>Days</th>
                    <th>Entered</th>
                    <th aria-label="Actions" />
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
                      </td>
                      <td className="tsg-apl-entered">{hours(r)}</td>
                      <td>
                        <span className="tsg-apl-actions">
                          {approveButton(r)}
                          {readOnly(r)}
                          {open(r)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {a.rows.length > 0 && (
          <p className="tsg-apl-legend">
            Day squares: green approved, blue submitted, amber rejected, grey draft, hatched no entry needed.
            {timeZone ? ` Times in ${timeZone}.` : ''}
          </p>
        )}
      </div>

      {asking && asked && (
        <Modal title={asked.title} desc={asked.text} onClose={() => setAsking(null)} testId="ap-confirm">
          <div className="gs-sheet-actions">
            <button type="button" className="gs-btn" data-testid="ap-confirm-cancel" onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button type="button" className="gs-btn primary" data-testid="ap-confirm-ok" autoFocus onClick={() => void approve(a, asking)}>
              Approve
            </button>
          </div>
        </Modal>
      )}
    </Screen>
  );
}
