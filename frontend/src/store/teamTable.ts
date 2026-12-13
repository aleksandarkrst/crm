import type { ApiOrgUnit, ApiInvitedPlacement } from '../lib/api';
import type { ApiDirectoryRow } from '../lib/orgApi';
import type { TeamMember } from './types';

/**
 * Employees → Team (CD-590): the table's rows and filters, and the Team picker's options in Invite
 * people. Pure, so `npm test` covers it (test/teamTable.test.ts). The rows join `GET /team` (members
 * and pending invitations, each with its employee record) with the people directory (job title,
 * team) and add the people who left (Inactive: a record with no account and no open invitation).
 */

export type TeamStatus = 'active' | 'pending' | 'inactive';
export const TEAM_STATUS_LABEL: Record<TeamStatus, string> = { active: 'Active', pending: 'Pending', inactive: 'Inactive' };
export type TeamRoleId = 'owner' | 'admin' | 'member';
/** The Team chip's "No team" value. */
export const NO_TEAM = '__none';

/** The directory fields the table uses; `workEmail` is the email of someone who left. */
export type TeamDirectoryRow = Pick<ApiDirectoryRow, 'id' | 'fullName' | 'jobTitle' | 'unitId' | 'unitName' | 'status' | 'userId'> & { workEmail?: string | null };
export type TeamUnit = Pick<ApiOrgUnit, 'id' | 'name' | 'parentId' | 'leadEmployeeId' | 'leadName' | 'members'>;

export interface TeamRow {
  key: string;
  kind: 'member' | 'pending' | 'inactive';
  /** The member or invitation behind the row; null for someone who left. */
  member: TeamMember | null;
  /** The employee record: a row opens its Person page. */
  employeeId: string | null;
  name: string;
  self: boolean;
  jobTitle: string | null;
  email: string;
  unitId: string | null;
  unitName: string | null;
  role: TeamMember['role'] | null;
  status: TeamStatus;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'sr', { sensitivity: 'base' });

/** Every row of the table, by name A to Z. */
export function teamRows(team: readonly TeamMember[], directory: readonly TeamDirectoryRow[], selfUserId: string): TeamRow[] {
  const dir = new Map(directory.map((d) => [d.id, d]));
  const linked = new Set(team.map((m) => m.employeeId).filter((id): id is string => !!id));
  const rows: TeamRow[] = team.map((m) => {
    const d = m.employeeId ? dir.get(m.employeeId) : undefined;
    const pending = m.status === 'Invited';
    return {
      key: `${pending ? 'invite' : 'member'}:${m.id}`,
      kind: pending ? 'pending' : 'member',
      member: m,
      employeeId: m.employeeId ?? null,
      // An invitation without names (before CD-318) has only its email: today's "Invitation sent".
      name: pending && m.name === m.email ? 'Invitation sent' : m.name,
      self: !pending && m.id === selfUserId,
      jobTitle: d?.jobTitle ?? null,
      email: m.email,
      unitId: d?.unitId ?? null,
      unitName: d?.unitName ?? null,
      role: m.role,
      status: pending ? 'pending' : 'active',
    };
  });
  for (const d of directory) {
    if (d.status !== 'inactive' || d.userId || linked.has(d.id)) continue;
    rows.push({ key: `left:${d.id}`, kind: 'inactive', member: null, employeeId: d.id, name: d.fullName, self: false, jobTitle: d.jobTitle, email: d.workEmail ?? '', unitId: d.unitId, unitName: d.unitName, role: null, status: 'inactive' });
  }
  return rows.sort(byName);
}

export interface TeamFilter {
  statuses: readonly TeamStatus[];
  role: TeamRoleId | null;
  /** A unit id, NO_TEAM, or null for any. */
  team: string | null;
}
export const DEFAULT_STATUSES: readonly TeamStatus[] = ['active', 'pending'];

export function filterTeamRows(rows: readonly TeamRow[], f: TeamFilter): TeamRow[] {
  return rows.filter(
    (r) =>
      f.statuses.includes(r.status) &&
      (!f.role || r.role?.toLowerCase() === f.role) &&
      (!f.team || (f.team === NO_TEAM ? !r.unitId : r.unitId === f.team)),
  );
}

/** Whether a chip differs from its default (Status: Active and Pending; the others: any), so "Clear" shows. */
export function teamFilterChanged(f: TeamFilter): boolean {
  const statuses = new Set(f.statuses);
  return !!f.role || !!f.team || statuses.size !== DEFAULT_STATUSES.length || DEFAULT_STATUSES.some((s) => !statuses.has(s));
}

