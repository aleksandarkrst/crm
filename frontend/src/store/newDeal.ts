/**
 * The New opportunity dialog's rules (CD-556, board C-Pipeline), pure so they can be tested: the
 * contacts it offers, the reason a lead can't be picked, the funnel cards and the toast.
 */
import { bandShade } from './overview.ts';
import type { Funnel, Person } from './types.ts';

/**
 * The primary contacts the dialog offers: the company's contacts, each once, by name. There is no
 * free-text contact (Aleksandar, CD-556 local check): a new one is made in New contact.
 */
export function companyContactsToPick(people: readonly Person[], companyId: string): Person[] {
  const seen = new Set<string>();
  return people.filter((p) => p.contactId && p.companyId === companyId && !seen.has(p.contactId) && !!seen.add(p.contactId)).sort((x, y) => x.name.localeCompare(y.name));
}

/** A contact's line in the list: job title and role in the decision, else a dash. */
export const contactLine = (jobTitle: string | undefined, buyerRole: string | undefined): string => [jobTitle?.trim(), buyerRole?.trim()].filter(Boolean).join(' · ') || '-';

/** Why a lead in the company list can't be picked: what it still misses, or that it was set back by hand. */
export function leadReason(missing: string[]): string {
  return missing.length ? `Missing: ${missing.join('; ').replace(/\.$/, '')}` : 'Set back to Lead by hand';
}

/** The opportunity's name: what was typed, else the company's name (as the design's "optional"). */
export const dealTitle = (typed: string, companyName: string): string => typed.trim() || companyName;

/** A funnel card: its working stages (before Won, as Settings counts them, CD-518) and the bar over every stage. */
export function funnelCard(f: Funnel, picked: boolean): { count: number; first: string; last: string; bar: { name: string; tone: string }[] } {
  const working = f.stages.filter((st) => !st.won);
  const n = working.length;
  return {
    count: n,
    first: f.stages[0]?.name ?? '',
    last: f.stages[f.stages.length - 1]?.name ?? '',
    // Picked, the stages take the Pipeline's shades (light green to green 700, lime for Won); else grey.
    bar: f.stages.map((st) => ({ name: st.name, tone: picked ? `var(--ov-shade-${bandShade(working.indexOf(st), n, !!st.won).shade})` : 'var(--gs-chip-2)' })),
  };
}

/** "Opportunity created in SMB · New opportunity." */
export const createdToast = (funnel: string, stage: string | undefined): string => `Opportunity created in ${funnel}${stage ? ' · ' + stage : ''}.`;
