// The Contacts list and the New contact dialog (CD-537): the summary line, the default order, and
// which fields a new contact needs. Pure (no React, no store imports), so it is unit-tested with
// Node's runner (test/contactList.test.ts).

/** What the summary line and the default order read of a contact. */
export interface ListedContact {
  name: string;
  /** The company's name, or null for a contact without one (they sort last). */
  company: string | null;
  companyId: string | null;
  buyerRole?: string | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "12 contacts at 5 companies, 3 without a role in the decision". */
export function contactSummary(contacts: Omit<ListedContact, 'name' | 'company'>[]): string {
  const companies = new Set(contacts.map((c) => c.companyId).filter(Boolean)).size;
  const noRole = contacts.filter((c) => !c.buyerRole).length;
  return `${plural(contacts.length, 'contact', 'contacts')} at ${plural(companies, 'company', 'companies')}, ${noRole} without a role in the decision`;
}

const collator = new Intl.Collator('sr-Latn', { sensitivity: 'base' });

/** The default order: by company, then name; contacts without a company come last. */
export function byCompanyThenName(a: ListedContact, b: ListedContact): number {
  if (!a.company !== !b.company) return a.company ? -1 : 1;
  return collator.compare(a.company ?? '', b.company ?? '') || collator.compare(a.name, b.name);
}

/**
 * A column's sort: empty values (no role, no phone, no company) come last whichever way it sorts,
 * then the default order breaks ties.
 */
export function compareColumn(x: string, y: string, dir: 1 | -1): number {
  if (!x !== !y) return x ? -1 : 1;
  return collator.compare(x, y) * dir;
}

/** The fields of the New contact dialog that make a contact complete. */
export type RequiredField = 'name' | 'company' | 'jobTitle' | 'buyerRole';
export const REQUIRED_FIELDS: RequiredField[] = ['name', 'company', 'jobTitle', 'buyerRole'];
/** Of those, the ones a contact can't be created without. */
export const CREATE_NEEDS: RequiredField[] = ['name', 'company'];

export type ContactDraft = Record<RequiredField, string>;

/** The required fields still empty. */
export const emptyRequired = (d: ContactDraft): RequiredField[] => REQUIRED_FIELDS.filter((k) => !d[k].trim());

/** A name and a company are enough to create the contact. */
export const canCreate = (d: ContactDraft): boolean => CREATE_NEEDS.every((k) => !!d[k].trim());

/** The hint under an empty required field, after a try that was refused. */
export const requiredHint = (k: RequiredField): string => (CREATE_NEEDS.includes(k) ? 'Fill this in to create the contact.' : 'Fill this in, or leave the contact incomplete for now.');

export const CREATED = 'Contact created.';
export const CREATED_INCOMPLETE = 'Contact created. It is incomplete until the required fields are in.';

/** The toast once the contact is created. */
export const createdToast = (d: ContactDraft): string => (emptyRequired(d).length ? CREATED_INCOMPLETE : CREATED);
