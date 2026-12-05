// What the filter row (CD-366) offers on each page: every system and custom field of the page's
// records, and of the records they belong to (a deal's company and contact). Custom fields come
// from their definitions, so a new one shows up without code.
import { type ApiMeeting, type CustomFieldEntity, LOST_REASONS } from '../lib/api';
import { buyerRoleFilterOptions, buyerRoleValue, NO_ROLE } from './buyerRoles';
import { FREQUENCIES } from './dealMath';
import { type FilterField, type FilterOption, type FilterPerson, GROUP } from './filters';
import { MEETING_STATUSES, MEETING_TYPES, STATUS_LABEL } from './meetings';
import { INDUSTRIES, SALE_TYPE_OPTIONS, SOURCES, TEAM_SIZES } from './seed';
import { allPeople, APPROVAL_LABELS, type ApprovalStatus, approvalStatusOf, COMPANY_STATUS_LABELS, companyIdOfPerson, companyLabels, type CompanyRecord, companyRecords, curOf, currencySymbol, customFieldsOf, needsNextStep, salesPeople, stagesFor, valueNum } from './selectors';
import { instantToZoned } from './time';
import type { CatalogItem, Lead, Person, SegKey, State } from './types';

/** Filtered on for a contact with no role in the decision yet (CD-361), shown as "Missing" (buyerRoles.ts). */
export { NO_ROLE };

/** Options from the known values first, then any other value records have, A–Z. */
function optionsOf(known: readonly string[], seen: Iterable<string | null | undefined>): FilterOption[] {
  const extra = [...new Set(seen)].filter((v): v is string => !!v && v !== '—' && !known.includes(v)).sort((a, b) => a.localeCompare(b));
  return [...known, ...extra].map((v) => ({ id: v, name: v }));
}

/** The workspace's members (and former owners) for the person filters; "Me" with my name · title. */
export function filterPeople(s: State, me: string): FilterPerson[] {
  return salesPeople(s).map(({ value: id, label }) => {
    const emp = s.people.employees.find((e) => e.userId === id);
    const role = (id === me ? s.profile.title : '') || emp?.jobTitle || s.team.find((m) => m.id === id)?.role || '';
    return { id, name: label, sub: id === me ? [label, role].filter(Boolean).join(' · ') : [role, emp?.unitName].filter(Boolean).join(' · ') };
  });
}

/** A record type's custom fields, read through the record's id. */
function customFields<R>(s: State, entity: CustomFieldEntity, idOf: (r: R) => string | null | undefined, group: string, prefix: string): FilterField<R>[] {
  return customFieldsOf(s, entity).map<FilterField<R>>((cf) => {
    const raw = (r: R) => {
      const id = idOf(r);
      return id ? s.customValues[entity]?.[id]?.[cf.id] : undefined;
    };
    const base = { id: prefix + 'cf:' + cf.id, label: cf.label, group, custom: true };
    switch (cf.type) {
      case 'select':
        return { ...base, kind: 'list', options: cf.options.map((o) => ({ id: o.id, name: o.label })), get: (r) => (raw(r) === undefined || raw(r) === '' ? null : String(raw(r))) };
      case 'checkbox':
        return { ...base, kind: 'checkbox', get: (r) => raw(r) === true || raw(r) === 'true' };
      case 'number':
        return { ...base, kind: 'number', get: (r) => (raw(r) === undefined || raw(r) === '' ? null : Number(raw(r))) };
      case 'date':
        return { ...base, kind: 'date', get: (r) => (typeof raw(r) === 'string' ? (raw(r) as string) : null) };
      default:
        return { ...base, kind: 'text', get: (r) => (raw(r) === undefined ? '' : String(raw(r))) };
    }
  });
}

