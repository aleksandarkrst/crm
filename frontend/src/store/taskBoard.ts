// The Tasks Kanban (CD-567, board G-MyTasks). Pure (no React, no store), so it is unit tested with node:
// imports carry their .ts extension.
import type { ApiTask, TaskStatus } from '../lib/tasksApi.ts';
import type { FilterField, FilterOption, FilterPerson, FilterValue } from './filters.ts';

/** The columns' dots: To do grey, In progress blue, On hold red, Done green (board G-MyTasks). */
export const STATUS_DOT: Record<TaskStatus, string> = { todo: 'todo', in_progress: 'progress', on_hold: 'hold', done: 'done' };

/** A column's cards: due date first, undated last, then by number. */
export const byDueThenNumber = (a: ApiTask, b: ApiTask): number => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.number - b.number;

/** Put on hold's line under the title, in the workspace's word for a task ("The job stays…", CD-567 QA). */
export const holdDesc = (words: { task: string }): string => `The ${words.task} stays with its assignee. Tell the team why the work is paused.`;

/** The toast when someone who only sees a task tries to move it (board or Task page). */
export const cannotChangeText = (words: { task: string }): string => `You can see this ${words.task} but not change it`;

/** The column's estimated hours (all its cards' estimates). */
export const estimateOf = (tasks: readonly ApiTask[]): number => tasks.reduce((a, t) => a + (t.estimateHours ?? 0), 0);

/** "12", "7.5": hours without trailing zeros. */
const num = (n: number) => String(Number(n.toFixed(2)));

/** The count: "[N] tasks, [H] h estimated" for the shown tasks (estimates of the open ones only); "1 task" in the singular. */
export function countText(tasks: readonly ApiTask[], words: { task: string; tasks: string }): string {
  const count = `${tasks.length} ${tasks.length === 1 ? words.task : words.tasks}`;
  const est = estimateOf(tasks.filter((t) => t.status !== 'done'));
  return est ? `${count}, ${num(est)} h estimated` : count;
}

/** A card's due tag: none when undated or done; "Late, 9 Oct" once past (the workspace's today); else "Due 13 Oct". */
export function cardDue(t: Pick<ApiTask, 'dueDate' | 'status'>, today: string): { text: string; late: boolean } | null {
  if (!t.dueDate || t.status === 'done') return null;
  const day = new Date(t.dueDate + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return t.dueDate < today ? { text: `Late, ${day}`, late: true } : { text: `Due ${day}`, late: false };
}

/** YYYY-MM-DD `days` after `iso`. */
const plusDays = (iso: string, days: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** What a task is for the Due filter: overdue (before today, not done), due in 7 days (not done), or no due date. */
export function dueKinds(t: Pick<ApiTask, 'dueDate' | 'status'>, today: string): string[] {
  if (!t.dueDate) return ['none'];
  if (t.status === 'done') return [];
  if (t.dueDate < today) return ['overdue'];
  return t.dueDate <= plusDays(today, 7) ? ['week'] : [];
}

const DUE_OPTIONS: FilterOption[] = [
  { id: 'overdue', name: 'Overdue' },
  { id: 'week', name: 'Due in 7 days' },
  { id: 'none', name: 'No due date' },
];

/**
 * The board's filter row (CD-567): Project and Assignee pinned (Assignee matches the people on a task,
 * "Me" among them), Due added with + Filter. `projects` are those with a task the person can see.
 */
export function taskFields(projects: FilterOption[], today: string, projectLabel = 'Project'): FilterField<ApiTask>[] {
  return [
    { id: 'project', label: projectLabel, group: 'Task', kind: 'list', icon: 'list', pinned: true, options: projects, get: (t) => t.projectId },
    { id: 'assignee', label: 'Assignee', group: 'Task', kind: 'person', pinned: true, get: (t) => t.assignees.filter((a) => a.active).map((a) => a.employeeId) },
    { id: 'due', label: 'Due', group: 'Task', kind: 'list', icon: 'date', options: DUE_OPTIONS, get: (t) => dueKinds(t, today) },
  ];
}

export const TASK_FILTERS: FilterValue = { order: ['project', 'assignee'], f: { project: { op: 'is', vals: [] }, assignee: { op: 'is', vals: [] } } };

/** The Assignee chip's people: the active assignees on the visible tasks, by name; "Me" is the filter row's own first row. */
export function assigneePeople(tasks: readonly ApiTask[]): FilterPerson[] {
  const seen = new Map<string, string>();
  for (const t of tasks) for (const a of t.assignees) if (a.active) seen.set(a.employeeId, a.name);
  return [...seen].map(([id, name]) => ({ id, name, sub: '' })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The projects with a task the person can see, by name. */
export function taskProjects(tasks: readonly ApiTask[]): FilterOption[] {
  return [...new Map(tasks.map((t) => [t.projectId, t.projectName]))].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** New task's rule for dates (CD-567): the due date can't be before the start date. */
export const datesProblem = (start: string, due: string): string | null => (start && due && due < start ? "The due date can't be before the start date." : null);
