// Time off → Balances (CD-579): the pure parts of the page, unit-tested in test/timeOffBalances.test.ts.
import type { ApiBalanceRow, BalancesFilters } from '../lib/timeOffApi.ts';

/** "+2", "-3" or "0". */
export const signedDays = (n: number): string => (n > 0 ? `+${n}` : `${n}`);

/** "1 employee", "2 employees". */
export const employeesCount = (n: number): string => `${n} ${n === 1 ? 'employee' : 'employees'}`;

/** The Days field of Adjust balance (spec 6.4): a whole number from -60 to 60, never 0; null when it isn't one. */
export function adjustDays(text: string): number | null {
  const t = text.trim();
  if (!/^[+-]?\d+$/.test(t)) return null;
  const n = Number(t);
  return n === 0 || n < -60 || n > 60 ? null : n;
}

/**
 * The line under a name: the unit and "Start date missing" when it is, joined with a comma; the job
 * title when there's no unit and the start date is known; empty otherwise.
 */
export function rowSubLine(r: Pick<ApiBalanceRow, 'unit' | 'employee'>): string {
  const parts = [r.unit?.name, r.employee.hasStartDate ? null : 'Start date missing'].filter((x): x is string => !!x);
  return parts.length ? parts.join(', ') : (r.employee.jobTitle ?? '');
}

/** The Expiring 30 Jun cell: the carried days still to use by 30 June, "-" when none. */
export const expiringLabel = (carryRemaining: number): string => (carryRemaining > 0 ? String(carryRemaining) : '-');

/** The page's filters from the URL (`year`, `unit`, `manager`, `policy`, `expiring`). */
export function balancesFilters(params: URLSearchParams): BalancesFilters {
  const year = params.get('year');
  return {
    year: year && /^\d{4}$/.test(year) ? Number(year) : undefined,
    unitId: params.get('unit') || undefined,
    managerId: params.get('manager') || undefined,
    policyId: params.get('policy') || undefined,
    expiring: params.get('expiring') === '1',
  };
}

const serbian = new Intl.Collator('sr-Latn', { sensitivity: 'base' });
const lastName = (fullName: string) => fullName.trim().split(/\s+/).pop() ?? '';

/**
 * The rows in Serbian alphabetical order by last name, then by the full name (the API orders by
 * last and first name in code-point order, which puts Đurić after Savić).
 */
export function sortByName<R extends { employee: { fullName: string } }>(rows: readonly R[]): R[] {
  return [...rows].sort((a, b) => serbian.compare(lastName(a.employee.fullName), lastName(b.employee.fullName)) || serbian.compare(a.employee.fullName, b.employee.fullName));
}

/**
 * The Manager chip's values: everyone who manages someone (of all the people, not only the rows on
 * screen, so a picked manager or an empty table never shrinks the list), in Serbian order. The picked
 * one stays listed even when the people aren't read yet, so the chip always names the URL's value.
 */
export function managerOptions(people: readonly { id: string; fullName: string; managerId: string | null }[], picked: string | null): { value: string; label: string }[] {
  const managerIds = new Set(people.map((p) => p.managerId).filter((id): id is string => !!id));
  const out = people.filter((p) => managerIds.has(p.id)).map((p) => ({ value: p.id, label: p.fullName }));
  if (picked && !out.some((o) => o.value === picked)) out.push({ value: picked, label: people.find((p) => p.id === picked)?.fullName ?? 'Unknown manager' });
  return sortByName(out.map((o) => ({ ...o, employee: { fullName: o.label } }))).map(({ value, label }) => ({ value, label }));
}

/** The selected ids still shown (a filter change keeps only rows still in the table). */
export const selectedShown = (selected: ReadonlySet<string>, rows: readonly Pick<ApiBalanceRow, 'employee'>[]): string[] => rows.map((r) => r.employee.id).filter((id) => selected.has(id));