/** A record's company fields (CompanyRecord plus its details), the company's custom fields too. */
function companyFields<R>(s: State, toCompany: (r: R) => CompanyRecord | undefined, opts: { group: string; prefix: string; records: CompanyRecord[]; own?: boolean }): FilterField<R>[] {
  const { group, prefix: p, records } = opts;
  const extras = new Map(s.extraCompanies.map((c) => [c.id, c]));
  const extra = (r: R) => extras.get(toCompany(r)?.id);
  const labels = companyLabels(records);
  const text = (id: string, label: string, get: (r: R) => string | undefined): FilterField<R> => ({ id: p + id, label, group, kind: 'text', get: (r) => get(r) ?? '' });
  const fields: FilterField<R>[] = [
    opts.own
      ? text('name', 'Name', (r) => toCompany(r)?.name)
      : { id: p + 'company', label: 'Company', group, kind: 'list', icon: 'company', options: records.map((c) => ({ id: c.id, name: labels.get(c.id) ?? c.name })).sort((a, b) => a.name.localeCompare(b.name)), get: (r) => toCompany(r)?.id },
    { id: p + 'industry', label: 'Industry', group, kind: 'list', options: optionsOf(INDUSTRIES, records.map((c) => c.industry)), get: (r) => toCompany(r)?.industry },
    { id: p + 'hq', label: 'HQ', group, kind: 'list', options: optionsOf([], records.map((c) => c.hq)), get: (r) => toCompany(r)?.hq },
    { id: p + 'size', label: 'Team size', group, kind: 'list', options: optionsOf(TEAM_SIZES, records.map((c) => c.size)), get: (r) => toCompany(r)?.size },
    ...(opts.own ? [{ id: p + 'source', label: 'Source', group, kind: 'list', options: optionsOf(SOURCES, records.map((c) => c.source)), get: (r: R) => toCompany(r)?.source } as FilterField<R>] : []),
    text('pib', 'Company ID', (r) => toCompany(r)?.pib),
    // The company status (CD-358), in its order.
    { id: p + 'status', label: 'Status', group, kind: 'list', icon: 'status', options: (['lead', 'opportunity', 'client', 'past_client', 'not_interested'] as const).map((id) => ({ id, name: COMPANY_STATUS_LABELS[id] })), get: (r) => (toCompany(r) ? (extra(r)?.status ?? 'lead') : undefined) },
    text('mb', 'Matični broj', (r) => extra(r)?.mb),
    text('activityCode', 'Šifra delatnosti', (r) => extra(r)?.activityCode),
    { id: p + 'ownership', label: 'Ownership', group, kind: 'list', options: optionsOf(['Private', 'State'], []), get: (r) => toCompany(r)?.ownership },
    text('address', 'Street', (r) => extra(r)?.address),
    text('city', 'City', (r) => extra(r)?.city),
    text('postalCode', 'Postal code', (r) => extra(r)?.postalCode),
    text('domain', 'Domain', (r) => extra(r)?.domain),
    text('notes', 'Notes', (r) => extra(r)?.notes),
  ];
  return [...fields, ...customFields(s, 'company', (r: R) => toCompany(r)?.id, group, p)];
}

/** A contact's fields (CD-361 details included), and the contact's custom fields. */
function contactFields<R>(s: State, toPerson: (r: R) => Person | undefined, opts: { group: string; prefix: string; own?: boolean }): FilterField<R>[] {
  const { group, prefix: p } = opts;
  const text = (id: string, label: string, get: (x: Person) => string | undefined): FilterField<R> => ({ id: p + id, label, group, kind: 'text', get: (r) => {
    const x = toPerson(r);
    return x ? (get(x) ?? '') : '';
  } });
  const people = allPeople(s);
  return [
    text('name', opts.own ? 'Name' : 'Contact', (x) => x.name),
    text('role', 'Role', (x) => x.role),
    text('email', 'Email', (x) => x.email),
    text('phone', 'Phone', (x) => x.phone),
    text('linkedin', 'LinkedIn', (x) => x.linkedin),
    // An older role (Economic buyer …) is offered while a contact still carries it (buyerRoles.ts).
    { id: p + 'buyerRole', label: 'Buyer role', group, kind: 'list', options: buyerRoleFilterOptions(people.map((x) => x.buyerRole)), get: (r) => (toPerson(r) ? buyerRoleValue(toPerson(r)!.buyerRole) : null) },
    text('orgUnit', 'Org unit', (x) => x.orgUnit),
    { id: p + 'source', label: 'Source', group, kind: 'list', options: optionsOf(SOURCES, people.map((x) => x.source)), get: (r) => toPerson(r)?.source },
    text('influence', 'Influence on the opportunity', (x) => x.influence),
    text('notes', 'Notes', (x) => x.notes),
    { id: p + 'birthday', label: 'Birthday', group, kind: 'date', get: (r) => toPerson(r)?.birthday || null },
    text('spouseName', 'Spouse', (x) => x.spouseName),
    text('children', 'Children', (x) => x.children),
    text('pets', 'Pets', (x) => x.pets),
    ...customFields(s, 'contact', (r: R) => toPerson(r)?.contactId, group, p),
  ];
}

