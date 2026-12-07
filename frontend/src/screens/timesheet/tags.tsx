import type { ReactNode } from 'react';
import type { ApiTimesheetDay, DayStatus, WeekStatus } from '../../lib/timesheetApi';

/**
 * The Timesheet module's tags (CD-571 "Tags", shared by Timesheet, Approvals and the Approval week):
 * 20 px pills, 11.5 px semibold; `small` is the 18 px, 10.5 px day tag in a grid's column header.
 * Blue for Submitted and Resubmitted, green for Approved, amber for Rejected, red for Late, grey for
 * the rest (Time off, Holiday, Not submitted, Partly approved, Partly submitted, Auto-submitted,
 * Entered on behalf, No entry needed). Styles in `styles/timesheet.css` (`.tsg-tag`).
 */
export type TagTone = 'blue' | 'green' | 'amber' | 'red' | 'grey';

export function Tag({ tone, small, children, testId, title }: { tone: TagTone; small?: boolean; children: ReactNode; testId?: string; title?: string }) {
  return (
    <span className={`tsg-tag ${tone}${small ? ' small' : ''}`} data-testid={testId} title={title}>
      {children}
    </span>
  );
}

/** Each week status's tone. */
export const WEEK_TONE: Record<WeekStatus, TagTone> = {
  no_entry: 'grey',
  not_submitted: 'grey',
  draft: 'grey',
  partly_submitted: 'grey',
  submitted: 'blue',
  partly_approved: 'grey',
  approved: 'green',
  rejected: 'amber',
};

/**
 * The week statuses that show a tag next to an employee's own week (CD-571, Aleksandar 6 Dec):
 * Submitted, Approved, Partly approved, Partly submitted (only old weeks submitted day by day) and
 * Rejected (n days); no tag for Draft, Not submitted or No entry needed.
 */
export const WEEK_TAGGED: ReadonlySet<WeekStatus> = new Set(['submitted', 'approved', 'partly_approved', 'partly_submitted', 'rejected']);

/** The week's status tag ("Rejected (1 day)" is the API's `statusLabel`), or nothing for an open week. */
export function WeekStatusTag({ status, label, testId = 'ts-status' }: { status: WeekStatus; label: string; testId?: string }) {
  if (!WEEK_TAGGED.has(status)) return null;
  return (
    <Tag tone={WEEK_TONE[status]} testId={testId}>
      {label}
    </Tag>
  );
}

export const DAY_STATUS_LABEL: Record<DayStatus, string> = { draft: 'Draft', submitted: 'Submitted', rejected: 'Rejected', approved: 'Approved' };
const DAY_TONE: Record<DayStatus, TagTone> = { draft: 'grey', submitted: 'blue', rejected: 'amber', approved: 'green' };

/**
 * A day column's one tag (CD-571 "Header row"): its status when it isn't Draft; otherwise "Time off"
 * on a full day of time off and "Holiday" on a public holiday; nothing on an open day.
 */
export function dayTag(day: Pick<ApiTimesheetDay, 'status' | 'absence' | 'holiday'>): { label: string; tone: TagTone } | null {
  if (day.status !== 'draft') return { label: DAY_STATUS_LABEL[day.status], tone: DAY_TONE[day.status] };
  if (day.absence) return { label: 'Time off', tone: 'grey' };
  if (day.holiday) return { label: 'Holiday', tone: 'grey' };
  return null;
}

export function DayTag({ day }: { day: Pick<ApiTimesheetDay, 'status' | 'absence' | 'holiday'> }) {
  const tag = dayTag(day);
  return tag ? (
    <Tag tone={tag.tone} small>
      {tag.label}
    </Tag>
  ) : null;
}
