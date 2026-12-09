import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { downloadBlob } from '../../lib/csv';
import { paths } from '../../lib/paths';
import { type ApiApprovalRow, type ApiSickLeave, type ApiTimeOffRequest, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { APPROVAL_FILTERS, type ApprovalFilter, byStartThenName, decidesRequest, emptyLine, LAST_ACTIONS, matchesFilter, RED_ACTIONS, requestActions, type RowAction, type RowStatus, shownToCaller, sickActions, sickRowStatus } from '../../store/timeOffApprovals';
import { workingDays } from '../../store/timeOffRows';
import type { MenuItem } from '../settings/parts';
import '../../styles/timeoff-approvals.css';
import { RejectDialog, type RejectTarget } from './Approvals';
import { CancelLeaveDialog } from './CancelLeaveDialog';
import { downloadDecision } from './Decisions';
import { type DetailsItem, DetailsModal } from './DetailsModal';
import { periodLabel, requestTypeName, RowDots, sickPeriodLabel, StatusTag, useTimeOffNames, ValueChip } from './parts';
// "Request for an employee" is hidden 8 Dec (Aleksandar), comes back later: put these lines back then.
// import { RequestDialog } from './RequestDialog';
import { SetEndDialog } from './SetEndDialog';
import { ShortenDialog } from './ShortenDialog';
import { CancelSickDialog, EditSickDialog } from './SickDialogs';

/** One row: a time off request or a sick leave record. */
type Row = { key: string; start: string; name: string; status: RowStatus } & ({ kind: 'request'; request: ApiTimeOffRequest } | { kind: 'sick'; sick: ApiSickLeave });

/** The dialog open over the list (one at a time; Details closes before Reject opens). */
type Open =
  | { kind: 'details'; item: DetailsItem }
  | { kind: 'reject'; target: RejectTarget }
  | { kind: 'shorten' | 'cancelLeave'; request: ApiTimeOffRequest }
  | { kind: 'edit' | 'end' | 'cancelSick'; sick: ApiSickLeave }
  | { kind: 'record' };

/** Each ⋯ item's words and test id (the ids the e2e suites knew before the redesign; Approve on a sick leave is `sick-confirm`). */
const ITEM: Record<RowAction, { label: string; testId: string }> = {
  details: { label: 'Details', testId: 'request-details' },
  approve: { label: 'Approve', testId: 'request-approve' },
  reject: { label: 'Reject', testId: 'request-reject' },
  pdf: { label: 'Download PDF', testId: 'decision-download' },
  edit: { label: 'Edit', testId: 'sick-edit' },
  end: { label: 'Set end date', testId: 'sick-end' },
  shorten: { label: 'Shorten leave', testId: 'request-shorten' },
  cancelLeave: { label: 'Cancel leave', testId: 'request-cancel' },
  cancelSick: { label: 'Cancel sick leave', testId: 'sick-cancel' },
};

/**
 * A date label that wraps only between its parts: "18 to | 22 Jan 2027", "From | 7 Dec 2026, | still open" (after "From"
 * since CD-587, so the table fits a 532 px card in a wide font).
 */
const breakable = (label: string) => label.split(/( to |, |(?<=^From) )/).map((part, i) => (i % 2 ? part : <span key={i} className="toa-nowrap">{part}</span>));

const actionsOf = (row: Row, decides: (r: ApiTimeOffRequest) => boolean): RowAction[] => (row.kind === 'request' ? requestActions(row.request, decides(row.request)) : sickActions(row.sick));

/**
 * Time off → Approvals (`/timeoff/approvals`, CD-577, boards TO-Approvals, TO-Approvals-Menu,
 * TO-Approvals-Phone; CD-350 before): the Status chip (Pending by default) with Export sick leave CSV
 * (Admins) on the right (Request for an employee is hidden since 8 Dec, Aleksandar; it comes back later), then one glass table of every request and sick
 * leave record the caller may see (managers their direct and indirect reports, Admins everyone), the
 * newest first. Each row has its tag and one plain ⋯: Details, Approve, Reject, Download PDF, Edit, Set
 * end date, Shorten leave, then Cancel leave and Cancel sick leave after a divider, each as it applies
 * (store/timeOffApprovals.ts). Approve needs no dialog; a sick leave is confirmed with the workspace's
 * "Sick leave" type (CD-584). Every action bumps `timeOffRev`, so the list and the sidebar's count read
 * again. Styles in styles/timeoff-approvals.css (`toa-*`).
 */
export function RequestsTable({ admin, myEmployeeId }: { admin: boolean; myEmployeeId?: string | null }) {
  const { set, flash } = useStore();
  const names = useTimeOffNames();
  const [filter, setFilter] = useState<ApprovalFilter>('pending');
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const requests = useProjectsRead<ApiTimeOffRequest[]>(true, () => timeOffApi.requests.list({ all: true }), 'timeoff:requests:all:', 'timeOffRev');
  const sick = useProjectsRead<ApiSickLeave[]>(true, () => timeOffApi.sickLeave.list({ all: true }), 'timeoff:sick:all::false::', 'timeOffRev');
  const decide = useProjectsRead<ApiApprovalRow[]>(true, () => timeOffApi.approvals.list(), 'timeoff:approvals', 'timeOffRev');
  // "Request for an employee" is hidden 8 Dec (Aleksandar), comes back later: put these lines back then.
  // (with requestablePeople from store/timeOffApprovals, RequestDialog, useEffect and employeeCard from the store)
  // const directReports = s.people.access?.directReportIds ?? [];
  // // Request for an employee: Admins, and managers with at least one direct report (answered 6 Dec).
  // const canRecord = admin || directReports.length > 0;
  // const orgRev = s.orgRev;
  // useEffect(() => {
  //   if (canRecord) void employeeCard.ensurePickers();
  // }, [canRecord, employeeCard, orgRev]);
  // const people = requestablePeople(s.peoplePickers?.employees ?? [], admin, directReports).map((e) => ({ id: e.id, fullName: e.fullName }));

  const decidable = useMemo(() => new Set((decide.data ?? []).map((r) => r.id)), [decide.data]);
  /** Admins decide every pending request but their own; managers the ones in their GET /timeoff/approvals (8 Dec). */
  const decides = (r: ApiTimeOffRequest) => decidesRequest(r.employee.id, decidable.has(r.id), admin, myEmployeeId);
  const rows = useMemo<Row[]>(
    () =>
      byStartThenName<Row>([
        ...(requests.data ?? []).filter((r) => shownToCaller(r.employee.id, admin, myEmployeeId)).map((r): Row => ({ key: `r:${r.id}`, start: r.startDate, name: r.employee.fullName, status: r.status, kind: 'request', request: r })),
        ...(sick.data ?? []).filter((r) => shownToCaller(r.employee.id, admin, myEmployeeId)).map((r): Row => ({ key: `s:${r.id}`, start: r.startDate, name: r.employee.fullName, status: sickRowStatus(r.status), kind: 'sick', sick: r })),
      ]),
    [requests.data, sick.data, admin, myEmployeeId],
  );
  const shown = rows.filter((r) => matchesFilter(r.status, filter));
  /** The list, the sidebar's count and the other Time off reads, after any change (this tab's own). */
  const changed = () => set((x) => ({ timeOffRev: x.timeOffRev + 1 }));
  const closed = (done?: boolean) => {
    setOpen(null);
    if (done) changed();
  };

  const approve = async (row: Row) => {
    if (busy) return;
    setBusy(row.key);
    try {
      if (row.kind === 'request') {
        await timeOffApi.requests.approve(row.request.id);
        flash(`Approved: ${row.name}, ${periodLabel(row.request)}`);
      } else {
        // No type to pick: the backend uses the workspace's "Sick leave" type (CD-584); the dates stay as they are.
        await timeOffApi.sickLeave.confirm(row.sick.id, {});
        flash('Sick leave confirmed');
      }
      changed();
    } catch (err) {
      flash(projectError(err), 6000, true);
    }
    setBusy(null);
  };
  const reject = (row: Row) => setOpen({ kind: 'reject', target: row.kind === 'request' ? { kind: 'request', request: row.request } : { kind: 'sick', sick: row.sick } });
  const exportSick = async () => {
    try {
      downloadBlob('pultly-sick-leave.csv', await timeOffApi.sickLeave.csv({ all: true }));
    } catch (err) {
      flash(projectError(err), 6000, true);
    }
  };

  /** The row's ⋯: its actions in the menu's order, the red ones red, Cancel leave and Cancel sick leave after a divider. */
  const menu = (row: Row): MenuItem[] => {
    const actions = actionsOf(row, decides);
    const run: Record<RowAction, () => void> = {
      details: () => setOpen({ kind: 'details', item: row.kind === 'request' ? { kind: 'request', request: row.request } : { kind: 'sick', sick: row.sick } }),
      approve: () => void approve(row),
      reject: () => reject(row),
      pdf: () => {
        if (row.kind === 'request' && row.request.decision) void downloadDecision(row.request.decision).then((e) => e && flash(e, 6000, true));
      },
      edit: () => row.kind === 'sick' && setOpen({ kind: 'edit', sick: row.sick }),
      end: () => row.kind === 'sick' && setOpen({ kind: 'end', sick: row.sick }),
      shorten: () => row.kind === 'request' && setOpen({ kind: 'shorten', request: row.request }),
      cancelLeave: () => row.kind === 'request' && setOpen({ kind: 'cancelLeave', request: row.request }),
      cancelSick: () => row.kind === 'sick' && setOpen({ kind: 'cancelSick', sick: row.sick }),
    };
    const firstLast = actions.findIndex((a) => LAST_ACTIONS.includes(a));
    return actions.map((a, i) => ({
      label: ITEM[a].label,
      onClick: run[a],
      danger: RED_ACTIONS.includes(a),
      divider: i > 0 && i === firstLast,
      disabled: (a === 'approve' || a === 'reject') && busy !== null,
      testId: a === 'approve' && row.kind === 'sick' ? 'sick-confirm' : ITEM[a].testId,
    }));
  };

  /** Reject and Approve in the Details modal's footer, while the caller may decide it. */
  const detailsActions = (item: DetailsItem) => {
    const row = rows.find((r) => r.key === (item.kind === 'request' ? `r:${item.request.id}` : `s:${item.sick.id}`));
    if (!row) return undefined;
    const actions = actionsOf(row, decides);
    const canReject = actions.includes('reject');
    const canApprove = actions.includes('approve');
    if (!canReject && !canApprove) return undefined;
    return (
      <>
        {canReject && (
          <button type="button" className="gs-btn" disabled={busy !== null} onClick={() => reject(row)} data-testid="details-reject">
            Reject
          </button>
        )}
        {canApprove && (
          <button
            type="button"
            className="gs-btn primary"
            disabled={busy !== null}
            onClick={() => {
              setOpen(null);
              void approve(row);
            }}
            data-testid="details-approve"
          >
            Approve
          </button>
        )}
      </>
    );
  };

  const error = requests.error ?? sick.error;
  const loading = !requests.data || !sick.data;

  return (
    <div className="tog-page toa-page" data-testid="requests-page">
      {/* Below 600 px this row lets go of its children (display: contents), so they stack with the card: the chip, Request for an employee, the list, Export, the note. */}
      <div className="tog-bar toa-bar">
        <span className="toa-chip">
          <ValueChip id="status" label="Status" value={filter} options={APPROVAL_FILTERS} onPick={(v) => setFilter(v ?? 'pending')} />
        </span>
        <span className="tog-bar-spacer" />
        {admin && (
          <button type="button" className="gs-btn toa-csv" onClick={() => void exportSick()} data-testid="sick-csv">
            Export sick leave CSV
          </button>
        )}
        {/* Request for an employee: hidden 8 Dec (Aleksandar), comes back later.
        {canRecord && (
          <button type="button" className="gs-btn primary toa-record" onClick={() => setOpen({ kind: 'record' })} disabled={!people.length} data-testid="request-record-new">
            Request for an employee
          </button>
        )} */}
      </div>

      <section className="gs-glass tog-card toa-card" data-testid="requests-table">
        {error ? (
          <div className="tog-problem" role="alert">
            <h2>Requests could not be loaded</h2>
            <p>{error}</p>
          </div>
        ) : loading ? (
          <p className="toa-empty">Loading</p>
        ) : shown.length === 0 ? (
          <p className="toa-empty" data-testid="requests-empty">
            {emptyLine(filter)}
          </p>
        ) : (
          <div className="tog-scroll">
            <table className="tog-table toa-table">
              {/* Fixed widths (Marko's pre-review): the five columns and the ⋯ fit from 1024 px up; Dates takes the rest and wraps. */}
              <colgroup>
                <col className="toa-col-name" />
                <col className="toa-col-type" />
                <col />
                <col className="toa-col-days" />
                <col className="toa-col-status" />
                <col className="toa-col-menu" />
              </colgroup>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Request type</th>
                  <th>Dates</th>
                  <th className="num">Working days</th>
                  <th>Status</th>
                  <th className="end">
                    <span className="tog-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const type = row.kind === 'request' ? requestTypeName(row.request, names) : names.sickLeave;
                  const dates = row.kind === 'request' ? periodLabel(row.request) : sickPeriodLabel(row.sick);
                  const days = row.kind === 'request' ? row.request.workingDays : row.sick.workingDays;
                  const employeeId = row.kind === 'request' ? row.request.employee.id : row.sick.employee.id;
                  return (
                    <tr key={row.key} data-testid="requests-row" data-status={row.status} data-kind={row.kind} data-id={row.key.slice(2)}>
                      <td className="toa-name">
                        <Link to={paths.employee(employeeId)}>{row.name}</Link>
                      </td>
                      <td className="toa-type">{type}</td>
                      <td className="toa-dates">
                        <span className="toa-wide">{breakable(dates)}</span>
                        <span className="toa-narrow">
                          {dates}, {workingDays(days)}
                        </span>
                      </td>
                      <td className="num toa-days">{days}</td>
                      <td className="toa-status">
                        <StatusTag status={row.status} />
                      </td>
                      <td className="end toa-menu">
                        <RowDots label={`Actions for ${row.name}, ${type}, ${dates}`} items={menu(row)} testId="request-menu" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="tog-sub toa-note">Managers see their direct and indirect reports; Admins see everyone.</p>

      {open?.kind === 'details' && <DetailsModal item={open.item} onClose={() => setOpen(null)} actions={detailsActions(open.item)} />}
      {open?.kind === 'reject' && <RejectDialog target={open.target} onClose={closed} />}
      {open?.kind === 'shorten' && <ShortenDialog request={open.request} onClose={closed} />}
      {open?.kind === 'cancelLeave' && <CancelLeaveDialog request={open.request} onClose={closed} />}
      {open?.kind === 'edit' && <EditSickDialog record={open.sick} onClose={closed} />}
      {open?.kind === 'end' && <SetEndDialog record={open.sick} onClose={closed} />}
      {open?.kind === 'cancelSick' && <CancelSickDialog record={open.sick} onClose={closed} />}
      {/* Request for an employee: hidden 8 Dec (Aleksandar), comes back later.
      {open?.kind === 'record' && <RequestDialog employeeId="" employees={people} admin={admin} onClose={closed} />} */}
    </div>
  );
}
