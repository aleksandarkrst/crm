// The Project page (CD-565, boards PR-Overview, PR-Plan-Table, PR-Team, PR-Report, PR-Activity). Pure
// (no React, no store), so it is unit tested with node: imports carry their .ts extension.
import type { ApiProjectMember, ApiProjectStage } from '../lib/projectsApi.ts';
import type { ApiTask, TaskStatus } from '../lib/tasksApi.ts';

/** "23 Oct": a task's dates (day without a leading zero). */
export const shortDay = (iso: string): string => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "15 Mar 2027": the project's finish date. */
export const longDay = (iso: string): string => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** A number of hours without trailing zeros: 24, 7.5. */
export const hoursNum = (n: number): string => String(Number(n.toFixed(2)));

/**
 * A task's due label: "Due 23 Oct", "Late, 25 Sep" (red) once the date is before today (the
 * workspace's), "No due date" without one. On the Plan a done task reads "Done" (`doneAsDone`).
 */
export function dueLabel(t: Pick<ApiTask, 'dueDate' | 'status'>, today: string, doneAsDone = false): { text: string; tone: 'late' | 'muted' | '' } {
  if (doneAsDone && t.status === 'done') return { text: 'Done', tone: 'muted' };
  if (!t.dueDate) return { text: 'No due date', tone: 'muted' };
  const day = shortDay(t.dueDate);
  return t.status !== 'done' && t.dueDate < today ? { text: `Late, ${day}`, tone: 'late' } : { text: `Due ${day}`, tone: '' };
}

const byDue = (a: ApiTask, b: ApiTask) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.number - b.number;

/** Coming up: up to five open tasks, by due date (undated last), then by number. */
export const comingUp = (tasks: readonly ApiTask[], n = 5): ApiTask[] => tasks.filter((t) => t.status !== 'done').sort(byDue).slice(0, n);

/** Under a Coming up row: "In progress, 24 h"; just the stage; or "No stage". */
export function comingUpSub(t: Pick<ApiTask, 'stageName' | 'estimateHours'>): string {
  const est = t.estimateHours != null ? `${hoursNum(t.estimateHours)} h` : null;
  return [t.stageName, est].filter(Boolean).join(', ') || 'No stage';
}

export interface PlanBand {
  id: string;
  label: string;
  tasks: ApiTask[];
  estimate: number;
}

const NO_STAGE = 'none';

/** The Plan's stage bands, in the type's order, "No stage" last; empty stages left out; tasks by number. */
export function planBands(tasks: readonly ApiTask[], stages: readonly Pick<ApiProjectStage, 'id' | 'name'>[]): PlanBand[] {
  const sorted = [...tasks].sort((a, b) => a.number - b.number);
  const cols = [...stages.map((st) => ({ id: st.id, label: st.name })), { id: NO_STAGE, label: 'No stage' }];
  return cols
    .map((c) => {
      // A task in a stage the type no longer has goes with "No stage".
      const rows = sorted.filter((t) => (t.stageId && stages.some((st) => st.id === t.stageId) ? t.stageId : NO_STAGE) === c.id);
      return { id: c.id, label: c.label, tasks: rows, estimate: rows.reduce((a, t) => a + (t.estimateHours ?? 0), 0) };
    })
    .filter((b) => b.tasks.length > 0);
}

/** "3 tasks, 24 h" (the hours only with estimates). */
export function countLine(n: number, estimate: number, words: { task: string; tasks: string }): string {
  const count = `${n} ${n === 1 ? words.task : words.tasks}`;
  return estimate ? `${count}, ${hoursNum(estimate)} h` : count;
}

/** The Plan's toolbar line: "12 tasks, 96 h estimated", or "12 tasks" without estimates. */
export function planHeadline(tasks: readonly ApiTask[], words: { task: string; tasks: string }): string {
  const est = tasks.reduce((a, t) => a + (t.estimateHours ?? 0), 0);
  const count = `${tasks.length} ${tasks.length === 1 ? words.task : words.tasks}`;
  return est ? `${count}, ${hoursNum(est)} h estimated` : count;
}

/** The status tag's class and label (colours in CSS: To do grey, In progress blue, On hold red, Done green). */
export const TASK_TAG: Record<TaskStatus, { label: string; tone: string }> = {
  todo: { label: 'To do', tone: 'todo' },
  in_progress: { label: 'In progress', tone: 'progress' },
  on_hold: { label: 'On hold', tone: 'hold' },
  done: { label: 'Done', tone: 'done' },
};

/** "36 h of 40 h, 90%", the share, and red over 100 % (the Team tab's "Load, all projects"). */
export function loadOf(m: Pick<ApiProjectMember, 'loadHours' | 'weeklyHours'>): { text: string; pct: number; over: boolean } {
  const pct = m.weeklyHours > 0 ? Math.round((m.loadHours / m.weeklyHours) * 100) : 0;
  return { text: `${hoursNum(m.loadHours)} h of ${hoursNum(m.weeklyHours)} h, ${pct}%`, pct, over: pct > 100 };
}

/**
 * The status card's hours: "96 of 640" against the budget (red over it), or "96 h" without one. `fmt`
 * writes minutes as the workspace does ("41.5" or "41:30").
 */
export function hoursUsed(loggedMinutes: number, budgetHours: string | number | null, fmt: (minutes: number) => string): { text: string; over: boolean } {
  if (budgetHours == null) return { text: `${fmt(loggedMinutes)} h`, over: false };
  const budget = Math.round(Number(budgetHours) * 60);
  return { text: `${fmt(loggedMinutes)} of ${fmt(budget)}`, over: loggedMinutes > budget };
}

/** The cancel reasons; "Other" takes a typed reason (CD-565: required, 200 characters at most). */
export const CANCEL_PRESETS = ['Client cancelled', 'Budget cut', 'Scope moved to another project'] as const;
export const OTHER_MAX = 200;

/** The reason to save: a preset, or the typed text for Other; null while there is none to save. */
export function cancelReasonOf(picked: string | null, other: string): string | null {
  if (!picked) return null;
  if (picked !== 'Other') return picked;
  const text = other.trim();
  return text && text.length <= OTHER_MAX ? text : null;
}

/** The Opportunity card's line: "€14,000, won 3 Nov, Ana Petrović" or "€14,000, Proposal, Ana Petrović". */
export function opportunityLine(o: { value: string; outcome: 'open' | 'won' | 'lost'; stage: string; wonOn: string | null; owner: string }): string {
  const middle = o.outcome === 'won' ? (o.wonOn ? `won ${shortDay(o.wonOn.slice(0, 10))}` : 'won') : o.stage;
  return [o.value, middle, o.owner].filter(Boolean).join(', ');
}

/** The project tabs (CD-565); the open one is kept in the URL (`?tab=`), Overview by default. */
export const PROJECT_TABS = ['overview', 'plan', 'team', 'report', 'activity'] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];
export const tabOf = (param: string | null): ProjectTab => (PROJECT_TABS as readonly string[]).includes(param ?? '') ? (param as ProjectTab) : 'overview';
