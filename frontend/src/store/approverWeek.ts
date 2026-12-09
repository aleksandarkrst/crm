// The Approval week (CD-573, boards AW-*): what the read-only grid marks, and the lines around it.
// Pure (no React, no store), so it is unit tested with node; formatters are passed in.
import type { ApiTimesheetDay, ApiTimesheetRow, ApiWeekHistory, DayStatus } from '../lib/timesheetApi';

type Week = { days: ApiTimesheetDay[]; rows: ApiTimesheetRow[] };
type Change = ApiWeekHistory['changes'][number];

/** How the history names a row (backend approvals.service `rowOf`): "T-12 Inspect engine", "WO-3 Pump", "Data platform (no task)". */
export const historyRowName = (row: Pick<ApiTimesheetRow, 'kind' | 'code' | 'name' | 'path'>) => (row.kind === 'project' ? `${row.path.split(' › ').pop() ?? row.name} (no task)` : `${row.code} ${row.name}`);

/** A day the employee resubmitted after a return, still waiting: its tag reads Resubmitted and its changed cells get the blue ring. */
export const isResubmitted = (day: Pick<ApiTimesheetDay, 'status' | 'resubmittedAt'>) => day.status === 'submitted' && !!day.resubmittedAt;

/** When the day last went back to the employee (returned or unlocked): its changes count from then. */
function backSince(history: ApiWeekHistory, date: string): string | null {
  return (
    history.events
      .filter((e) => e.date === date && (e.kind === 'returned' || e.kind === 'unlocked'))
      .map((e) => e.at)
      .sort()
      .pop() ?? null
  );
}

const TARGET_KIND: Record<string, ApiTimesheetRow['kind']> = { taskId: 'task', workOrderId: 'work_order', projectId: 'project' };

/**
 * The hours each cell of a resubmitted day had before the day was resubmitted (CD-573 "Changed on
 * resubmit"): today's hours minus what the entry changes since the last return or unlock added
 * (entries added, removed, their hours changed, moved to another day or to another task, work order
 * or project). Keyed `rowKey:date`, only cells whose hours differ.
 */
export function changedCells(week: Week, history: ApiWeekHistory | null | undefined): Map<string, { was: number; now: number }> {
  const out = new Map<string, { was: number; now: number }>();
  if (!history) return out;
  for (const day of week.days.filter(isResubmitted)) {
    const since = backSince(history, day.date);
    const changes = history.changes.filter((c) => !since || c.at > since);
    // What the changes added to each row on this day; the row is found by its name, or by its id for the old side of a move.
    const delta = new Map<string, number>();
    const add = (key: string | undefined, minutes: number) => key && delta.set(key, (delta.get(key) ?? 0) + minutes);
    const byName = (c: Change) => week.rows.find((r) => historyRowName(r) === c.row)?.key;
    for (const c of changes) {
      if (c.action === 'created' && c.date === day.date) add(byName(c), c.minutes);
      else if (c.action === 'deleted' && c.date === day.date) add(byName(c), -c.minutes);
      else if (c.action === 'updated' && c.field === 'minutes' && c.date === day.date) add(byName(c), Number(c.to ?? 0) - Number(c.from ?? 0));
      else if (c.action === 'updated' && c.field === 'date') {
        if (c.to === day.date) add(byName(c), c.minutes);
        if (c.from === day.date) add(byName(c), -c.minutes);
      } else if (c.action === 'updated' && c.field && TARGET_KIND[c.field] && c.date === day.date) {
        add(byName(c), c.minutes);
        add(week.rows.find((r) => r.kind === TARGET_KIND[c.field!] && r.id === c.from)?.key, -c.minutes);
      }
    }
    for (const [key, d] of delta) {
      if (!d) continue;
      const now = week.rows.find((r) => r.key === key)?.cells[day.date]?.minutes ?? 0;
      out.set(`${key}:${day.date}`, { was: Math.max(0, now - d), now });
    }
  }
  return out;
}

/**
 * Cells that take the person over their hour limit on a task (CD-149 Warn mode, CD-336): their hours
 * before the week, then day by day; a cell is marked once the running total passes the limit.
 */
export function overLimitCells(week: Week): Set<string> {
  const over = new Set<string>();
  for (const r of week.rows) {
    if (!r.limit) continue;
    let running = r.limit.beforeMinutes ?? r.limit.loggedMinutes - r.minutes;
    for (const d of week.days) {
      const m = r.cells[d.date]?.minutes ?? 0;
      running += m;
      if (m > 0 && running > r.limit.limitMinutes) over.add(`${r.key}:${d.date}`);
    }
  }
  return over;
}

/** A cell's status hover text: "Submitted: waiting for approval", "Rejected: with Luka". */
export function statusText(status: DayStatus, firstName: string): string {
  return { submitted: 'Submitted: waiting for approval', approved: 'Approved: locked', rejected: `Rejected: with ${firstName}`, draft: 'Draft: not submitted' }[status];
}