// ---------------------------------------------------------------- the Team picker

export interface PickerOption {
  id: string;
  name: string;
  /** The unit it is in ("Delivery"), shown after the name in the field; null at the top. */
  parentName: string | null;
  /** "Lead Nikola Pavlović, 4 people", "No lead yet, 1 person". */
  sub: string;
}
export type PickerEntry = { kind: 'option'; option: PickerOption } | { kind: 'group'; name: string; options: PickerOption[] };

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
export const optionSub = (u: Pick<TeamUnit, 'leadName' | 'leadEmployeeId' | 'members'>) => (u.leadEmployeeId && u.leadName ? `Lead ${u.leadName}, ${people(u.members)}` : `No lead yet, ${people(u.members)}`);

/** The units a person can be invited into: the lowest level, a unit with no units inside it. */
export function lowestUnits<U extends Pick<TeamUnit, 'id' | 'parentId'>>(units: readonly U[]): U[] {
  const parents = new Set(units.map((u) => u.parentId).filter((id): id is string => !!id));
  return units.filter((u) => !parents.has(u.id));
}

/**
 * The picker's list (CD-590 "The Team picker"): only the lowest-level units; one inside another is
 * listed under its parent's name (a group heading), a top-level one on its own. Groups and options by
 * name. The search matches team and department names (a department's name shows all its teams).
 */
export function pickerEntries(units: readonly TeamUnit[], query = ''): PickerEntry[] {
  const q = query.trim().toLocaleLowerCase('sr');
  const byId = new Map(units.map((u) => [u.id, u]));
  const groups = new Map<string, { name: string; options: PickerOption[] }>();
  const out: PickerEntry[] = [];
  for (const u of lowestUnits(units)) {
    const parent = u.parentId ? byId.get(u.parentId) : undefined;
    const option: PickerOption = { id: u.id, name: u.name, parentName: parent?.name ?? null, sub: optionSub(u) };
    if (q && !u.name.toLocaleLowerCase('sr').includes(q) && !(parent && parent.name.toLocaleLowerCase('sr').includes(q))) continue;
    if (!parent) {
      out.push({ kind: 'option', option });
      continue;
    }
    const g = groups.get(parent.id);
    if (g) g.options.push(option);
    else groups.set(parent.id, { name: parent.name, options: [option] });
  }
  for (const g of groups.values()) out.push({ kind: 'group', name: g.name, options: g.options.sort(byName) });
  const nameOf = (e: PickerEntry) => (e.kind === 'option' ? e.option.name : e.name);
  return out.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'sr', { sensitivity: 'base' }));
}

/**
 * The hint under the Team field: who becomes the new person's manager, by the org rules
 * (`managerForUnit`: the unit's lead, else the nearest lead above, else the CEO).
 */
export function managerHint(unitId: string, units: readonly TeamUnit[], names: ReadonlyMap<string, string>, ceoId: string | null): string {
  const byId = new Map(units.map((u) => [u.id, u]));
  const unit = byId.get(unitId);
  if (!unit) return '';
  if (unit.leadEmployeeId) return `${unit.leadName ?? names.get(unit.leadEmployeeId) ?? 'The lead'}, the team's lead, becomes their manager.`;
  const seen = new Set<string>([unit.id]);
  for (let p = unit.parentId ? byId.get(unit.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
    seen.add(p.id);
    if (p.leadEmployeeId) return `The team has no lead yet, so ${p.leadName ?? names.get(p.leadEmployeeId) ?? 'the lead above'} becomes their manager.`;
  }
  const ceo = ceoId ? names.get(ceoId) : undefined;
  return ceo ? `The team has no lead yet, so ${ceo} becomes their manager.` : 'The team has no lead yet, so they start without a manager.';
}

/**
 * The success view's line when the picked team didn't apply (CD-590 review): their record keeps its
 * place on the Org chart, or they left the company before and join without a team.
 */
export function placementNote(placed: ApiInvitedPlacement, firstName: string): string | null {
  const who = firstName || 'This person';
  if (placed.placement === 'kept') return `${who} already has a place on the Org chart${placed.unitName ? ` (${placed.unitName})` : ''}, so it stays as it is. Change it on their page.`;
  if (placed.placement === 'none') return `${who} left the company before, so they join without a team. Set it on their page once they have joined.`;
  return null;
}
