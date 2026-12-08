// Time off → Approvals (CD-577): the Status chip's values, which rows each one shows, and what a row's ⋯
// offers. Pure, so Node's test runner reads it as is (frontend/test/timeOffApprovals.test.ts).

/** The five statuses a row shows: a request's own, and a sick leave's mapped onto them. */
export type RowStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled';

/** The Status chip (answered 6 and 7 Dec): Pending first and the default, Any last. */
export type ApprovalFilter = RowStatus | 'any';
export const APPROVAL_FILTERS: { value: ApprovalFilter; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'withdrawn', label: 'Withdrawn' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'any', label: 'Any' },
];

export const matchesFilter = (status: RowStatus, filter: ApprovalFilter): boolean => filter === 'any' || status === filter;

/** A sick leave: reported (not confirmed yet) is Pending, confirmed Approved, rejected Rejected, cancelled Cancelled. */
export function sickRowStatus(status: string): RowStatus {
  if (status === 'confirmed') return 'approved';
  if (status === 'rejected') return 'rejected';
  if (status === 'cancelled') return 'cancelled';
  return 'pending';
}

/** What the row ⋯ can hold, in the menu's order (spec "Row ⋯ menu"). */
export type RowAction = 'details' | 'approve' | 'reject' | 'pdf' | 'edit' | 'end' | 'shorten' | 'cancelLeave' | 'cancelSick';

/** The parts of a request the menu reads. */
export interface RequestLike {
  status: RowStatus;
  canShorten: boolean;
  canCancel: boolean;
  decision?: { status: string } | null;
}

/**
 * A request's ⋯: Details always; Approve and Reject while it is pending and the caller decides it (it is
 * in `GET /timeoff/approvals`); Download PDF once its vacation decision is ready; Shorten leave and
 * Cancel leave as the API allows (approved and started, approved and not started).
 */
export function requestActions(r: RequestLike, decides: boolean): RowAction[] {
  const out: RowAction[] = ['details'];
  if (r.status === 'pending' && decides) out.push('approve', 'reject');
  if (r.decision?.status === 'ready') out.push('pdf');
  if (r.status === 'approved' && r.canShorten) out.push('shorten');
  if (r.status === 'approved' && r.canCancel) out.push('cancelLeave');
  return out;
}

/** The parts of a sick leave record the menu reads. */
export interface SickLike {
  status: string;
  endDate: string | null;
  canConfirm: boolean;
  canReject: boolean;
  canEdit: boolean;
  canSetEnd: boolean;
  canCancel: boolean;
}

/**
 * A sick leave's ⋯: Details always; Approve and Reject while it waits for confirmation (Admins); Edit
 * (Admins); Set end date while the end is open or it is still pending (the direct manager, Admins);
 * Cancel sick leave once it is approved (Admins; a pending one has Reject instead, answered 6 Dec).
 */
export function sickActions(r: SickLike): RowAction[] {
  const out: RowAction[] = ['details'];
  const pending = r.status === 'reported';
  if (pending && r.canConfirm) out.push('approve');
  if (pending && r.canReject) out.push('reject');
  if (r.canEdit) out.push('edit');
  if (r.canSetEnd && (r.endDate === null || pending)) out.push('end');
  if (r.status === 'confirmed' && r.canCancel) out.push('cancelSick');
  return out;
}

/** Red items: Reject keeps its place after Approve; the others come last, after a divider. */
export const RED_ACTIONS: readonly RowAction[] = ['reject', 'cancelLeave', 'cancelSick'];
export const LAST_ACTIONS: readonly RowAction[] = ['cancelLeave', 'cancelSick'];

/** The rows, by start date, the newest first, then by the person's name (as before the redesign). */
export function byStartThenName<T extends { start: string; name: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.start.localeCompare(a.start) || a.name.localeCompare(b.name));
}

/** The people "Request for an employee" lists: Admins anyone active, managers their active direct reports. */
export function requestablePeople<P extends { id: string; status?: string | null }>(people: readonly P[], admin: boolean, directReportIds: readonly string[]): P[] {
  const direct = new Set(directReportIds);
  return people.filter((p) => p.status !== 'inactive' && (admin || direct.has(p.id)));
}

/** The empty card's line: Pending says nothing waits; the other values that nothing has that status. */
export const emptyLine = (filter: ApprovalFilter): string => (filter === 'pending' ? 'Nothing is waiting for a decision.' : 'No requests with this status.');

/**
 * Whether the caller decides a pending request (Aleksandar, 8 Dec): Admins decide every pending request but their
 * own (theirs only when the approver rule names them, so it is in their `GET /timeoff/approvals`); managers decide
 * what the rule gives them, the requests in their `GET /timeoff/approvals`.
 */
export const decidesRequest = (employeeId: string, inApprovals: boolean, admin: boolean, myEmployeeId: string | null | undefined): boolean =>
  inApprovals || (admin && employeeId !== myEmployeeId);

/** A row on the caller's Approvals list (8 Dec): a manager's own requests and sick leave stay on My time off; Admins see theirs too. */
export const shownToCaller = (employeeId: string, admin: boolean, myEmployeeId: string | null | undefined): boolean => admin || !myEmployeeId || employeeId !== myEmployeeId;