// ---------------------------------------------------------------- pages

/** Status ids for the outcomes; the open stages use their own ids. */
export const WON = '__won';
export const LOST = '__lost';
/** Dots for the open stages, light to dark green (as the board's stage shades). */
const STAGE_DOTS = ['var(--brand-soft-2)', 'var(--stage-done)', 'var(--green-500)', 'var(--brand)', 'var(--forest)'];

/** A deal's Status value: its stage while open, else Won or Lost. */
export const statusOf = (l: Lead): string => (l.outcome === 'lost' ? LOST : l.outcome === 'won' ? WON : l.stage);
/**
 * The Status options of a funnel: its open stages under "Open", then Won and Lost. `null` is every
 * funnel (Overview on "Audience"): each funnel's open stages, named with their funnel when there are several.
 */
export function statusOptions(s: State, funnel: SegKey | null): FilterOption[] {
  const funnels = funnel === null ? Object.values(s.funnels) : [s.funnels[funnel]!];
  const named = funnels.length > 1;
  const dot = (i: number, n: number) => STAGE_DOTS[Math.min(STAGE_DOTS.length - 1, Math.round((i / Math.max(1, n - 1)) * (STAGE_DOTS.length - 1)))];
  return [
    ...funnels.flatMap((f) => {
      const open = stagesFor(s, f.id).filter((st) => !st.won);
      return open.map((st, i) => ({ id: st.id, name: named ? `${st.name} · ${f.label}` : st.name, sub: true, dot: dot(i, open.length) }));
    }),
    { id: WON, name: 'Won', dot: 'var(--lime)', ring: true },
    { id: LOST, name: 'Lost', dot: 'var(--danger)' },
  ];
}
/** Status "Open, Won": the whole "Open" group (whatever stages the funnel has) and Won. */
export const openAndWon = (): string[] => [GROUP, WON];

/**
 * Pipeline and Overview (CD-366): the opportunity's fields, then its company's and its primary
 * contact's. `pinned` are the page's chips; the Status options are the funnel's.
 */
