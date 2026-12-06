// The Project page (CD-565, boards PR-Overview, PR-Plan-Table, PR-Team, PR-Report, PR-Activity). Pure
// (no React, no store), so it is unit tested with node: imports carry their .ts extension.
import type { ApiProjectHealth, ApiProjectMember, ApiProjectStage } from '../lib/projectsApi.ts';
import type { ApiTask, TaskStatus } from '../lib/tasksApi.ts';
import { progressPct, projectTag } from './projectBoard.ts';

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
export function dueLabel(t: Pick<ApiTask, 'dueDate' | 'status'>, today: string): { text: string; tone: 'late' | 'muted' | '' } {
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

/** The project tabs (CD-565); the open one is kept in the URL (`?tab=`), Overview by default; the old `?tab=history` opens Activity. */
export const PROJECT_TABS = ['overview', 'plan', 'team', 'report', 'activity'] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];
export const tabOf = (param: string | null): ProjectTab =>
  param === 'history' ? 'activity' : (PROJECT_TABS as readonly string[]).includes(param ?? '') ? (param as ProjectTab) : 'overview';

/** Days from `from` to `to` (ISO dates), negative when `to` is earlier. */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000);

/** Monday and Sunday of the week `today` is in (ISO dates). */
export function weekOf(today: string): { start: string; end: string } {
  const d = new Date(today + 'T00:00:00Z');
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  const start = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 6);
  return { start, end: d.toISOString().slice(0, 10) };
}

export interface KpiTile {
  label: string;
  value: string;
  sub: string;
  /** The value in a tag colour: red over budget, the health's own colour. */
  valueTone?: 'ok' | 'amber' | 'red';
  /** The note in red (overdue tasks, a late project). */
  red?: boolean;
  testId: string;
}

/**
 * The Overview's KPI tiles (CD-565, Aleksandar's local check): Health, Progress, Hours used, Open tasks, Work orders
 * and Days left, from what the page already reads (they replace the header's health tag and the status card's summary). `fmt` writes minutes as the workspace does.
 */
export function projectKpis(input: {
  health: ApiProjectHealth;
  tasks: readonly Pick<ApiTask, 'status' | 'dueDate'>[];
  loggedMinutes: number;
  budgetHours: string | number | null;
  workOrders: readonly { status: string; scheduledDate: string | null }[];
  endDate: string | null;
  open: boolean;
  today: string;
  fmt: (minutes: number) => string;
  words: { task: string; tasks: string };
}): KpiTile[] {
  const { tasks, today, fmt, words } = input;
  const done = tasks.filter((t) => t.status === 'done').length;
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const overdue = openTasks.filter((t) => !!t.dueDate && t.dueDate < today).length;
  const budget = input.budgetHours == null ? null : Math.round(Number(input.budgetHours) * 60);
  const left = budget == null ? null : budget - input.loggedMinutes;
  const week = weekOf(today);
  const openOrders = input.workOrders.filter((w) => w.status !== 'completed');
  const thisWeek = openOrders.filter((w) => !!w.scheduledDate && w.scheduledDate >= week.start && w.scheduledDate <= week.end).length;
  const days = input.endDate ? daysBetween(today, input.endDate) : null;
  const late = days != null && days < 0 && input.open;
  const health = projectTag({ status: 'open', health: input.health });
  return [
    // Health is changed in Details; the data keeps no date for its last change.
    { label: 'Health', value: health.label, sub: 'Set in Details', valueTone: health.tone === 'grey' ? undefined : health.tone, testId: 'kpi-health' },
    // Done tasks of all, the Projects Kanban card's number (Aleksandar's local check, round 3); the Report counts the same way.
    { label: 'Progress', value: tasks.length ? `${progressPct({ total: tasks.length, done, next: null })}%` : '-', sub: tasks.length ? `${done} of ${tasks.length} ${words.tasks} done` : `No ${words.tasks} yet`, testId: 'kpi-progress' },
    {
      label: 'Hours used',
      value: budget == null ? `${fmt(input.loggedMinutes)} h` : `${fmt(input.loggedMinutes)} of ${fmt(budget)} h`,
      sub: left == null ? 'No budget' : left >= 0 ? `${fmt(left)} h left` : `${fmt(-left)} h over`,
      valueTone: left != null && left < 0 ? 'red' : undefined,
      testId: 'kpi-hours',
    },
    { label: `Open ${words.tasks}`, value: String(openTasks.length), sub: overdue ? `${overdue} overdue` : 'None overdue', red: overdue > 0, testId: 'kpi-open-tasks' },
    { label: 'Work orders', value: String(openOrders.length), sub: `${thisWeek} scheduled this week`, testId: 'kpi-work-orders' },
    {
      label: 'Days left',
      // A late open project has no days left, and its note says by how much, in red (Aleksandar's local check).
      value: days == null ? '-' : String(Math.max(days, 0)),
      sub: late ? `Late by ${-days} ${-days === 1 ? 'day' : 'days'}` : input.endDate ? `Finish ${longDay(input.endDate)}` : 'No end date',
      red: late,
      testId: 'kpi-days-left',
    },
  ];
}

/**
 * What the record title field (TitleField: Project, Task and Work order pages) saves when it is left: the typed name
 * with runs of spaces squeezed and the ends trimmed, or null when there is nothing to save, either because it is empty
 * (the name is required) or because it is the saved name once that is squeezed the same way. Without the second
 * check, focusing and leaving "Klima  Beograd" renamed it to "Klima Beograd" (CD-565 review of #277).
 */
export function titleToSave(draft: string, saved: string): string | null {
  const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();
  const next = squeeze(draft);
  return next && next !== squeeze(saved) ? next : null;
}
