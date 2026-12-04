/**
 * The New opportunity dialog's rules (CD-556, board C-Pipeline), pure so they can be tested: the
 * optional value as typed, the reason a lead can't be picked, the funnel cards and the toast.
 */
import { boundNum } from './filters.ts';
import { bandShade } from './overview.ts';
import type { Funnel } from './types.ts';

/** The most `deals.amount` holds (numeric(14, 2)). */
const MAX_VALUE = 999_999_999_999;

/**
 * The value as typed, in the workspace currency (its code and symbol may be typed too): empty is no
 * value; "12.500", "12,500", "12 500 €" and "12500,50" are numbers. Returns the amount as the API
 * takes it ("12500.50"), or why it can't be one.
 */
export function dealValueInput(text: string, currency: { code: string; symbol: string } = { code: 'EUR', symbol: '€' }): { ok: true; amount: string | null } | { ok: false; error: string } {
  let t = text.replace(/\s/g, ''); // \s takes the no-break space too
  for (const mark of [currency.symbol, currency.code]) if (mark) t = t.split(mark).join('').split(mark.toLowerCase()).join('');
  if (!t) return { ok: true, amount: null };
  const n = boundNum(t);
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: 'Enter the value as a number, e.g. 12.500.' };
  if (n > MAX_VALUE) return { ok: false, error: 'The value is too large.' };
  return { ok: true, amount: (Math.round(n * 100) / 100).toFixed(2) };
}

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
