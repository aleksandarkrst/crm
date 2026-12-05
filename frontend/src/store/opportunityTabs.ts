/**
 * The Qualification and Products tabs of the opportunity page (CD-557, board C-Opportunity), pure
 * so they can be tested: the toasts a saved qualification field shows, a quantity or price typed in
 * the products table, and the VAT line of the totals.
 */
import { amountProblem, MAX_PRICE, MAX_QTY, quantityProblem } from './dealMath.ts';
import type { DealLine, Lead, Person, TaxMode } from './types.ts';

/** The two contact fields of the Qualification tab. */
export type SponsorKey = 'sponsorContactId' | 'powerSponsorContactId';

/**
 * Who the Sponsor and Power sponsor pickers list (CD-557): the opportunity company's contacts, every
 * contact while it has no company, by name. A sponsor from elsewhere (the opportunity moved company)
 * stays listed; one whose contact was deleted since, or isn't loaded, reads "Former contact", not its id.
 */
export function sponsorContacts(people: readonly Person[], lead: Pick<Lead, 'companyId' | SponsorKey>): { value: string; label: string }[] {
  const byContact = new Map<string, string>();
  const picked = [lead.sponsorContactId, lead.powerSponsorContactId].filter(Boolean);
  for (const p of people) {
    const id = p.contactId ?? p.id;
    if (p.name && !byContact.has(id) && (!lead.companyId || p.companyId === lead.companyId || picked.includes(id))) byContact.set(id, p.name);
  }
  for (const id of picked) if (!byContact.has(id)) byContact.set(id, 'Former contact');
  return [...byContact].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The toast once a contact made from a sponsor picker's New contact is saved and picked. */
export const sponsorCreatedToast = (key: SponsorKey, created: string): string => created.replace(/^Contact created\./, `Contact created and set as ${key === 'sponsorContactId' ? 'Sponsor' : 'Power sponsor'}.`);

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

/** The line under Qualified: who turned it on and when (when only, if who isn't known), or what it is for. */
export function qualifiedMeta(by: string | null, day: string | null): string {
  if (by) return day ? `Turned on by ${by} on ${day}` : `Turned on by ${by}`;
  if (day) return `Qualified on ${day}`;
  return 'Turn on when the opportunity is real. Anyone who can edit it can do this.';
}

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
 * The VAT rows of the totals: one per rate, since tax is set per line ("VAT 10%", "VAT 20%"), from
 * each line's tax (`taxes`, parallel to `lines`). None with no tax.
 */
export function vatRows(lines: Pick<DealLine, 'vat'>[], taxes: number[], mode: TaxMode): { label: string; amount: number }[] {
  if (mode === 'none') return [];
  const byRate = new Map<number, number>();
  lines.forEach((l, i) => {
    const rate = Number(l.vat) || 0;
    byRate.set(rate, (byRate.get(rate) ?? 0) + (taxes[i] ?? 0));
  });
  return [...byRate].sort((a, b) => a[0] - b[0]).map(([rate, amount]) => ({ label: `VAT ${rate}%`, amount: Math.round(amount * 100) / 100 }));
}

/** A line's discount as the table shows it: "10%", "€50.00" (via `money`) or "-" for none. */
export function discountText(l: Pick<DealLine, 'discount' | 'discountKind'>, money: (n: number) => string): string {
  const n = Number(l.discount) || 0;
  if (!n) return '-';
  return l.discountKind === 'percent' ? `${n}%` : money(n);
}

/**
 * The Products tab's table saves (CD-557), one after another per opportunity. The API only takes the
 * whole set of lines, so a queued edit starts from what the previous save returned (`saved`), since the
 * store's snapshot only catches up on the next render. That copy lives only while that opportunity has
 * saves queued: a save made outside the queue (the products dialog) records nothing, and once the queue
 * is empty the store's own lines (with everyone's changes) count again. Opportunities queue apart.
 */
export function lineSaveQueue<L>() {
  const chains = new Map<string, Promise<unknown>>();
  const saved = new Map<string, L[]>();
  return {
    /** What the last save returned while saves for this opportunity are queued; otherwise undefined. */
    saved: (id: string): L[] | undefined => saved.get(id),
    /** The lines a queued edit starts from: what the previous queued save returned, else the store's own (`current`). */
    startFrom: (id: string, current: () => L[]): L[] => saved.get(id) ?? current(),
    /** A save's result, kept only while this opportunity has saves queued. */
    record(id: string, lines: L[]): void {
      if (chains.has(id)) saved.set(id, lines);
    },
    /** Runs `task` after this opportunity's earlier saves (failed ones too). */
    run<T>(id: string, task: () => Promise<T>): Promise<T> {
      const next = (chains.get(id) ?? Promise.resolve()).then(task, task);
      chains.set(id, next);
      const done = () => {
        if (chains.get(id) !== next) return;
        chains.delete(id);
        saved.delete(id);
      };
      next.then(done, done);
      return next;
    },
  };
}

/**
 * The message under the products table (CD-557): the first cell's, in table order, keyed
 * `<line id>:qty` or `<line id>:price`. Only lines still on the opportunity count, so a removed
 * line's message (or another opportunity's) doesn't stay behind.
 */
export function productsTableMessage(errors: Record<string, string>, lineIds: readonly string[]): string {
  return lineIds.flatMap((id) => [errors[id + ':qty'], errors[id + ':price']]).find(Boolean) ?? '';
}

/** Billing cycles typed in the Add products dialog (CD-557): 1 to 1000, an empty or zero entry is 1. */
export const clampCycles = (raw: string): number => Math.min(1000, Math.max(1, Number(raw) || 1));

/**
 * What the billing cycles field shows when the cycles change (CD-557). A change that came from the
 * typing keeps the text as typed ("0" while retyping, "2000" until the field is left). A change from
 * elsewhere, such as another recurring product picked on the line, shows the new number.
 */
export const cyclesText = (text: string, cycles: number): string => (clampCycles(text) === cycles ? text : String(cycles));
