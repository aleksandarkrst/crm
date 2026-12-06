// The Projects Kanban (CD-564, board S-Projects). Pure (no React, no store), so it is unit tested with
// node: imports carry their .ts extension.
import type { ApiProject, ApiProjectHealth, ApiProjectStatus } from '../lib/projectsApi.ts';
import type { ApiTask } from '../lib/tasksApi.ts';
import type { FilterField, FilterOption, FilterValue } from './filters.ts';

/** A project's tasks as its card shows them: done of all, and the next open one. */
export interface ProjectWork {
  total: number;
  done: number;
  next: ApiTask | null;
}

/** Next = the open task due first, undated last, then by task number (the rule the board had before). */
const byDue = (a: ApiTask, b: ApiTask) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.number - b.number;

/** The tasks the caller can see, per project. */
export function workByProject(tasks: readonly ApiTask[]): Map<string, ProjectWork> {
  const out = new Map<string, ProjectWork>();
  for (const t of tasks) {
    const w = out.get(t.projectId) ?? { total: 0, done: 0, next: null };
    w.total += 1;
    if (t.status === 'done') w.done += 1;
    else if (!w.next || byDue(t, w.next) < 0) w.next = t;
    out.set(t.projectId, w);
  }
  return out;
}

/** "6 Dec": the card's dates (day without a leading zero, the short month). */
export const dayMonth = (iso: string): string => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * The card's "Next:" line: the next open task and its due date, red when that date is before today
 * (the workspace's). A closed project, or one with no open task: "Next: no open tasks".
 */
export function nextLine(p: Pick<ApiProject, 'status'>, work: ProjectWork | undefined, today: string, tasksWord = 'tasks'): { text: string; late: boolean } {
  const t = p.status === 'open' ? work?.next : null;
  if (!t) return { text: `Next: no open ${tasksWord}`, late: false };
  return { text: t.dueDate ? `Next: ${t.name}, ${dayMonth(t.dueDate)}` : `Next: ${t.name}`, late: !!t.dueDate && t.dueDate < today };
}

/** "2 of 6 tasks done", or "No tasks yet" with none. */
export function progressLine(work: ProjectWork | undefined, tasksWord = 'tasks'): string {
  if (!work?.total) return `No ${tasksWord} yet`;
  return `${work.done} of ${work.total} ${tasksWord} done`;
}

/** The progress bar's share, 0 to 100. */
export const progressPct = (work: ProjectWork | undefined): number => (work?.total ? Math.round((work.done / work.total) * 100) : 0);

/** The card's end date: "Finish 15 Mar" (open), "Finished 18 Aug" (completed), "Was due 30 Nov" (cancelled); none without one. */
export function endLine(p: Pick<ApiProject, 'status' | 'endDate'>): string | null {
  if (!p.endDate) return null;
  const d = dayMonth(p.endDate);
  return p.status === 'completed' ? `Finished ${d}` : p.status === 'cancelled' ? `Was due ${d}` : `Finish ${d}`;
}

export type TagTone = 'ok' | 'amber' | 'red' | 'grey';
export const HEALTH_LABEL: Record<ApiProjectHealth, string> = { on_track: 'On track', at_risk: 'At risk', off_track: 'Off track' };
export const STATUS_LABEL: Record<ApiProjectStatus, string> = { open: 'Open', completed: 'Completed', cancelled: 'Cancelled' };
const HEALTH_TONE: Record<ApiProjectHealth, TagTone> = { on_track: 'ok', at_risk: 'amber', off_track: 'red' };

/** An open project shows its health; a completed or cancelled one its status, grey. */
export function projectTag(p: Pick<ApiProject, 'status' | 'health'>): { label: string; tone: TagTone } {
  return p.status === 'open' ? { label: HEALTH_LABEL[p.health], tone: HEALTH_TONE[p.health] } : { label: STATUS_LABEL[p.status], tone: 'grey' };
}

/** "1 project", "4 projects" in the workspace's words. */
export const countOf = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The won-opportunity hint: "1 won opportunity has no project yet: " or "3 won opportunities have no project yet, for example ". */
export function wonHintText(n: number, projectWord = 'project'): string {
  return n === 1 ? `1 won opportunity has no ${projectWord} yet: ` : `${n} won opportunities have no ${projectWord} yet, for example `;
}

const STATUS_OPTIONS: FilterOption[] = (['open', 'completed', 'cancelled'] as const).map((id) => ({ id, name: STATUS_LABEL[id] }));
const HEALTH_OPTIONS: FilterOption[] = (['on_track', 'at_risk', 'off_track'] as const).map((id) => ({ id, name: HEALTH_LABEL[id] }));

/**
 * The board's filter row (CD-564): Lead and Status pinned (Status one at a time, Open to start),
 * Health added with + Filter. The project type is its own chip beside them (one type, required).
 */
export function projectFields(group = 'Project'): FilterField<ApiProject>[] {
  return [
    { id: 'lead', label: 'Lead', group, kind: 'person', pinned: true, get: (p) => p.leadUserId },
    { id: 'status', label: 'Status', group, kind: 'list', icon: 'status', pinned: true, single: true, initial: { op: 'is', vals: ['open'] }, options: STATUS_OPTIONS, get: (p) => p.status },
    { id: 'health', label: 'Health', group, kind: 'list', icon: 'status', options: HEALTH_OPTIONS, get: (p) => p.health },
  ];
}

/** The row to start from (and what Clear filters goes back to): Lead Any, Status Open, no Health. */
export const PROJECT_FILTERS: FilterValue = { order: ['lead', 'status'], f: { lead: { op: 'is', vals: [] }, status: { op: 'is', vals: ['open'] } } };