export function opportunityFields(s: State, funnel: SegKey | null, pinned: string[]): FilterField<Lead>[] {
  const records = companyRecords(s);
  const byId = new Map(records.map((c) => [c.id, c]));
  const contacts = new Map(allPeople(s).map((p) => [p.contactId, p]));
  const unit = currencySymbol(curOf(s));
  const g = 'Opportunity';
  const text = (id: string, label: string, get: (l: Lead) => string | undefined): FilterField<Lead> => ({ id, label, group: g, kind: 'text', get: (l) => get(l) ?? '' });
  const fields: FilterField<Lead>[] = [
    { id: 'owner', label: 'Salesperson', group: g, kind: 'person', get: (l) => l.ownerId },
    { id: 'status', label: 'Status', group: g, kind: 'list', icon: 'status', groupLabel: 'Open', options: statusOptions(s, funnel), get: statusOf },
    { id: 'close', label: 'Closing date', group: g, kind: 'date', get: (l) => l.closeDate || null },
    { id: 'value', label: 'Value', group: g, kind: 'number', icon: 'value', unit, get: (l) => valueNum(l.value) },
    { id: 'source', label: 'Source', group: g, kind: 'list', options: optionsOf(SOURCES, s.leads.map((l) => l.source)), get: (l) => l.source },
    // How it is sold (CD-360).
    { id: 'saleType', label: 'Sale type', group: g, kind: 'list', options: SALE_TYPE_OPTIONS, get: (l) => l.saleType || null },
    text('title', 'Opportunity name', (l) => l.title),
    { id: 'stall', label: 'Days since contact', group: g, kind: 'number', get: (l) => l.stall },
    { id: 'late', label: 'Days late', group: g, kind: 'number', get: (l) => l.lateDays },
    { id: 'noNextStep', label: 'No next step', group: g, kind: 'checkbox', get: (l) => needsNextStep(s, l) },
    { id: 'qualified', label: 'Qualified', group: g, kind: 'checkbox', get: (l) => !!l.qualifiedAt },
    // Its proposal's approval (CD-120), whatever the stage.
    { id: 'approval', label: 'Approval status', group: g, kind: 'list', options: (Object.keys(APPROVAL_LABELS) as ApprovalStatus[]).map((id) => ({ id, name: APPROVAL_LABELS[id] })), get: (l) => approvalStatusOf(s, l) },
    text('pain', 'Pain', (l) => l.pain),
    text('solution', 'Solution', (l) => l.painSolution),
    { id: 'lostReason', label: 'Lost reason', group: g, kind: 'list', options: optionsOf(LOST_REASONS, []), get: (l) => (l.outcome === 'lost' ? l.lostReason : null) },
    ...customFields(s, 'deal', (l: Lead) => l.id, g, ''),
    ...companyFields(s, (l: Lead) => byId.get(l.companyId ?? ''), { group: 'Company', prefix: 'company.', records }),
    ...contactFields(s, (l: Lead) => contacts.get(l.contactId ?? undefined), { group: 'Contact', prefix: 'contact.' }),
  ];
  return fields.map((f) => (pinned.includes(f.id) ? { ...f, pinned: true } : f));
}

/** The Companies list's pinned chips, in order (CD-533). */
export const COMPANY_PINNED = ['status', 'owner', 'industry'];

/** Companies: every company field, then the numbers of its opportunities. Status, Company owner and Industry are pinned (CD-533). */
export function companyPageFields(s: State): FilterField<CompanyRecord>[] {
  const records = companyRecords(s);
  const unit = currencySymbol(curOf(s));
  const g = 'Opportunities';
  const own = companyFields(s, (c: CompanyRecord) => c, { group: 'Company', prefix: '', records, own: true });
  const owner: FilterField<CompanyRecord> = { id: 'owner', label: 'Company owner', group: 'Company', kind: 'person', get: (c) => c.companyOwnerId };
  // The pinned ones first, in their order: the row's chips and Clear filters follow this order.
  const pinned = COMPANY_PINNED.map((id) => [owner, ...own].find((f) => f.id === id)!).map((f) => ({ ...f, pinned: true }));
  return [
    ...pinned,
    ...own.filter((f) => !COMPANY_PINNED.includes(f.id)),
    { id: 'stage', label: 'Latest stage', group: g, kind: 'list', icon: 'status', options: optionsOf([], records.map((c) => c.stageName)), get: (c) => c.stageName },
    { id: 'opps', label: 'Opportunities', group: g, kind: 'number', get: (c) => c.oppCount },
    { id: 'openValue', label: 'Open value', group: g, kind: 'number', icon: 'value', unit, get: (c) => c.value },
    { id: 'lifetimeValue', label: 'Lifetime value', group: g, kind: 'number', icon: 'value', unit, get: (c) => c.lifetimeValue },
    { id: 'contacts', label: 'Contacts', group: g, kind: 'number', get: (c) => c.contactCount },
    { id: 'stall', label: 'Days since contact', group: g, kind: 'number', get: (c) => (c.leads.length ? Math.min(...c.leads.map((l) => l.stall || 0)) : null) },
  ];
}

/**
 * Contacts: every contact field, and their company. Company, Role in the decision and Owner are the
 * pinned chips (CD-537), in that order; Owner is the contact's own owner, which starts as its
 * company's owner and can be changed per contact (Aleksandar, 29 Nov).
 */
