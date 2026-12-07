// Approvals (CD-572): the list's Status chip, the row button and the texts the page and its
// confirm show. Pure (types only from lib), so it is unit-tested (test/approvalList.test.ts).
import type { ApiApprovalRow, DayStatus } from '../lib/timesheetApi.ts';
import type { FieldFilter, FilterField, FilterValue } from './filters.ts';

/** The chip's values. "Any" is a value of its own (ticked when nothing narrows the list). */
export type ApprovalStatusKey = 'any' | 'not_submitted' | 'late' | 'rejected' | 'waiting';

export const APPROVAL_STATUS_OPTIONS: { id: ApprovalStatusKey; name: string }[] = [
  { id: 'any', name: 'Any' },
  { id: 'not_submitted', name: 'Not submitted' },
  { id: 'late', name: 'Late' },
  { id: 'rejected', name: 'Rejected' },
  { id: 'waiting', name: 'Waiting for me' },
];

/**
 * Which chip values a row matches: Not submitted (required days still Draft), Late (submitted late
 * or auto-submitted), Rejected (days back with the employee), Waiting for me (days waiting where the
 * caller is the person's approver; an Admin's override doesn't count, Aleksandar 6 Dec). Every row
 * matches Any.
 */
export function approvalStatusKeys(r: Pick<ApiApprovalRow, 'missing' | 'late' | 'returned' | 'right' | 'waiting'>): ApprovalStatusKey[] {
  const keys: ApprovalStatusKey[] = ['any'];
  if (r.missing.length > 0) keys.push('not_submitted');
  if (r.late) keys.push('late');
  if (r.returned > 0) keys.push('rejected');
  if (r.right === 'approver' && r.waiting > 0) keys.push('waiting');
  return keys;
}

const ANY: FieldFilter = { op: 'is', vals: ['any'] };

/** The one chip on the row: Status, one value at a time, Any to start (and what Clear filters goes back to). */
export const approvalFields = (): FilterField<ApiApprovalRow>[] => [{ id: 'status', label: 'Status', group: 'Approvals', kind: 'list', icon: 'status', pinned: true, single: true, initial: ANY, options: APPROVAL_STATUS_OPTIONS, get: approvalStatusKeys }];

/** "Clear selection" in the chip's menu leaves no value: that is Any again. */
export function normalizeApprovalFilter(v: FilterValue): FilterValue {
  const status = v.f.status;
  if (status && (status.vals ?? []).length > 0) return v;
  return { ...v, f: { ...v.f, status: ANY } };
}

/** Whether the chip narrows the list (it is amber then). */
export const approvalFilterSet = (v: FilterValue): boolean => {
  const vals = v.f.status?.vals ?? [];
  return vals.length > 0 && !vals.includes('any');
};

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * The row's Approve button: on when days wait and can be approved; in Whole week mode off (with its
 * reason) while the week can't be approved yet (a required day still Draft or back with the
 * employee: then none); none once approved, with nothing to approve in Day by day mode, or without the right.
 */
export function approveState(r: Pick<ApiApprovalRow, 'right' | 'status' | 'approvable' | 'waiting' | 'missing' | 'returned'>, mode: 'week' | 'day'): 'on' | 'off' | null {
  if (!r.right || r.status === 'approved' || r.status === 'no_entry') return null;
  if (r.approvable && r.waiting > 0) return 'on';
  // Days back with the employee: no button at all (board AP-List, Marko's pre-review 7 Dec).
  if (mode === 'day' || r.returned > 0) return null;
  return r.waiting > 0 || r.missing.length > 0 ? 'off' : null;
}

/** The week's tag: an open week with hours reads "Not submitted", like the filter (no "Draft" tag for the default state). */
export const weekTagLabel = (status: ApiApprovalRow['status'], label: string) => (status === 'draft' ? 'Not submitted' : label);

/** The row button: "Approve week", or in Day by day mode "Approve all (3)". */
export const approveLabel = (mode: 'week' | 'day', waiting: number) => (mode === 'week' ? 'Approve week' : `Approve all (${waiting})`);

/** The confirm and the toast after it. `hours` is the entered time as the workspace shows it ("40"). */
export function approveTexts(mode: 'week' | 'day', weekNumber: number, name: string, waiting: number, hours: string) {
  return {
    title: mode === 'week' ? `Approve week ${weekNumber} for ${name}?` : `Approve ${waiting} waiting ${waiting === 1 ? 'day' : 'days'} of ${name}?`,
    text: `${days(waiting)}, ${hours} h entered`,
    done: mode === 'week' ? `Week ${weekNumber} approved for ${name}` : `${days(waiting)} approved for ${name}`,
  };
}

export const DAY_SQUARE_STATUS: Record<DayStatus, string> = { draft: 'Draft', submitted: 'Submitted', rejected: 'Rejected', approved: 'Approved' };

/** A day square's hover text: "Mon 5 Oct: Submitted", or "No entry needed" for a day off. `label` is lib's dayLabel. */
export function daySquareTitle(d: { date: string; status: DayStatus; required: boolean; minutes: number }, label: (date: string) => string): string {
  return `${label(d.date)}: ${d.required || d.minutes > 0 ? DAY_SQUARE_STATUS[d.status] : 'No entry needed'}`;
}

/** The week label at phone width, without the year: "Week 41, 5 to 11 Oct". */
export const phoneWeekLabel = (label: string) => label.replace(/\s+\d{4}$/, '');
