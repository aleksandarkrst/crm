import { eq, sql } from 'drizzle-orm';
import type { Tx } from '../../shared/database/database.service';
import { sickLeaveTypes, tenants } from '../../shared/database/schema';

/**
 * The workspace's names for the three built-in time off types (CD-584, CD-582): Vacation and Unpaid
 * leave are workspace settings (`tenants.timeoff_vacation_name`, `timeoff_unpaid_leave_name`; null
 * is the default), Sick leave is the name of the default sick leave type. Every text that names the
 * type to a person uses them: emails, refusals, the timesheet's time off rows, Today's status. The
 * vacation decision PDF, its email subject, the CSV headers and the kind names ("Paid time off",
 * "Unpaid time off") don't follow them.
 */
export interface TimeoffNames {
  vacation: string;
  unpaidLeave: string;
  sickLeave: string;
}

export const DEFAULT_TIMEOFF_NAMES: TimeoffNames = { vacation: 'Vacation', unpaidLeave: 'Unpaid leave', sickLeave: 'Sick leave' };

/**
 * A name inside a sentence ("your vacation"), as the texts wrote the defaults: the first letter in
 * lower case, unless the name starts with an abbreviation ("PTO", "HR leave"), which stays as written.
 */
export function midSentence(name: string): string {
  const [a, b] = [name.charAt(0), name.charAt(1)];
  if (b && b !== b.toLowerCase()) return name;
  return a.toLowerCase() + name.slice(1);
}

/** The names, read in the caller's tenant transaction (the sick leave types are behind RLS); without `tenantId`, the transaction's tenant. */
export async function timeoffNames(tx: Tx, tenantId?: string): Promise<TimeoffNames> {
  const [t] = await tx
    .select({ vacation: tenants.timeoffVacationName, unpaidLeave: tenants.timeoffUnpaidLeaveName })
    .from(tenants)
    .where(tenantId ? eq(tenants.id, tenantId) : sql`${tenants.id} = app_current_tenant()`);
  const [sick] = await tx.select({ name: sickLeaveTypes.name }).from(sickLeaveTypes).where(eq(sickLeaveTypes.isDefault, true));
  return { vacation: t?.vacation ?? DEFAULT_TIMEOFF_NAMES.vacation, unpaidLeave: t?.unpaidLeave ?? DEFAULT_TIMEOFF_NAMES.unpaidLeave, sickLeave: sick?.name ?? DEFAULT_TIMEOFF_NAMES.sickLeave };
}
