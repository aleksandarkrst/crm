/**
 * The Pipeline (CD-535, board C-Pipeline): what a drag does, the Open / Won / Lost pills, and the
 * labels on cards, column headers and table rows. Pure (no React, no store), so it is unit-tested
 * with Node's runner (test/pipeline.test.ts). The Opportunity page (CD-536) moves deals the same way.
 */
import { type FieldFilter, GROUP } from './filters.ts';

/** The Status filter's outcome values (filterFields.ts WON and LOST, which this file can't import). */
const WON = '__won';
const LOST = '__lost';
/** Every pill off: a value no deal has, so an empty Status (which means "any") isn't mistaken for it. */
const NONE = '__none';

// ---------------------------------------------------------------- moves

export interface MoveStage {
  id: string;
  name: string;
  won?: boolean;
}

export type MovePlan =
  /** Dropped where it already is. */
  | { kind: 'stay' }
  /** Refused: the toast says why, and the card stays where it was. */
  | { kind: 'refused'; message: string }
  /** Allowed. `confirm`: dropping on Won with no value asks first, with this text. */
  | { kind: 'move'; forward: boolean; confirm: string | null };

/**
 * What dropping `name` (in stage `from`) on stage `to` does. Back is always allowed; forward checks
 * the gate of the stage it leaves (`blockers`: open to-dos, documentation, a pending approval, the
 * route to Won), and Won with no value asks first (`zero` is the value as the workspace writes 0).
 */
export function planMove(input: { name: string; from: string; to: MoveStage; stages: MoveStage[]; lost: boolean; value: number; zero: string; blockers: () => string[] }): MovePlan {
  const { name, from, to, stages, lost } = input;
  if (to.id === from) return { kind: 'stay' };
  if (lost) return { kind: 'refused', message: `${name} is lost. Reopen it before moving it to another stage.` };
  const forward = stages.findIndex((st) => st.id === to.id) > stages.findIndex((st) => st.id === from);
  if (forward) {
    const blockers = input.blockers();
    if (blockers.length) return { kind: 'refused', message: blockedText(name, to.name, blockers) };
  }
  return { kind: 'move', forward, confirm: to.won && input.value === 0 ? zeroWonText(input.zero) : null };
}

/** The toast of a refused forward move. */
export const blockedText = (name: string, stage: string, blockers: string[]): string => `Can't move ${name} to ${stage}: ${blockers.join('; ')}.`;
/** The toast of a move, with Undo. */
export const movedText = (stage: string): string => `Moved to ${stage}.`;
/** The question before dropping an opportunity worth nothing on Won. */
export const zeroWonText = (zero: string): string => `The value is ${zero}. Add products or a value first, or mark it won anyway.`;

// ---------------------------------------------------------------- the Open / Won / Lost pills

export interface Pills {
  open: boolean;
  won: boolean;
  lost: boolean;
}
export type Pill = keyof Pills;

/**
 * The pills a saved Status filter stands for. The pills write "Open" as the whole group, Won and
 * Lost; older values (single stages, "is not") still read: any open stage ticked turns Open on. No
 * Status at all is every outcome.
 */
export function pillsOf(v: FieldFilter | undefined): Pills {
  const vals = v?.vals ?? [];
  if (!vals.length) return { open: true, won: true, lost: true };
  const open = vals.some((x) => x === GROUP || !x.startsWith('__'));
  const is = { open, won: vals.includes(WON), lost: vals.includes(LOST) };
  return v?.op === 'isnot' ? { open: !is.open, won: !is.won, lost: !is.lost } : is;
}

/** The Status filter to save for these pills. */
export function statusOfPills(p: Pills): FieldFilter {
  const vals = [p.open ? GROUP : '', p.won ? WON : '', p.lost ? LOST : ''].filter(Boolean);
  return { op: 'is', vals: vals.length ? vals : [NONE] };
}

/** Open and Won, the Pipeline's default. */
export const DEFAULT_STATUS: FieldFilter = statusOfPills({ open: true, won: true, lost: false });

/** Whether a deal with this outcome shows under these pills. */
export const pillShows = (p: Pills, outcome: 'open' | 'won' | 'lost'): boolean => p[outcome];

// ---------------------------------------------------------------- labels

/** The red tag of a deal past its stage target: "1 day late", "3 days late", or "3d late" in the table. */
export const lateLabel = (days: number, short = false): string => (short ? `${days}d late` : `${days} ${days === 1 ? 'day' : 'days'} late`);

/** Whole days between two ISO dates (b - a). */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

/** A to-do's due date on a card: "Today", "2 days late", "Tomorrow", else "3 Dec". */
export function dueLabel(due: string, today: string): { text: string; late: boolean } {
  const d = daysBetween(today, due);
  if (d < 0) return { text: lateLabel(-d), late: true };
  if (d === 0) return { text: 'Today', late: false };
  if (d === 1) return { text: 'Tomorrow', late: false };
  return { text: new Date(due + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), late: false };
}

/**
 * The next open to-do a card shows: the open task due first (undated ones after), else the first
 * open to-do of the stage's playbook. Null when nothing is open.
 */
export function nextTodo(tasks: { title: string; due: string; done: boolean }[], stageTodos: string[], today: string): { text: string; due: string; late: boolean } | null {
  const open = tasks.filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const first = open[0];
  if (first) {
    const due = first.due ? dueLabel(first.due, today) : null;
    return { text: first.title, due: due?.text ?? '', late: !!due?.late };
  }
  return stageTodos[0] ? { text: stageTodos[0], due: '', late: false } : null;
}

/** "Ana, 7d" under a column's name: the stage owner's first name and the average days in the stage. */
export function ownerLine(name: string | null, avgDays: number | null): string {
  const first = name?.trim().split(/\s+/)[0] ?? '';
  const days = avgDays === null ? '' : `${Math.round(avgDays)}d`;
  return [first, days].filter(Boolean).join(', ');
}

// ---------------------------------------------------------------- the table

export type TableKey = 'name' | 'stage' | 'owner' | 'value' | 'close' | 'approval' | 'qualified';

export interface TableRow {
  name: string;
  company: string;
  /** Stage order in the funnel; Won after the working stages, Lost after Won. */
  stage: number;
  owner: string;
  value: number;
  /** ISO date, '' when none (sorted last either way). */
  close: string;
  /** Not required, Not requested, Pending approval, Approved: in that order. */
  approval: number;
  qualified: boolean;
}

/** Value, highest first: the table's default (the board). */
export const DEFAULT_SORT: { key: TableKey; dir: 1 | -1 } = { key: 'value', dir: -1 };

/** A new header sorts numbers and dates high to low first, words A to Z; the same header again turns it. */
export const firstDir = (key: TableKey): 1 | -1 => (key === 'value' || key === 'qualified' ? -1 : 1);

/** Compares two rows by a column; an empty closing date is last whichever way it is sorted. */
export function compareRows(a: TableRow, b: TableRow, key: TableKey, dir: 1 | -1): number {
  switch (key) {
    case 'name':
      return dir * (a.name.localeCompare(b.name) || a.company.localeCompare(b.company));
    case 'owner':
      return dir * a.owner.localeCompare(b.owner);
    case 'close':
      if (!a.close || !b.close) return (a.close ? 0 : 1) - (b.close ? 0 : 1);
      return dir * a.close.localeCompare(b.close);
    case 'qualified':
      return dir * (Number(a.qualified) - Number(b.qualified));
    default:
      return dir * (a[key] - b[key]);
  }
}
