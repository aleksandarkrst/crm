// Pure (no React, no store), so it is unit tested with node: imports carry their .ts extension.
import { compareColumn } from './contactList.ts';
import { amountProblem, FREQUENCIES, MAX_PRICE } from './dealMath.ts';
import type { BillingFrequency, CatalogItem, Lead, State } from './types.ts';

/** The catalog without archived products (CD-539): what the Products page and every product picker offer. */
export const activeCatalog = (s: Pick<State, 'catalog'>): CatalogItem[] => s.catalog.filter((c) => !c.archived);

/**
 * The products a deal's product picker offers: the active catalog, plus the product a line already has
 * when it was archived since (CD-539: it stays on the deals that have it).
 */
export function pickableProducts(s: Pick<State, 'catalog'>, currentId?: string): CatalogItem[] {
  return s.catalog.filter((c) => !c.archived || c.id === currentId);
}

/** How much a product is used: open opportunities that have it, and opportunities won with it this calendar year. */
export interface ProductUse {
  open: number;
  wonThisYear: number;
  /** The open opportunities, for the "In opportunities" drill-down. */
  openIds: string[];
}

/**
 * Per product id (CD-539): "In opportunities" counts open opportunities with the product; "Won this
 * year" counts opportunities won with it whose closing date is from 1 January of `today`'s year to
 * `today` (Aleksandar, 28 Nov: the calendar year, a count of opportunities, not units or revenue).
 */
export function productUse(leads: Pick<Lead, 'id' | 'outcome' | 'closeDate'>[], linesOf: (leadId: string) => { itemId: string }[], today: string): Map<string, ProductUse> {
  const yearStart = today.slice(0, 4) + '-01-01';
  const use = new Map<string, ProductUse>();
  const of = (id: string) => {
    let u = use.get(id);
    if (!u) use.set(id, (u = { open: 0, wonThisYear: 0, openIds: [] }));
    return u;
  };
  for (const lead of leads) {
    const ids = new Set(linesOf(lead.id).map((l) => l.itemId));
    const closed = (lead.closeDate ?? '').slice(0, 10);
    for (const id of ids) {
      if (!id) continue;
      if (lead.outcome === 'open') {
        of(id).open++;
        of(id).openIds.push(lead.id);
      } else if (lead.outcome === 'won' && closed >= yearStart && closed <= today) of(id).wonThisYear++;
    }
  }
  return use;
}

export type BillingTone = 'violet' | 'blue' | 'grey';
/** The billing tag (board C-Products): Yearly violet, Monthly blue, One time grey; weekly and quarterly are blue too. */
export function billingTag(f: BillingFrequency): { label: string; tone: BillingTone } {
  if (f === 'one_time') return { label: 'One time', tone: 'grey' };
  if (f === 'annually') return { label: 'Yearly', tone: 'violet' };
  return { label: FREQUENCIES.find((x) => x.value === f)?.label ?? f, tone: 'blue' };
}

/** "€12,000" (cents only when there are some; `money` and `exact` write the workspace currency) and "per store" from the unit. */
export function priceLabel(c: Pick<CatalogItem, 'price' | 'unit'>, fmt: { money: (n: number) => string; exact: (n: number) => string }): { amount: string; unit: string } {
  const amount = Number.isInteger(c.price) ? fmt.money(c.price) : fmt.exact(c.price);
  const unit = c.unit.trim();
  return { amount, unit: !unit ? '' : /^per\s/i.test(unit) ? unit : 'per ' + unit };
}

export type ProductSortKey = 'name' | 'billing' | 'price' | 'vat' | 'open' | 'won';
export const PRODUCT_COLUMNS: { key: ProductSortKey; label: string; num?: boolean }[] = [
  { key: 'name', label: 'Product' },
  { key: 'billing', label: 'Billing' },
  { key: 'price', label: 'Price excl. VAT', num: true },
  { key: 'vat', label: 'VAT', num: true },
  { key: 'open', label: 'In opportunities', num: true },
  { key: 'won', label: 'Won this year', num: true },
];
const BILLING_ORDER: BillingFrequency[] = ['one_time', 'weekly', 'monthly', 'quarterly', 'annually'];

/**
 * The table's order: as added (oldest first) until a header is clicked; then by that column, the
 * first click ascending for text and descending for numbers (largest first), the next click the
 * other way. Ties keep the added order.
 */
export function sortProducts(items: CatalogItem[], use: Map<string, ProductUse>, sort: { key: ProductSortKey; dir: 1 | -1 } | null): CatalogItem[] {
  const added = (a: CatalogItem, b: CatalogItem) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  if (!sort) return [...items].sort(added);
  const n = (c: CatalogItem): number =>
    sort.key === 'price' ? c.price : sort.key === 'vat' ? c.vat : sort.key === 'open' ? (use.get(c.id)?.open ?? 0) : sort.key === 'won' ? (use.get(c.id)?.wonThisYear ?? 0) : BILLING_ORDER.indexOf(c.frequency);
  return [...items].sort((a, b) => (sort.key === 'name' ? compareColumn(a.name, b.name, sort.dir) : (n(a) - n(b)) * sort.dir) || added(a, b));
}

/** The first direction a header sorts in: names A to Z, numbers largest first, billing one time first. */
export const firstDir = (key: ProductSortKey): 1 | -1 => (key === 'name' || key === 'billing' ? 1 : -1);

/** Why the price can't be saved, or '' (board C-Products wording). */
export function priceProblem(raw: string): string {
  if (!raw.trim()) return 'Enter the price, for example 1800 or 1800.50.';
  const p = amountProblem(raw, 'The price', MAX_PRICE);
  return p.endsWith('must be a number') ? 'Numbers only, for example 1800 or 1800.50.' : p ? p + '.' : '';
}
/** Why the VAT can't be saved, or ''. */
export function vatProblem(raw: string): string {
  if (!raw.trim()) return 'Enter the VAT, for example 20.';
  const p = amountProblem(raw, 'VAT', 100);
  return p.endsWith('must be a number') ? 'Numbers only, for example 20.' : p ? p + '.' : '';
}

/** How many opportunities have the product, open, won or lost alike: an archived product can be deleted only at 0 (CD-539). */
export const opportunitiesWith = (dealLines: Record<string, readonly { itemId: string }[]>, productId: string): number =>
  Object.values(dealLines).filter((lines) => lines.some((l) => l.itemId === productId)).length;

/** Why an archived product can't be deleted, or '' when it can (the API says the same). */
export const deleteBlocker = (name: string, opportunities: number): string =>
  !opportunities ? '' : opportunities === 1 ? `${name} is on 1 opportunity. Remove it from that opportunity first.` : `${name} is on ${opportunities} opportunities. Remove it from them first.`;
