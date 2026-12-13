import { BadRequestException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../shared/database/database.service';
import { orgUnits } from '../../shared/database/schema';
import type { JobsService } from '../../shared/events/jobs.service';
import { changeOrg } from './org-changes';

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

/**
 * Puts the employee record of an invitation (`createInvitedEmployee`) in the picked unit, with the
 * manager the org rules give (the unit's lead, else the nearest lead above, else the CEO): the same
 * path as the Person page. Accepting the invitation links this record, so they join in the team.
 * No emails: the person has not joined yet. The record can be one an Admin added by hand (no
 * account yet), which may sit in another unit: it moves, so the caller audits a change. Resolves to
 * whether anything changed (unit or manager).
 */
export async function placeInvitedEmployee(tx: Tx, tenantId: string, employeeId: string, unitId: string, opts: { jobs: JobsService; actorUserId: string | null }): Promise<{ changed: boolean }> {
  const written = await changeOrg(tx, tenantId, [{ employeeId, unitId }], { jobs: opts.jobs, actorUserId: opts.actorUserId, clearLeadRoles: false, emails: false });
  return { changed: written.changed.length > 0 || written.managerChanges.length > 0 };
}
