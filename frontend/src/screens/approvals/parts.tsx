import { type DayStatus, dayLabel, type WeekStatus } from '../../lib/timesheetApi';
import { daySquareTitle } from '../../store/approvalList';

/** The week's status badge (design: submitted and approved brand, rejected amber, the rest neutral). */
export const WEEK_BADGE: Record<WeekStatus, string> = {
  no_entry: 'badge-neutral',
  not_submitted: 'badge-neutral',
  draft: 'badge-neutral',
  partly_submitted: 'badge-neutral',
  submitted: 'badge-brand',
  partly_approved: 'badge-neutral',
  approved: 'badge-brand',
  rejected: 'badge-warn',
};

export const DAY_STATUS: Record<DayStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  rejected: 'Rejected',
  approved: 'Approved',
};

/** "Mon 12 Oct, 09:05" in the workspace's time zone. */
export function when(iso: string, timeZone: string | undefined): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  });
  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  });
  return `${day}, ${time}`;
}

/**
 * Seven 14 px squares, one per day (CD-572, board AP-List): green approved, blue submitted, amber
 * rejected, grey draft, hatched when no entry is needed. Hover: "Mon 5 Oct: Submitted".
 */
export function DaySquares({
  days,
}: {
  days: {
    date: string;
    status: DayStatus;
    required: boolean;
    minutes: number;
  }[];
}) {
  return (
    <span className="tsg-apl-squares" data-testid="ap-squares">
      {days.map((d) => (
        <span key={d.date} className="tsg-apl-sq" data-status={d.required || d.minutes > 0 ? d.status : 'none'} title={daySquareTitle(d, dayLabel)} />
      ))}
    </span>
  );
}
