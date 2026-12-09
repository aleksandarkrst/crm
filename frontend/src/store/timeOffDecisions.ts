// Time off → Decisions (CD-580): the three states a decision shows, the State chip's filter, the year
// choices and the PDF and Sent wording of the table and the phone cards. Pure, so Node's test runner
// reads it as is.

/** The states a decision shows (CD-580, answered 6 Dec): a replaced or outdated version reads Archived. */
export type DecisionView = 'valid' | 'archived' | 'cancelled';
export const DECISION_VIEW_LABEL: Record<DecisionView, string> = { valid: 'Valid', archived: 'Archived', cancelled: 'Cancelled' };

/** What a decision row brings from the API (`ApiDecisionRow`), as far as this page reads it. */
export interface DecisionFacts {
  number: string;
  version: number;
  status: 'queued' | 'running' | 'ready' | 'failed';
  error: string | null;
  state: string;
  emailedTo: string[] | null;
}

/**
 * A stored state as the page shows it. The API reads `superseded` and `outdated` as `archived` once
 * CD-584 is merged; until then the page maps them itself, so both kinds of answer show the same.
 */
export function decisionView(state: string): DecisionView {
  if (state === 'valid') return 'valid';
  if (state === 'cancelled') return 'cancelled';
  return 'archived';
}

/**
 * The table's order (CD-580 review): newest number first, then the higher version first, so a new version
 * sits right above the one it replaced whenever it was made. The API lists versions as they were created.
 */
export function sortDecisions<T extends Pick<DecisionFacts, 'number' | 'version'>>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.number.localeCompare(a.number, 'en', { numeric: true }) || b.version - a.version);
}

/** The decisions the State chip keeps: all of them without a state, else those showing that state; in the table's order. */
export function filterDecisions<T extends Pick<DecisionFacts, 'state' | 'number' | 'version'>>(rows: readonly T[], state: DecisionView | null): T[] {
  const sorted = sortDecisions(rows);
  return state ? sorted.filter((r) => decisionView(r.state) === state) : sorted;
}

/** The Year chip's choices: next year, this year and the two before, newest first. */
export const decisionYears = (thisYear: number): number[] => [thisYear + 1, thisYear, thisYear - 1, thisYear - 2];

/** The State chip's value from the address (`?state=`), or null (All) for anything else. */
export function parseDecisionView(v: string | null | undefined): DecisionView | null {
  return v === 'valid' || v === 'archived' || v === 'cancelled' ? v : null;
}

/** "2026-030" and "version 2" (from version 2 on), or null. */
export const versionLabel = (d: Pick<DecisionFacts, 'version'>): string | null => (d.version > 1 ? `version ${d.version}` : null);

/** The phone card's title: "2026-030, version 2". */
export const decisionTitle = (d: Pick<DecisionFacts, 'number' | 'version'>): string => [d.number, versionLabel(d)].filter(Boolean).join(', ');

/** The PDF column: Ready, Generating (queued or running) or Failed (the error is shown after it). */
export const pdfLabel = (d: Pick<DecisionFacts, 'status'>): string => (d.status === 'ready' ? 'Ready' : d.status === 'failed' ? 'Failed' : 'Generating');

/** The Sent column: "Emailed to a, b"; "Not emailed" once ready and not sent; "-" while generating or failed. */
export function sentLabel(d: Pick<DecisionFacts, 'status' | 'emailedTo'>): string {
  if (d.emailedTo?.length) return `Emailed to ${d.emailedTo.join(', ')}`;
  return d.status === 'ready' ? 'Not emailed' : '-';
}

/**
 * The phone card's last line: "PDF ready, emailed to a, b", "PDF ready, not emailed", "PDF generating"
 * or "PDF failed: the error".
 */
export function pdfLine(d: Pick<DecisionFacts, 'status' | 'error' | 'emailedTo'>): string {
  if (d.status === 'failed') return d.error ? `PDF failed: ${d.error}` : 'PDF failed';
  if (d.status !== 'ready') return 'PDF generating';
  return d.emailedTo?.length ? `PDF ready, emailed to ${d.emailedTo.join(', ')}` : 'PDF ready, not emailed';
}