export function contactPageFields(s: State): FilterField<Person>[] {
  const records = companyRecords(s);
  const labels = companyLabels(records);
  const own = contactFields(s, (p: Person) => p, { group: 'Contact', prefix: '', own: true }).map((f) => (f.id === 'role' ? { ...f, label: 'Job title' } : f));
  const role: FilterField<Person> = { ...own.find((f) => f.id === 'buyerRole')!, label: 'Role in the decision', pinned: true };
  return [
    { id: 'company', label: 'Company', group: 'Company', kind: 'list', icon: 'company', pinned: true, options: records.map((c) => ({ id: c.id, name: labels.get(c.id) ?? c.name })).sort((a, b) => a.name.localeCompare(b.name)), get: (p) => companyIdOfPerson(s, p) },
    role,
    { id: 'owner', label: 'Owner', group: 'Contact', kind: 'person', pinned: true, get: (p) => p.ownerId },
    ...own.filter((f) => f.id !== 'buyerRole'),
  ];
}

/** Products' Status filter: one of these ("All" matches every product). */
export const PRODUCT_STATUSES: FilterOption[] = [
  { id: 'active', name: 'Active' },
  { id: 'archived', name: 'Archived' },
  { id: 'all', name: 'All' },
];

/** Products: the fields of the table, plus name, description and unit; `use` counts its open and won-this-year opportunities. */
export function productFields(s: State, use: { open: (c: CatalogItem) => number; won: (c: CatalogItem) => number }): FilterField<CatalogItem>[] {
  const unit = currencySymbol(curOf(s));
  const g = 'Product';
  return [
    // Billing and Price are pinned (CD-539, board C-Products). Price filters the unit price, which the
    // earlier "Unit price" field did, so it keeps that id; the earlier "price" (unit price × quantity) and
    // "inUse" (every opportunity) meant something else, so a filter saved under them is not reused.
    { id: 'frequency', label: 'Billing', group: g, kind: 'list', pinned: true, options: FREQUENCIES.map((f) => ({ id: f.value, name: f.value === 'annually' ? 'Yearly' : f.label })), get: (c) => c.frequency },
    { id: 'unitPrice', label: 'Price', group: g, kind: 'number', icon: 'value', unit, pinned: true, get: (c) => c.price },
    // Status (Aleksandar, CD-539 local check): Active by default; Archived or All show archived products too.
    { id: 'status', label: 'Status', group: g, kind: 'list', pinned: true, single: true, initial: { op: 'is', vals: ['active'] }, options: PRODUCT_STATUSES, get: (c) => (c.archived ? ['archived', 'all'] : ['active', 'all']) },
    { id: 'name', label: 'Name', group: g, kind: 'text', get: (c) => c.name },
    { id: 'description', label: 'Description', group: g, kind: 'text', get: (c) => c.description },
    { id: 'unit', label: 'Unit', group: g, kind: 'list', options: optionsOf([], s.catalog.map((c) => c.unit)), get: (c) => c.unit },
    { id: 'tax', label: 'VAT', group: g, kind: 'list', options: [...new Set(s.catalog.map((c) => c.vat))].sort((a, b) => a - b).map((v) => ({ id: String(v), name: v + '%' })), get: (c) => String(c.vat) },
    { id: 'openDeals', label: 'In opportunities', group: g, kind: 'number', get: use.open },
    { id: 'won', label: 'Won this year', group: g, kind: 'number', get: use.won },
  ];
}

/** What Today's filters read of a task (store-made and funnel-made ones alike). */
export interface FilterTask {
  title: string;
  ownerId: string | null;
  channelLabel: string;
  /** ISO due date; a funnel task is due today or tomorrow. */
  dueIso: string;
  note: string;
  done: boolean;
  stageName: string;
  companyId: string | null;
}

/**
 * Today: the task's fields, and its opportunity's stage and company. Due and Company are its chips
 * (CD-532); Salesperson is in + Filter, and without it Today shows your own to-dos.
 */
