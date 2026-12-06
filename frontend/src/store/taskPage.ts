// The Task page (CD-566, boards T-*). Pure (no React, no store), so it is unit tested with node.

/** The task tabs (CD-566); the open one is kept in the URL (`?tab=`) as on the Project page, Overview by default. */
// 'files' is hidden (Aleksandar's local check, round 3: as the Project page hides Documents); it goes back after 'time'.
export const TASK_TABS = ['overview', 'people', 'time', 'comments', 'activity'] as const;
export type TaskTab = (typeof TASK_TABS)[number];
export const taskTabOf = (param: string | null): TaskTab => ((TASK_TABS as readonly string[]).includes(param ?? '') ? (param as TaskTab) : 'overview');

// The hour limits on a task can't add up to more than its estimate (CD-566, Aleksandar's local check); the API
// refuses it too (backend hour-limits.ts, the same words).
const h = (hours: number) => String(Math.round(hours * 100) / 100);
export const limitsTotal = (limits: readonly (number | null)[]): number => limits.reduce<number>((a, l) => a + (l ?? 0), 0);

/** A change that takes the total past the estimate (and raises it) is refused; without an estimate anything goes. */
export function limitsProblem(estimate: number | null, before: readonly (number | null)[], after: readonly (number | null)[]): string | null {
  if (estimate == null) return null;
  const total = limitsTotal(after);
  if (total <= estimate + 1e-9 || total <= limitsTotal(before) + 1e-9) return null;
  return `Limits add up to ${h(total)} h, more than the ${h(estimate)} h estimate.`;
}

/** "0.25 h left to share" under the limits; null without an estimate. Limits already over it (a task from before
 *  the rule) say so in the error's words rather than "0 h left" (Bugbot on #272). */
export function roomLeft(estimate: number | null, limits: readonly (number | null)[]): string | null {
  if (estimate == null) return null;
  const total = limitsTotal(limits);
  if (total > estimate + 1e-9) return `Limits add up to ${h(total)} h, more than the ${h(estimate)} h estimate.`;
  return `${h(estimate - total)} h left to share`;
}

/** An estimate below the limits already set is refused; raising or clearing it always goes. `task` is the workspace's
 *  word inside a sentence ("job"), as the API says it. */
export function estimateProblem(next: number | null, current: number | null, limits: readonly (number | null)[], task = 'task'): string | null {
  if (next == null) return null;
  const total = limitsTotal(limits);
  if (total <= next + 1e-9 || (current != null && next >= current)) return null;
  return `The limits on this ${task} add up to ${h(total)} h. Lower them first, or keep the estimate at ${h(total)} h or more.`;
}
