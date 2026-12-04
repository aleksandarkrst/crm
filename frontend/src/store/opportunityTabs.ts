/**
 * The Qualification and Products tabs of the opportunity page (CD-557, board C-Opportunity), pure
 * so they can be tested: the toasts a saved qualification field shows, a quantity or price typed in
 * the products table, and the VAT line of the totals.
 */
import { amountProblem, MAX_PRICE, MAX_QTY, quantityProblem } from './dealMath.ts';
import type { DealLine, TaxMode } from './types.ts';

/** The fields of the Qualification tab that save as you type or pick, and their toast once saved. */
export const QUALIFICATION_SAVED = {
  pain: 'Pain saved.',
  painSolution: 'Solution saved.',
  qualificationOther: 'Other saved.',
  sponsorContactId: 'Sponsor saved.',
  powerSponsorContactId: 'Power sponsor saved.',
  qualificationSteps: 'To be qualified saved.',
} as const;

/** The Qualified switch's toast: both changes are on the timeline (the board's words). */
export const qualifiedToast = (on: boolean): string => (on ? 'Marked Qualified. Added to the activity.' : 'No longer Qualified. Added to the activity.');

/** The line under Qualified: who turned it on and when, or what it is for. */
export const qualifiedMeta = (by: string | null, day: string | null): string =>
  by && day ? `Turned on by ${by} on ${day}` : by ? `Turned on by ${by}` : 'Turn on when the opportunity is real. Anyone who can edit it can do this.';

/**
 * A quantity or price typed in the products table: the number to save, or the board's message.
 * Text is refused with "… must be a number" (the price with an example); a value out of range says
 * its limit. "1800,50" is read as 1800.50.
 */
export function lineNumberInput(kind: 'qty' | 'price', raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const text = raw.trim().replace(/^(\d+),(\d{1,2})$/, '$1.$2');
  const problem = kind === 'qty' ? quantityProblem(text, MAX_QTY) : amountProblem(text, 'Price', MAX_PRICE) || (text ? '' : 'Price must be a number');
  if (problem.endsWith('must be a number')) return { ok: false, error: kind === 'qty' ? 'Quantity must be a number.' : 'Price must be a number, for example 1800 or 1800.50.' };
  if (problem) return { ok: false, error: problem + '.' };
  return { ok: true, value: Number(text.replace(/,/g, '')) };
}

/**
 * The VAT line's label: "VAT 20%" when every line has the same rate, "VAT" when they differ (tax is
 * set per line), and null with no tax.
 */
export function vatLabel(lines: Pick<DealLine, 'vat'>[], mode: TaxMode): string | null {
  if (mode === 'none') return null;
  const rates = [...new Set(lines.map((l) => Number(l.vat) || 0))];
  return rates.length === 1 ? `VAT ${rates[0]}%` : 'VAT';
}

/** A line's discount as the table shows it: "10%", "€50.00" (via `money`) or "-" for none. */
export function discountText(l: Pick<DealLine, 'discount' | 'discountKind'>, money: (n: number) => string): string {
  const n = Number(l.discount) || 0;
  if (!n) return '-';
  return l.discountKind === 'percent' ? `${n}%` : money(n);
}