export function taskFields(s: State, tasks: FilterTask[]): FilterField<FilterTask>[] {
  const records = companyRecords(s);
  const labels = companyLabels(records);
  const g = 'Task';
  return [
    { id: 'due', label: 'Due', group: g, kind: 'date', pinned: true, get: (t) => t.dueIso },
    { id: 'company', label: 'Company', group: 'Opportunity', kind: 'list', icon: 'company', pinned: true, options: records.map((c) => ({ id: c.id, name: labels.get(c.id) ?? c.name })).sort((a, b) => a.name.localeCompare(b.name)), get: (t) => t.companyId },
    { id: 'owner', label: 'Salesperson', group: g, kind: 'person', get: (t) => t.ownerId },
    { id: 'type', label: 'Type', group: g, kind: 'list', options: optionsOf([], tasks.map((t) => t.channelLabel)), get: (t) => t.channelLabel },
    { id: 'title', label: 'Title', group: g, kind: 'text', get: (t) => t.title },
    { id: 'note', label: 'Note', group: g, kind: 'text', get: (t) => t.note },
    { id: 'done', label: 'Done', group: g, kind: 'checkbox', get: (t) => t.done },
    { id: 'stage', label: 'Stage', group: 'Opportunity', kind: 'list', icon: 'status', options: optionsOf([], Object.values(s.funnels).flatMap((f) => f.stages.map((st) => st.name))), get: (t) => t.stageName },
  ];
}

/** Calendar: the meeting's fields (the salesperson is its organizer or an internal participant), then its company's. */
export function meetingFields(s: State): FilterField<ApiMeeting>[] {
  const records = companyRecords(s);
  const byId = new Map(records.map((c) => [c.id, c]));
  const tz = s.workspace.timezone;
  const g = 'Meeting';
  const text = (id: string, label: string, get: (m: ApiMeeting) => string | null): FilterField<ApiMeeting> => ({ id, label, group: g, kind: 'text', get: (m) => get(m) ?? '' });
  return [
    // Board C-Meetings (CD-540): People (the organizer and the team on it) and Type (with a client or
    // internal) are pinned; the kind of meeting and its status are added with + Filter.
    { id: 'owner', label: 'People', group: g, kind: 'person', pinned: true, get: (m) => [m.organizerUserId, ...m.participants.filter((p) => p.kind === 'internal').map((p) => p.userId)].filter((id): id is string => !!id) },
    { id: 'kind', label: 'Type', group: g, kind: 'list', pinned: true, options: [{ id: 'client', name: 'With a client', dotClass: 'mk-client' }, { id: 'internal', name: 'Internal', dotClass: 'mk-internal' }], get: (m) => (m.companyId ? 'client' : 'internal') },
    { id: 'type', label: 'Meeting type', group: g, kind: 'list', options: MEETING_TYPES.map((t) => ({ id: t.value, name: t.short, dotClass: 'mt-' + t.value })), get: (m) => m.type },
    { id: 'status', label: 'Status', group: g, kind: 'list', icon: 'status', options: MEETING_STATUSES.map((st) => ({ id: st, name: STATUS_LABEL[st] })), get: (m) => m.status },
    { id: 'date', label: 'Date', group: g, kind: 'date', get: (m) => instantToZoned(m.startsAt, tz).date },
    text('title', 'Title', (m) => m.title),
    text('location', 'Location', (m) => m.location),
    text('agenda', 'Agenda', (m) => m.agenda),
    text('deal', 'Opportunity', (m) => m.dealTitle),
    { id: 'minutes', label: 'Internal minutes', group: g, kind: 'list', options: [{ id: 'missing', name: 'Missing' }, { id: 'recorded', name: 'Recorded' }], get: (m) => m.internalMinutes },
    { id: 'notClosed', label: 'Not closed', group: g, kind: 'checkbox', get: (m) => m.notClosed },
    ...companyFields(s, (m: ApiMeeting) => (m.companyId ? byId.get(m.companyId) : undefined), { group: 'Company', prefix: 'company.', records }),
  ];
}
