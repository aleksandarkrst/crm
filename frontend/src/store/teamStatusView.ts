import type { ApiDayStatus, ApiStatusRow } from '../lib/timesheetApi';
import { fold, foldIncludes } from './filters.ts';

/**
 * Employees → Today's status (CD-591, board HRM-Status): the page's filters, its two tiles and its
 * groups, from the rows of `GET /timesheet/status`. Pure, so `npm test` covers it
 * (test/teamStatusView.test.ts). The filters live in the address, as before the redesign.
 *
 * Sick leave counts as Time off and carries its tag (decided 13 Dec); business trips are not shown
 * anywhere (nothing records one yet), so a `business_trip` row would show as Working.
 */

/** The values of the Status chip, and of a row's tag. */
export type StatusValue = 'working' | 'time_off' | 'public_holiday' | 'non_working' | 'not_employed';

export const STATUS_VALUE_LABEL: Record<StatusValue, string> = {
  working: 'Working',
  time_off: 'Time off',
  public_holiday: 'Public holiday',
  non_working: 'Not a working day',
  not_employed: 'Not employed',
};

/** The Status chip's values in order; Not employed only while former and future employees are shown. */
export const statusOptions = (all: boolean): StatusValue[] => ['working', 'time_off', 'public_holiday', 'non_working', ...(all ? (['not_employed'] as const) : [])];

/** A row's tag: sick leave is Time off, a business trip (never sent today) is Working. */
export function statusValue(status: ApiDayStatus): StatusValue {
  if (status === 'sick_leave') return 'time_off';
  if (status === 'business_trip') return 'working';
  return status;
}

/** The address's `status`, as the chip reads it: an older link's `sick_leave` is Time off; anything unknown is none. */
export function readStatus(raw: string | null, all: boolean): StatusValue | null {
  if (!raw) return null;
  const v = raw === 'sick_leave' ? 'time_off' : raw;
  return (statusOptions(all) as string[]).includes(v) ? (v as StatusValue) : null;
}

export interface StatusFilter {
  q: string;
  department: string | null;
  team: string | null;
  manager: string | null;
  status: StatusValue | null;
  /** Show former and future employees. */
  all: boolean;
  /** Group by department (on by default). */
  grouped: boolean;
}

/** Anything differs from its default (Clear shows). */
export const statusFilterChanged = (f: StatusFilter) => !!f.q.trim() || !!f.department || !!f.team || !!f.manager || !!f.status || f.all || !f.grouped;

/** The people below `managerId` at any depth, from the rows' managers. */
export function subtree(rows: readonly ApiStatusRow[], managerId: string): Set<string> {
  const below = new Map<string, string[]>();
  for (const r of rows) if (r.manager) below.set(r.manager.id, [...(below.get(r.manager.id) ?? []), r.id]);
  const out = new Set<string>();
  const queue = [managerId];
  while (queue.length) {
    for (const id of below.get(queue.shift()!) ?? []) {
      if (out.has(id)) continue;
      out.add(id);
      queue.push(id);
    }
  }
  return out;
}

/** Everything but the Status filter: the tiles count these, so a tile and the table always agree. */
export function scopedRows(rows: readonly ApiStatusRow[], f: StatusFilter): ApiStatusRow[] {
  const inManager = f.manager ? subtree(rows, f.manager) : null;
  const q = fold(f.q.trim());
  return rows.filter(
    (r) =>
      (f.all || r.status !== 'not_employed') &&
      (!f.department || r.department?.id === f.department) &&
      (!f.team || r.team?.id === f.team) &&
      (!inManager || inManager.has(r.id)) &&
      (!q || foldIncludes(r.name, q)),
  );
}

/** The rows the table shows: the scope, then the Status filter. */
export const shownRows = (scoped: readonly ApiStatusRow[], status: StatusValue | null) => (status ? scoped.filter((r) => statusValue(r.status) === status) : [...scoped]);

/** The two tiles: people working and people on time off (sick leave included), each "of N", N the scope. */
export function tileCounts(scoped: readonly ApiStatusRow[]): { working: number; timeOff: number; of: number } {
  let working = 0;
  let timeOff = 0;
  for (const r of scoped) {
    const v = statusValue(r.status);
    if (v === 'working') working += 1;
    else if (v === 'time_off') timeOff += 1;
  }
  return { working, timeOff, of: scoped.length };
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'sr');
/** The distinct units or people, by name. */
export const uniqueByName = <T extends { id: string; name: string }>(items: readonly (T | null)[]) => [...new Map(items.filter((x): x is T => !!x).map((x) => [x.id, x])).values()].sort(byName);

/** The chips' values: the departments and managers of the people loaded, the teams narrowed to the picked department. */
export function chipOptions(rows: readonly ApiStatusRow[], department: string | null) {
  return {
    departments: uniqueByName(rows.map((r) => r.department)),
    teams: uniqueByName(rows.filter((r) => !department || r.department?.id === department).map((r) => r.team)),
    managers: uniqueByName(rows.map((r) => r.manager)),
  };
}

export interface StatusGroup {
  id: string;
  name: string;
  rows: ApiStatusRow[];
}

/**
 * The table's groups: one per department in the chip's order, "No department" last, the empty ones left
 * out; flat, one group with no name. Names sorted inside each.
 */
export function statusGroups(shown: readonly ApiStatusRow[], departments: readonly { id: string; name: string }[], grouped: boolean): StatusGroup[] {
  const sorted = [...shown].sort(byName);
  if (!grouped) return sorted.length ? [{ id: 'all', name: '', rows: sorted }] : [];
  return [...departments.map((d) => ({ id: d.id, name: d.name, rows: sorted.filter((r) => r.department?.id === d.id) })), { id: 'none', name: 'No department', rows: sorted.filter((r) => !r.department) }].filter((g) => g.rows.length > 0);
}

/** The Team cell: the person's team, else their department (a person placed in the department itself), else "-". */
/** The Team column: the team, empty when none (CD-591); in a flat list the department stands in, as no group row names it. */
export const teamCell = (r: Pick<ApiStatusRow, 'team' | 'department'>, grouped: boolean) => r.team?.name ?? (grouped ? '' : (r.department?.name ?? ''));

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The day row's date: "Thursday 10 Dec 2026". */
export const longDate = (date: string) => `${WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]} ${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
