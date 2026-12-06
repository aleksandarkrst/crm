/**
 * The rules behind SCHEMA_SPECS in vitest.integration.config.mts (CD-574): which statements the
 * parallel specs may not send (no-schema-changes.ts), and the rolled-back transaction a schema spec
 * runs in. Pure, so the unit suite tests them (test/schema-specs.spec.ts).
 */

/**
 * Statements that take a lock strong enough to deadlock a request from a spec running beside them:
 * table, index and policy changes, LOCK (with or without TABLE), REINDEX, VACUUM FULL and CLUSTER.
 * LOCK and CLUSTER are also plain words, so they count only where a statement starts.
 */
const SCHEMA_CHANGE = new RegExp(
  [
    String.raw`\b(alter|drop)\s+table\b`,
    String.raw`\b(alter|drop)\s+index\b`,
    String.raw`\bcreate\s+(unique\s+)?index\b`,
    String.raw`\b(create|alter|drop)\s+policy\b`,
    String.raw`\breindex\b`,
    String.raw`\bvacuum\s+full\b`,
    String.raw`\bvacuum\s*\([^)]*\bfull\b`,
    String.raw`(^|;|\bbegin\b|\bthen\b|\bloop\b|\$\$)\s*(lock|cluster)\b`,
  ].join('|'),
  'i',
);

/** SQL without its comments (`-- …` to the end of the line and `/* … *\/`), so a comment hides nothing and matches nothing. */
export const withoutComments = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');

/** Whether this SQL changes the schema or takes such a lock (TRUNCATE is left out: the specs try it only as the runtime role, refused before any lock). */
export const changesSchema = (sql: string) => SCHEMA_CHANGE.test(withoutComments(sql));

/** Postgres's "deadlock detected". */
export const DEADLOCK = '40P01';

type Queryable = { query: (text: string) => Promise<unknown> };

/**
 * Runs `work` in a transaction on `db` and always rolls it back. A schema spec runs alone, but the
 * API's worker keeps ticking (the timesheet tick reads tasks, projects and companies) and can still
 * deadlock with its ALTER TABLE; when Postgres picks the spec as the victim, the work is tried once
 * more (it is rolled back either way, so a retry is safe).
 */
export async function inRolledBackTransaction(db: Queryable, work: () => Promise<void>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    await db.query('begin');
    try {
      await work();
      return;
    } catch (err) {
      if (attempt > 1 || (err as { code?: unknown } | null)?.code !== DEADLOCK) throw err;
    } finally {
      await db.query('rollback');
    }
  }
}
