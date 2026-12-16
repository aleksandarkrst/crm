import { type ReactNode, useRef, useState } from 'react';
import { Popover } from '../../components/Popover';
import { type ApiSickLeave, type ApiSickLeaveType, type ApiTimeOffRequest, type ApiTimeOffSettings, timeOffApi } from '../../lib/timeOffApi';
import { fold, foldIncludes } from '../../store/filters';
import { useProjectsRead } from '../../store/projects';
import { dayLabel, DEFAULT_NAMES, rangeLabel, sickDatesLabel, type TimeOffNames } from '../../store/timeOffRows';
import { type MenuItem, RowMenu } from '../settings/parts';
import { Tag, type TagTone } from '../timesheet/tags';

/**
 * The Time off module's shared parts (CD-576, the teal shell): the status tag, the plain row ⋯, the
 * single-value filter chip, the workspace's names for the built-in types and the sidebar's Approvals
 * count. Every Time off page (My time off, Approvals, Timeline, Balances, Decisions) uses them.
 * Styles in `styles/timeoff.css` (`tog-*`).
 */

/** "7 to 11 Jun 2027" or "7 Jun 2027" (moved from RequestsList.tsx; the month and year once since CD-576). */
export const periodLabel = (r: Pick<ApiTimeOffRequest, 'startDate' | 'endDate'>) => rangeLabel(r.startDate, r.endDate);

/** A sick leave's dates: "2 to 4 Feb 2026", or "From 12 Oct 2026, still open". */
export const sickPeriodLabel = (r: Pick<ApiSickLeave, 'startDate' | 'endDate'>) => sickDatesLabel(r.startDate, r.endDate);

/** The pending approvals of the caller (managers and Admins), for the sidebar's count (moved from Approvals.tsx). */
export function usePendingApprovals(enabled: boolean): number {
  const { data } = useProjectsRead<{ pending: number }>(enabled, () => timeOffApi.approvals.count(), 'timeoff:approvals:count', 'timeOffRev');
  return data?.pending ?? 0;
}

/** The five statuses a row shows (CD-576, answered 6 Dec): a request's own, and a sick leave's mapped onto them. */
export type TimeOffStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled';
export const STATUS_LABEL: Record<TimeOffStatus, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn', cancelled: 'Cancelled' };
const STATUS_TONE: Record<TimeOffStatus, TagTone> = { pending: 'amber', approved: 'green', rejected: 'red', withdrawn: 'grey', cancelled: 'grey' };

/**
 * A sick leave record's status as a row shows it (CD-576, round 2): reported (not confirmed yet) is
 * Pending, confirmed is Approved, rejected (CD-577's new state) is Rejected, cancelled is Cancelled.
 */
export function sickStatus(status: string): TimeOffStatus {
  if (status === 'confirmed') return 'approved';
  if (status === 'rejected') return 'rejected';
  if (status === 'cancelled') return 'cancelled';
  return 'pending';
}

/** The status tag: 20 px, as wide as its text (Timesheet's tags, the same tones: amber, green, red, grey). */
export function StatusTag({ status, testId }: { status: TimeOffStatus; testId?: string }) {
  return (
    <Tag tone={STATUS_TONE[status]} testId={testId}>
      {STATUS_LABEL[status]}
    </Tag>
  );
}

/**
 * The row ⋯ of every Time off table (CD-576 "Row ⋯"): a 30 px plain icon button, no background until
 * hovered or open; its menu is the CRM's glass dropdown, Details first and the red items last.
 */
export function RowDots({ label, items, testId }: { label: string; items: MenuItem[]; testId?: string }) {
  return <RowMenu label={label} items={items} testId={testId} buttonClass="tog-dots" />;
}

/**
 * A single-value chip in the CRM filter row's style (`filter-chip-<id>`): the label, the value and a
 * menu of values with a tick. Without `allLabel` there is always a value and the chip is always set
 * (My time off's Year); with it, the first row is that "any" value (null) and the chip is set only
 * when something else is picked (Approvals' Status, the Timeline's Unit and Manager). `search` (CD-591, Today's
 * status): a list longer than 8 values gets a search above it, as the CRM's chips have. `foot` sits under the
 * values (Today's status puts its former and future switch there); `active` marks the chip set while the value is
 * the "any" one.
 */
