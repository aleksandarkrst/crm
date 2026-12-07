import type { ApiSickLeaveType, ApiTimeOffPolicy, ApiTimeOffReason, ApiTimeOffSettings } from '../../lib/timeOffApi';

/**
 * Settings → Time off → Time off requests (CD-582): every type people can request in one table. It is
 * a UI-level merge: Vacation (the vacation policies), the workspace's one "Sick leave" type, the paid
 * leave reasons, "Unpaid leave" (the built-in request type) and the other absence reasons. Pure, so
 * `npm test` covers it (frontend/test/requestTypes.test.ts).
 */

export type RequestKind = 'vacation' | 'sick' | 'paid' | 'unpaid';

export const KIND_LABEL: Record<RequestKind, string> = { vacation: 'Vacation', sick: 'Sick leave', paid: 'Paid time off', unpaid: 'Unpaid time off' };

/** The built-ins' names when the workspace hasn't renamed them. */
export const DEFAULT_NAMES = { vacation: 'Vacation', sick: 'Sick leave', unpaid: 'Unpaid leave' } as const;

/** `/timeoff/settings` with the built-ins' names (the backend lane adds them; until then they are missing). */
export type NamedSettings = ApiTimeOffSettings & { vacationName?: string; unpaidLeaveName?: string };
/** A sick leave type with its default flag (the backend lane adds `isDefault`). */
export type SickType = ApiSickLeaveType & { isDefault?: boolean };

export interface RequestTypeRow {
  key: string;
  name: string;
  kind: RequestKind;
  /** Vacation, Sick leave and Unpaid leave: Edit only, never deactivated or deleted. */
  builtIn: boolean;
  days: string;
  limit: string;
  active: boolean;
  /** A paid or unpaid type of the workspace's own. */
  reason?: ApiTimeOffReason;
}

const EMPTY = '-';

/**
 * The workspace's one "Sick leave" type: the default one, else (before the backend marks one) a type
 * called "Sick leave". Null when there is neither.
 */
export function defaultSickType(types: readonly SickType[] | null | undefined): SickType | null {
  if (!types?.length) return null;
  return types.find((t) => t.isDefault) ?? types.find((t) => t.name.trim().toLowerCase() === DEFAULT_NAMES.sick.toLowerCase()) ?? null;
}

/** The built-ins' names: the workspace's own, else the defaults. */
export function builtInNames(settings: NamedSettings | null | undefined, sick: SickType | null): Record<'vacation' | 'sick' | 'unpaid', string> {
  return {
    vacation: settings?.vacationName?.trim() || DEFAULT_NAMES.vacation,
    sick: sick?.name.trim() || DEFAULT_NAMES.sick,
    unpaid: settings?.unpaidLeaveName?.trim() || DEFAULT_NAMES.unpaid,
  };
}

/**
 * The table's rows, in New request's order: Vacation, Sick leave, the paid types, Unpaid leave, then
 * the other unpaid types. `reasons` come in the API's order (kind, then position).
 */
export function requestTypeRows(reasons: readonly ApiTimeOffReason[], names: Record<'vacation' | 'sick' | 'unpaid', string>): RequestTypeRow[] {
  const own = (r: ApiTimeOffReason): RequestTypeRow => {
    const paid = r.kind === 'paid_leave';
    return {
      key: r.id,
      name: r.name,
      kind: paid ? 'paid' : 'unpaid',
      builtIn: false,
      days: paid && r.maxDays !== null ? String(r.maxDays) : EMPTY,
      limit: paid && r.countsTowardLimit ? 'Counts toward it' : EMPTY,
      active: r.active,
      reason: r,
    };
  };
  const builtIn = (key: 'vacation' | 'sick' | 'unpaid', kind: RequestKind, days = EMPTY): RequestTypeRow => ({ key, name: names[key], kind, builtIn: true, days, limit: EMPTY, active: true });
  return [
    builtIn('vacation', 'vacation', 'From the vacation policy'),
    builtIn('sick', 'sick'),
    ...reasons.filter((r) => r.kind === 'paid_leave').map(own),
    builtIn('unpaid', 'unpaid'),
    ...reasons.filter((r) => r.kind === 'other_absence').map(own),
  ];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * A vacation policy in one line (Edit Vacation): "20 days, +1 from 5 years, carry over until 30 June,
 * 38 people"; "at most 25" after the days when capped, "no carry-over", "carry over up to 5 days until 30 June".
 */
export function policyLine(p: Pick<ApiTimeOffPolicy, 'baseDays' | 'maxDays' | 'experienceRules' | 'carryOver' | 'carryOverCap' | 'employees'>): string {
  const parts = [`${p.baseDays} days`];
  if (p.maxDays !== null) parts.push(`at most ${p.maxDays}`);
  for (const r of [...p.experienceRules].sort((a, b) => a.fromYears - b.fromYears)) parts.push(`+${r.extraDays} from ${plural(r.fromYears, 'year', 'years')}`);
  parts.push(!p.carryOver ? 'no carry-over' : p.carryOverCap === null ? 'carry over until 30 June' : `carry over up to ${plural(p.carryOverCap, 'day', 'days')} until 30 June`);
  parts.push(plural(p.employees, 'person', 'people'));
  return parts.join(', ');
}

/** A request type's name as typed, or why it can't be saved. */
export function nameProblem(name: string): string {
  return name.trim() ? '' : 'Give the request type a name';
}

/** Days per occasion as typed: '' is no limit, else 1 to 60. */
export function readDaysPerOccasion(text: string): { days: number | null } | { problem: string } {
  const t = text.trim();
  if (t === '') return { days: null };
  if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > 60) return { problem: 'Days per occasion are 1 to 60, or empty for no limit.' };
  return { days: Number(t) };
}

/** The three years the Holidays dropdown offers: last year, this year and next year. */
export function holidayYears(thisYear: number): number[] {
  return [thisYear - 1, thisYear, thisYear + 1];
}