/** "Mon 5 Oct to Fri 9 Oct" for days in a row, else "Mon 5 Oct and Wed 7 Oct", "Mon 5 Oct, Tue 6 Oct and Thu 8 Oct". */
export function daysText(dates: string[], label: (date: string) => string): string {
  const sorted = dates.slice().sort();
  if (sorted.length === 1) return label(sorted[0]!);
  const consecutive = sorted.every((d, i) => i === 0 || Date.parse(`${d}T00:00:00Z`) - Date.parse(`${sorted[i - 1]}T00:00:00Z`) === 86_400_000);
  if (consecutive && sorted.length > 2) return `${label(sorted[0]!)} to ${label(sorted[sorted.length - 1]!)}`;
  const names = sorted.map(label);
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A sentence ends once: "Wrong task." stays, "Wrong task" gets its period. */
const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/**
 * Who resubmitted the day when it wasn't the employee (CD-317, an Admin on their behalf): the actor of
 * the day's last "resubmitted" event, from the week's history. Null for the employee themselves.
 */
export function resubmittedBy(history: ApiWeekHistory | null | undefined, date: string): string | null {
  const last = history?.events.filter((e) => e.date === date && e.kind === 'resubmitted').sort((a, b) => a.at.localeCompare(b.at)).pop();
  return last?.onBehalf ? (last.actorName ?? null) : null;
}

export interface StripLine {
  dates: string[];
  /** "Wednesday 7 Oct was rejected by Dragan Popović, Mon 12 Oct, 09:10" (bold in the strip). */
  head: string;
  /** The approver's comment, in ink. */
  comment: string;
  /** "Luka resubmitted it on Mon 12 Oct, 10:05: reply", or empty. */
  after: string;
  /** The whole line. */
  text: string;
}

/**
 * The strip above the grid (CD-573 "Strip"): one line for days rejected with a comment that are still
 * Rejected or were resubmitted since, without quotes; who and when only when known. Days with the
 * same decision and the same resubmission read as one line ("Mon 5 Oct to Fri 9 Oct were
 * rejected …"), so a week returned whole doesn't repeat its comment five times. `short` is the phone's
 * one-day form: "Rejected by Dragan Popović, Mon 12 Oct, 09:10: comment. Resubmitted Mon 12 Oct, 10:05: reply".
 * `by` names who resubmitted a day when it wasn't the employee ("Marko Ilić resubmitted it on behalf of Luka on …").
 */
export function stripLines(
  days: ApiTimesheetDay[],
  firstName: string,
  fmt: { label: (date: string) => string; long: (date: string) => string; when: (iso: string) => string },
  short = false,
  by: (date: string) => string | null = () => null,
): StripLine[] {
  const shown = days.filter((d) => d.comment && (d.status === 'rejected' || isResubmitted(d)));
  const groups = new Map<string, ApiTimesheetDay[]>();
  for (const d of shown) {
    const key = JSON.stringify([d.status, d.comment, d.returnedBy, d.returnedAt, d.resubmittedAt, d.reply, isResubmitted(d) ? by(d.date) : null]);
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.values()].map((group) => {
    const d = group[0]!;
    const rejectedBy = `${d.returnedBy ? ` by ${d.returnedBy}` : ''}${d.returnedAt ? `, ${fmt.when(d.returnedAt)}` : ''}`;
    const dates = group.map((g) => g.date);
    const head = short ? `Rejected${rejectedBy}` : `${dates.length === 1 ? `${fmt.long(dates[0]!)} was` : `${daysText(dates, fmt.label)} were`} rejected${rejectedBy}`;
    const comment = d.comment!.trim();
    let after = '';
    if (isResubmitted(d)) {
      const other = by(d.date);
      const what = short ? `Resubmitted${other ? ` by ${other} on behalf of ${firstName},` : ''}` : `${other ?? firstName} resubmitted ${dates.length === 1 ? 'it' : 'them'}${other ? ` on behalf of ${firstName}` : ''} on`;
      after = `${what} ${fmt.when(d.resubmittedAt!)}${d.reply ? `: ${d.reply}` : '.'}`;
    }
    return { dates, head, comment: after ? sentence(comment) : comment, after, text: `${head}: ${after ? `${sentence(comment)} ${after}` : comment}` };
  });
}

/**
 * The approval line under the grid (CD-573 "Under the grid"): "Approved by Dragan Popović on Mon 12
 * Oct, 09:30. Approved days are locked." When days were approved at different times, one sentence each
 * naming the days. Null when no day is approved.
 */
export function approvalLine(days: ApiTimesheetDay[], fmt: { label: (date: string) => string; when: (iso: string) => string }): string | null {
  const approved = days.filter((d) => d.status === 'approved');
  if (!approved.length) return null;
  const groups = new Map<string, ApiTimesheetDay[]>();
  for (const d of approved) {
    const key = `${d.approvedBy ?? ''}|${d.approvedAt ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const how = (d: ApiTimesheetDay) => `${d.approvedBy ? ` by ${d.approvedBy}` : ''}${d.approvedAt ? ` on ${fmt.when(d.approvedAt)}` : ''}`;
  if (groups.size === 1) return `Approved${how(approved[0]!)}. Approved days are locked.`;
  return `${[...groups.values()].map((g) => `${daysText(g.map((d) => d.date), fmt.label)} approved${how(g[0]!)}.`).join(' ')} Approved days are locked.`;
}
