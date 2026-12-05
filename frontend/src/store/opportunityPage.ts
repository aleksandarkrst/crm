// The Opportunity page (CD-536, board C-Opportunity): its texts and small rules, kept pure so they are unit tested.

/** The page's tabs, in the board's order. Qualification, Products and Documents keep their current cards until CD-536b/c. */
export const OPPORTUNITY_TABS = [
  { key: 'todo', label: 'To-do' },
  { key: 'qualification', label: 'Qualification' },
  { key: 'products', label: 'Products' },
  { key: 'documents', label: 'Documents' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'notes', label: 'Notes' },
  { key: 'activity', label: 'Activity' },
] as const;
export type OpportunityTab = (typeof OPPORTUNITY_TABS)[number]['key'];

/** The tab a link asks for (`?tab=docs` from Today's Review, CD-532), else To-do. */
export const tabFromLink = (param: string | null): OpportunityTab => (param === 'docs' ? 'documents' : 'todo');

/** A blocker as part of a sentence: "Proposal approval is pending" → "proposal approval is pending". */
const inSentence = (b: string): string => b.charAt(0).toLowerCase() + b.slice(1);

/** The toast when a later stage is refused (the spec's "Can't move forward: [what blocks]."). */
export const forwardBlockedText = (blockers: string[]): string => `Can't move forward: ${blockers.map(inSentence).join('; ')}.`;

/** The amber line under the stage bar while the gate holds the opportunity (the spec's words). */
export const lockedText = (blockers: string[]): string => `Locked: ${blockers.map(inSentence).join('; ')}, move it on with the stage bar`;

const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

/** "Target 10 days, in this stage 12 days": either half alone when the other is unknown; '' with neither. */
export function stageTimeText(target: number | null, inStage: number | null): string {
  const parts = [target ? `Target ${days(target)}` : '', inStage !== null ? `in this stage ${days(inStage)}` : ''].filter(Boolean);
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Whole days since an ISO time, by the clock; null without one. */
export function daysSince(iso: string | undefined, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 86_400_000));
}

/** A chevron of the stage bar: done (light green), the current one (green), Won once won, later ones grey. */
export function chevronTone(i: number, current: number, outcome: 'open' | 'won' | 'lost', isWon: boolean): 'done' | 'current' | 'won' | 'later' {
  if (outcome === 'won') return isWon ? 'won' : 'done';
  if (i < current) return 'done';
  if (i === current) return outcome === 'lost' ? 'later' : 'current';
  return 'later';
}

/** "Won today", "Won on 12 Nov 2026", "Lost today": `day` is the workspace's ISO date it closed on, `label` that date as text. */
export function closedText(outcome: 'won' | 'lost', day: string | null, today: string, label: string): string {
  const word = outcome === 'won' ? 'Won' : 'Lost';
  if (!day) return word;
  return day === today ? `${word} today` : `${word} on ${label}`;
}

/** The line under a to-do: "[type], [owner]", without a part that is missing. */
export const todoMeta = (type: string, owner: string | null): string => [type, owner ?? ''].filter(Boolean).join(', ');

/** "2 open", or "All done" when nothing is left (the board's line on the current stage's card). */
export const openLine = (open: number): string => (open ? `${open} open` : 'All done');

/** The line under a to-do left open in an earlier stage: "First touch, left open". */
export const leftOpenMeta = (stage: string): string => `${stage}, left open`;

/** A contact's line in the Contacts card: "[title], [role]". */
export const contactLine = (title: string, role: string): string => [title.trim() === '—' ? '' : title.trim(), role.trim()].filter(Boolean).join(', ');

/** The Sponsor or Power sponsor tag of a contact on this opportunity (Qualification), or null. */
export function sponsorTag(contactId: string | undefined, sponsor: string, power: string): 'Power sponsor' | 'Sponsor' | null {
  if (!contactId) return null;
  if (contactId === power) return 'Power sponsor';
  if (contactId === sponsor) return 'Sponsor';
  return null;
}
