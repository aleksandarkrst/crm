// The Task page (CD-566, boards T-*). Pure (no React, no store), so it is unit tested with node.

/** The task tabs (CD-566); the open one is kept in the URL (`?tab=`) as on the Project page, Overview by default. */
export const TASK_TABS = ['overview', 'people', 'time', 'files', 'comments', 'activity'] as const;
export type TaskTab = (typeof TASK_TABS)[number];
export const taskTabOf = (param: string | null): TaskTab => ((TASK_TABS as readonly string[]).includes(param ?? '') ? (param as TaskTab) : 'overview');
