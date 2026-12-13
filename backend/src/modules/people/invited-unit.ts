import { BadRequestException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../shared/database/database.service';
import { orgUnits } from '../../shared/database/schema';
import type { JobsService } from '../../shared/events/jobs.service';
import { changeOrg, loadOrgSnapshot } from './org-changes';
import { unitLedBy } from './org-rules';

export const LOWEST_UNIT_MESSAGE = 'Pick a team at the lowest level of the Org chart.';

/**
 * The team picked in Invite people (CD-590) must be a unit of this workspace with no units inside
 * it. Call before the invitation is written; RLS hides other workspaces' units, so theirs fail too.
 */
export async function assertLowestUnit(tx: Tx, unitId: string): Promise<void> {
  const [unit] = await tx.select({ id: orgUnits.id }).from(orgUnits).where(eq(orgUnits.id, unitId));
  if (!unit) throw new BadRequestException(LOWEST_UNIT_MESSAGE);
  const [child] = await tx.select({ id: orgUnits.id }).from(orgUnits).where(eq(orgUnits.parentId, unitId)).limit(1);
  if (child) throw new BadRequestException(LOWEST_UNIT_MESSAGE);
}

/** What became of the picked team (CD-590), for the Invite dialog's success view. */
export type InvitedPlacement =
  | { placement: 'placed' }
  | { placement: 'kept'; unitName: string | null }
  | { placement: 'none' };

/**
 * Puts the employee record of an invitation (`createInvitedEmployee`) in the picked unit, with the
 * manager the org rules give (the unit's lead, else the nearest lead above, else the CEO): the same
 * path as the Person page. Accepting the invitation links this record, so they join in the team.
 * No emails: the person has not joined yet.
 *
 * Only a record with no unit that leads no unit is placed: a new one, or one an Admin added by hand
 * without a team. A record that already has its place (someone removed from the workspace who stayed
 * with the company, a hand-added record in a unit, a unit's lead) keeps its unit and manager, so a
 * re-invite never moves a lead out of their unit or fails on it ("kept"). Resolves to what happened
 * and whether anything changed (for the audit entry).
 */
export async function placeInvitedEmployee(tx: Tx, tenantId: string, employeeId: string, unitId: string, opts: { jobs: JobsService; actorUserId: string | null }): Promise<InvitedPlacement & { changed: boolean }> {
  const s = await loadOrgSnapshot(tx, tenantId);
  const led = unitLedBy(s, employeeId);
  const current = s.people.get(employeeId)?.unitId ?? null;
  if (led || current) return { placement: 'kept', unitName: (led ?? (current ? s.units.get(current) : undefined))?.name ?? null, changed: false };
  const written = await changeOrg(tx, tenantId, [{ employeeId, unitId }], { jobs: opts.jobs, actorUserId: opts.actorUserId, clearLeadRoles: false, emails: false });
  return { placement: 'placed', changed: written.changed.length > 0 || written.managerChanges.length > 0 };
}
