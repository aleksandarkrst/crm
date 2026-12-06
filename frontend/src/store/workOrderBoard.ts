// The Work orders Kanban (CD-568, board W-Kanban). Pure (no React, no store), so it is unit tested with
// node: imports carry their .ts extension.
import type { ApiWorkOrder, WorkOrderStatus } from '../lib/workOrdersApi.ts';
import type { FilterField, FilterOption, FilterPerson, FilterValue } from './filters.ts';

/** The columns' dots (board W-Kanban): Unscheduled grey, Scheduled teal, In progress blue, On hold red, Completed green. */
export const WO_DOT: Record<WorkOrderStatus, string> = { unscheduled: 'todo', scheduled: 'teal', in_progress: 'progress', on_hold: 'hold', completed: 'done' };

/** "8 h 30 min": hours in quarter steps as the work order shows them; '' for none. */
export function durationLabel(hours: number): string {
  const mins = Math.round(hours * 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** The column's total duration ("8 h 30 min"), '' when none. */
export const totalDuration = (orders: readonly Pick<ApiWorkOrder, 'durationHours'>[]): string => durationLabel(orders.reduce((a, w) => a + (w.durationHours ?? 0), 0));

/** The count: "[N] work orders, [U] urgent" (urgent ones not Completed); ", [U] urgent" left out at 0; "1 work order". */
export function countText(orders: readonly Pick<ApiWorkOrder, 'priority' | 'status'>[]): string {
  const n = `${orders.length} ${orders.length === 1 ? 'work order' : 'work orders'}`;
  const urgent = orders.filter((w) => w.priority === 'urgent' && w.status !== 'completed').length;
  return urgent ? `${n}, ${urgent} urgent` : n;
}

const TYPE_OPTIONS: FilterOption[] = [
  { id: 'installation', name: 'Installation' },
  { id: 'repair', name: 'Repair' },
  { id: 'maintenance', name: 'Maintenance' },
  { id: 'inspection', name: 'Inspection' },
];
const PRIORITY_OPTIONS: FilterOption[] = [
  { id: 'urgent', name: 'Urgent' },
  { id: 'normal', name: 'Normal' },
];

/** The filter row (CD-568): Technician ("Me") and Type pinned; Priority and Company with + Filter. */
export function workOrderFields(companies: FilterOption[]): FilterField<ApiWorkOrder>[] {
  return [
    { id: 'technician', label: 'Technician', group: 'Work order', kind: 'person', pinned: true, get: (w) => w.technicians.map((t) => t.employeeId) },
    { id: 'type', label: 'Type', group: 'Work order', kind: 'list', icon: 'list', pinned: true, single: true, options: TYPE_OPTIONS, get: (w) => w.type },
    { id: 'priority', label: 'Priority', group: 'Work order', kind: 'list', icon: 'status', single: true, options: PRIORITY_OPTIONS, get: (w) => w.priority },
    { id: 'company', label: 'Company', group: 'Work order', kind: 'list', icon: 'company', options: companies, get: (w) => w.companyId },
  ];
}

export const WORK_ORDER_FILTERS: FilterValue = { order: ['technician', 'type'], f: { technician: { op: 'is', vals: [] }, type: { op: 'is', vals: [] } } };

/** The technicians on any work order, by name. */
export function technicianPeople(orders: readonly ApiWorkOrder[]): FilterPerson[] {
  const seen = new Map<string, string>();
  for (const w of orders) for (const t of w.technicians) seen.set(t.employeeId, t.name);
  return [...seen].map(([id, name]) => ({ id, name, sub: '' })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The companies that have a work order, by name. */
export function workOrderCompanies(orders: readonly ApiWorkOrder[]): FilterOption[] {
  return [...new Map(orders.map((w) => [w.companyId, w.companyName]))].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** New work order's rule for the schedule: both the date and the start, or neither. */
export const scheduleProblem = (date: string, start: string): string | null => (!!date !== !!start ? 'Set both the date and the start, or neither.' : null);


/** The calendar day of an instant in the workspace's zone (a plain date stays as it is). */
const dayIn = (iso: string, tz?: string): string => {
  if (iso.length <= 10) return iso;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  } catch {
    return iso.slice(0, 10);
  }
};

/** "15.10.2026": the work order page's dates, on the workspace's calendar (Bugbot on #275: not the UTC day). */
export const dotDate = (iso: string, tz?: string): string => {
  const d = dayIn(iso, tz);
  return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
};

/** The Completed notice: "Completed on 15.10.2026. Reopen it to change it." (or "It can no longer be changed." for others). */
export function completedNotice(completedAt: string | null, canSetStatus: boolean, tz?: string): string {
  return `Completed${completedAt ? ` on ${dotDate(completedAt, tz)}` : ''}. ${canSetStatus ? 'Reopen it to change it.' : 'It can no longer be changed.'}`;
}

/** The Details card's Created row: "14.10.2026, Ana Petrović" (the date alone without a name). */
export const createdText = (createdAt: string, by: string | null, tz?: string): string => [dotDate(createdAt, tz), by].filter(Boolean).join(', ');

/** A time entry's span with "to": "10:00 to 11:30" (CD-569, no arrow). */
export const spanText = (start: string, end: string): string => `${start} to ${end}`;

/**
 * Who signs for the customer on the work order page (CD-569, round 3): the name picked or stored, else the site contact,
 * the default until someone else is picked. Names typed before the picker stay as they were.
 */
export const customerOf = (o: Pick<ApiWorkOrder, 'customerName' | 'siteContactName'>): string => o.customerName?.trim() || o.siteContactName?.trim() || '';