export function ValueChip<V extends string>({
  id,
  label,
  value,
  options,
  onPick,
  allLabel,
  search,
  foot,
  active,
}: {
  id: string;
  label: string;
  value: V | null;
  options: { value: V; label: string }[];
  onPick: (v: V | null) => void;
  allLabel?: string;
  search?: boolean;
  foot?: ReactNode;
  active?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  const searching = !!search && options.length > 8;
  const query = fold(q.trim());
  const matching = searching && query ? options.filter((o) => foldIncludes(o.label, query)) : options;
  const rows: { value: V | null; label: string }[] = [...(allLabel && !(searching && query) ? [{ value: null, label: allLabel }] : []), ...matching];
  const current = options.find((o) => o.value === value)?.label ?? allLabel ?? '';
  const set = !allLabel || value !== null || !!active;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={'fr-chip tog-chip' + (set ? ' on' : '')}
        data-testid={`filter-chip-${id}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQ('');
          setOpen(!open);
        }}
      >
        <span className="fr-chip-label">{label}</span>
        <span className="fr-chip-val">{current}</span>
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label={label} className="fr-pop tog-chip-pop" testId={`filter-pop-${id}`} keepOnScroll>
          {searching && (
            <div className="fr-search">
              <input className="fr-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label="Search" autoFocus />
            </div>
          )}
          <div className="fr-list">
            {!rows.length && <span className="fr-none">No matches.</span>}
            {rows.map((o) => {
              const on = o.value === value;
              return (
                <button
                  key={o.value ?? '__all'}
                  type="button"
                  className="fr-opt"
                  data-testid="filter-option"
                  data-value={o.value ?? ''}
                  aria-pressed={on}
                  onClick={() => {
                    setOpen(false);
                    if (!on) onPick(o.value);
                  }}
                >
                  <span className="fr-opt-text">{o.label}</span>
                  <span className={'tog-tick' + (on ? ' on' : '')} aria-hidden>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12.5 4.5 4.5L19 7.5" />
                    </svg>
                  </span>
                </button>
              );
            })}
          </div>
          {foot && <div className="fr-foot">{foot}</div>}
        </Popover>
      )}
    </>
  );
}

// The built-in names and their defaults live in store/timeOffRows.ts (one place, CD-582); re-exported for the Time off pages.
export { DEFAULT_NAMES, type TimeOffNames };

/** What the names come from: the settings (`vacationName`, `unpaidLeaveName`) and the default sick leave type (`isDefault`). */
type NamedSettings = ApiTimeOffSettings & { vacationName?: string | null; unpaidLeaveName?: string | null };
type MaybeDefaultType = ApiSickLeaveType & { isDefault?: boolean };

/** The names from the settings and the sick leave types, each falling back to its default while the API doesn't send it. */
export function namesOf(settings: NamedSettings | null | undefined, sickTypes: readonly MaybeDefaultType[] | null | undefined): TimeOffNames {
  const sick = sickTypes?.find((t) => t.isDefault)?.name?.trim();
  return {
    vacation: settings?.vacationName?.trim() || DEFAULT_NAMES.vacation,
    sickLeave: sick || DEFAULT_NAMES.sickLeave,
    unpaidLeave: settings?.unpaidLeaveName?.trim() || DEFAULT_NAMES.unpaidLeave,
  };
}

/**
 * The workspace's names for Vacation, Sick leave and Unpaid leave (`GET /timeoff/settings` and the
 * default sick leave type), wherever a Time off page names them. Until the backend for v1.0.6 sends
 * them, the defaults.
 */
export function useTimeOffNames(): TimeOffNames {
  const settings = useProjectsRead<NamedSettings>(true, () => timeOffApi.settings(), 'timeoff:settings', 'timeOffRev').data;
  const sickTypes = useProjectsRead<MaybeDefaultType[]>(true, () => timeOffApi.sickLeave.types(), 'timeoff:sick-types', 'timeOffRev').data;
  return namesOf(settings, sickTypes);
}

/**
 * A request's type as the pages name it (CD-576): Vacation and Unpaid leave by the workspace's names, a
 * paid or unpaid type with a reason ("Birth of a child", "Maternity leave") by that reason.
 */
export function requestTypeName(r: Pick<ApiTimeOffRequest, 'type' | 'reason'>, names: TimeOffNames): string {
  if (r.type === 'vacation') return names.vacation;
  if (r.type === 'unpaid_leave') return names.unpaidLeave;
  return r.reason?.name ?? (r.type === 'paid_leave' ? 'Paid time off' : 'Unpaid time off');
}

/**
 * A sick leave's sub line in its dialogs (Set end date, Edit, Cancel; CD-576, CD-577): "Sanja Kovač, from
 * 12 Oct 2026, open", or the person and the span once it has an end ("Sanja Kovač, 2 to 4 Feb 2026"). On
 * one's own sick leave the type leads instead of the name ("Sick leave, from 1 Dec 2026, open").
 */
export function sickSub(r: Pick<ApiSickLeave, 'employee' | 'startDate' | 'endDate'>, own?: { typeName: string }): string {
  const when = r.endDate ? sickPeriodLabel(r) : `from ${dayLabel(r.startDate)}, open`;
  return `${own ? own.typeName : r.employee.fullName}, ${when}`;
}
