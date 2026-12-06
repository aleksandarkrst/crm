import { sql } from 'drizzle-orm';
import type { Tx } from '../../shared/database/database.service';
import { tenants } from '../../shared/database/schema';

/** "Work order" → "work order" inside a sentence; an acronym ("RFQ") stays as it is (CD-143). */
export const inSentence = (term: string) => (/^[A-Z][^A-Z]/.test(term) ? term[0]!.toLowerCase() + term.slice(1) : term);

/**
 * What the workspace calls a task, inside a sentence ("task", "job"), for messages the API returns (CD-566). Reads the
 * transaction's own workspace (`withTenant`), as `time-entries.ts` reads its time zone.
 */
export async function taskWord(tx: Tx): Promise<string> {
  const [row] = await tx.select({ task: tenants.taskTerm }).from(tenants).where(sql`${tenants.id} = app_current_tenant()`);
  return inSentence(row?.task ?? 'Task');
}
