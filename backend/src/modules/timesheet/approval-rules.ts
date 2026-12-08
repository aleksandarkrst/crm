import { addDays, type TimesheetSettings, type WeekDay } from './timesheet-rules';

/**
 * The approval rules (CD-157, spec 8.3 and 5.3 T3/T4) as pure functions, unit-tested without a
 * database. Who may act is resolved when they look or act, never stored.
 */

/** The caller as the rule sees them: PeopleAccess.of(ctx) gives all of it. */
export interface ApprovingCaller {
  employeeId: string | null;
  isAdmin: boolean;
}

/** One employee's reporting line as it is now: whether their manager can approve (active, with an account). */
export interface ApprovalTarget {
  employeeId: string;
  managerId: string | null;
  managerActive: boolean;
  managerHasAccount: boolean;
}

/**
 * What the caller is to this employee's week: their approver (the manager; or an Admin when the
 * manager can't, spec 7.4), an Admin overriding a manager who could (decided 9 Oct: allowed and
 * recorded), or nobody (read-only, or their own week: nobody approves themselves).
 */
export type ApprovalRight = 'approver' | 'override' | null;

export function approvalRight(caller: ApprovingCaller, target: ApprovalTarget): ApprovalRight {
  if (!caller.employeeId && !caller.isAdmin) return null;
  if (caller.employeeId === target.employeeId) return null;
  const managerCanAct = !!target.managerId && target.managerActive && target.managerHasAccount;
  if (managerCanAct && caller.employeeId === target.managerId) return 'approver';
  if (caller.isAdmin) return managerCanAct ? 'override' : 'approver';
  return null;
}

export type DayPick = { dates: string[] } | { error: string; conflict?: boolean };

const submittedOf = (days: readonly WeekDay[]) => days.filter((d) => d.status === 'submitted').map((d) => d.date);

/** `dates` must all still be Submitted; otherwise the week changed under the approver (spec 8.2). */
function pick(days: readonly WeekDay[], dates: string[] | undefined, nothing: string): DayPick {
  const submitted = submittedOf(days);
  if (dates && dates.some((d) => !submitted.includes(d))) return { error: 'This week changed, please review it again', conflict: true };
  const chosen = dates ?? submitted;
  return chosen.length ? { dates: chosen } : { error: nothing };
}

/**
 * Which days Approve covers (T3). Whole week mode: the whole week, only once no required day is
 * Draft or Rejected; Day by day: the chosen Submitted days, or all of them.
 */
export function approvableDays(days: readonly WeekDay[], mode: TimesheetSettings['approvalMode'], dates?: string[]): DayPick {
  if (mode === 'week') {
    if (dates) return { error: 'This workspace approves whole weeks' };
    if (days.some((d) => d.required && (d.status === 'draft' || d.status === 'rejected'))) return { error: 'Approve the week once every required day is submitted' };
  }
  return pick(days, dates, 'Nothing to approve');
}

/** Which days Return covers (T4): the chosen Submitted days, or all of them, in either mode. */
export function returnableDays(days: readonly WeekDay[], dates?: string[]): DayPick {
  return pick(days, dates, 'Nothing to return');
}

/** Which days an Admin unlock covers (T6, CD-159): the chosen Approved days, or all of them. */
export function unlockableDays(days: readonly WeekDay[], dates?: string[]): DayPick {
  const approved = days.filter((d) => d.status === 'approved').map((d) => d.date);
  if (dates && dates.some((d) => !approved.includes(d))) return { error: 'Only approved days can be unlocked' };
  const chosen = dates ?? approved;
  return chosen.length ? { dates: chosen } : { error: 'Nothing to unlock' };
}

/** How many weeks back `latestDueWeek` looks: the service reads holidays from that far back. */
export const DUE_WEEKS_BACK = 6;

/**
 * The week Approvals opens on without `?week=` (CD-572, spec: "the latest week whose deadline
 * passed"): going back from this week, the first whose own deadline has passed. A deadline in the
 * next week (Monday 10:00) means last week isn't due until Monday 10:00, so before then it is the
 * week before last. A deadline is at most a week after its week ends, but a public holiday on it
 * moves it to the next working day that isn't one, so a run of holidays can keep two or more weeks
 * not yet due. Holidays only move deadlines later and never past a later week's, so the first week
 * found is the latest due one. If none of the last DUE_WEEKS_BACK weeks is due, the oldest of them.
 */
export function latestDueWeek(thisWeek: string, passed: (monday: string) => boolean): string {
  for (let back = 0; back < DUE_WEEKS_BACK; back++) if (passed(addDays(thisWeek, -7 * back))) return addDays(thisWeek, -7 * back);
  return addDays(thisWeek, -7 * (DUE_WEEKS_BACK - 1));
}
