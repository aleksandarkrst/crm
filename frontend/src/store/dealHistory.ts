// The opportunity's Activity tab (CD-558, board C-Opportunity): one timeline of its activity (calls,
// emails, notes, meetings, moves, documents) and its field changes, as the Company page's History
// merges them (CD-534), each with who did it and when. Pure, so it is unit-tested
// (test/dealHistory.test.ts).
import type { ApiHistoryEntry } from '../lib/api';
import type { LogEntry } from './types';

/** One row: who (null for the system), what they did, and when (an ISO time; just made: on top). */
export interface DealHistoryRow {
  key: string;
  at: string;
  actor: string | null;
  text: string;
}

/**
 * How the tab names an opportunity field (the API's field names). Fields the timeline already says in
 * its own words (a stage move, Marked as lost, Marked Qualified) or that aren't readable as a sentence
 * (discounts, installments, the old fit score) are left out.
 */
export const DEAL_FIELD_LABELS: Record<string, string> = {
  title: 'Name',
  funnelId: 'Funnel',
  companyId: 'Company',
  primaryContactId: 'Primary contact',
  ownerUserId: 'Opportunity owner',
  source: 'Source',
  amount: 'Value',
  currency: 'Currency',
  closeDate: 'Closing date',
  headline: 'Proposal headline',
  need: 'Need',
  constraint: 'Constraint',
  decisionMaker: 'Decision maker',
  discoveryDate: 'Discovery date',
  taxMode: 'Tax',
  sponsorContactId: 'Sponsor',
  powerSponsorContactId: 'Power sponsor',
  pain: 'Pain',
  painSolution: 'Solution',
  qualificationSteps: 'To be qualified',
  qualificationOther: 'Other',
};
const TAX: Record<string, string> = { exclusive: 'Tax exclusive', inclusive: 'Tax inclusive', none: 'No tax' };

/** A value in a sentence: "empty" when there is none, a name when the API gave one, a list joined. */
export function dealValueText(field: string, value: unknown, label: string | null): string {
  if (label) return label;
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return 'empty';
  if (Array.isArray(value)) return value.join(', ');
  if (field === 'taxMode' && typeof value === 'string') return TAX[value] ?? value;
  const text = String(value);
  return text.length > 90 ? text.slice(0, 88) + '…' : text;
}

/** A field change as what was done ("changed Value from 0 to 1200"); null for a row the tab leaves out. */
export function dealChangeText(e: Pick<ApiHistoryEntry, 'action' | 'field' | 'oldValue' | 'newValue' | 'oldLabel' | 'newLabel'>): string | null {
  if (e.action === 'created') return 'created the opportunity';
  if (e.action !== 'updated' || !e.field) return null;
  const name = DEAL_FIELD_LABELS[e.field];
  if (!name) return null;
  return `changed ${name} from ${dealValueText(e.field, e.oldValue, e.oldLabel)} to ${dealValueText(e.field, e.newValue, e.newLabel)}`;
}

/** A timeline entry as its line: the title, then what it says ("Note: Call back on Monday"). */
export function dealActivityText(a: Pick<LogEntry, 'title' | 'detail'>): string {
  const detail = a.detail.trim().replace(/\s+/g, ' ');
  return detail ? `${a.title}: ${detail}` : a.title;
}

/** The activity and the field changes merged, newest first; entries just made (no time yet) on top. */
export function dealHistoryRows(changes: Pick<ApiHistoryEntry, 'id' | 'action' | 'field' | 'oldValue' | 'newValue' | 'oldLabel' | 'newLabel' | 'actor' | 'changedAt'>[], activity: LogEntry[]): DealHistoryRow[] {
  const rows: DealHistoryRow[] = [];
  for (const e of changes) {
    const text = dealChangeText(e);
    if (text) rows.push({ key: 'c' + e.id, at: e.changedAt, actor: e.actor?.name ?? null, text });
  }
  activity.forEach((a, i) => rows.push({ key: 'a' + (a.id ?? i + (a.at ?? '')), at: a.at ?? '9', actor: a.actor, text: dealActivityText(a) }));
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}
