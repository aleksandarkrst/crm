/**
 * Setup file of the integration specs that run in parallel (vitest.integration.config.mts, CD-574):
 * they may not change the schema. ALTER TABLE (and LOCK, an index or policy change, REINDEX, VACUUM
 * FULL, CLUSTER) takes a lock its transaction holds until it ends; a request from another spec that
 * already holds a lock on a second table then deadlocks with it (CI, 6 Dec: the 0123 backfill's
 * NO FORCE ROW LEVEL SECURITY against the timesheet tick reading tasks, projects and companies).
 * Such a statement fails here at once, with the way out: SCHEMA_SPECS, which run alone at the end.
 * The rule itself is changesSchema (schema-specs.ts).
 */
import pg from 'pg';
import { changesSchema } from './schema-specs';

const guarded = Symbol.for('crm.integration.noSchemaChanges');

type Query = (...args: unknown[]) => unknown;
const proto = pg.Client.prototype as unknown as { query: Query; [guarded]?: true };
if (!proto[guarded]) {
  const query = proto.query;
  proto.query = function (this: unknown, ...args: unknown[]) {
    const [config] = args;
    const text = typeof config === 'string' ? config : (config as { text?: unknown } | null)?.text;
    if (typeof text === 'string' && changesSchema(text)) {
      throw new Error(
        `This spec changes the schema while other specs run, which can deadlock their requests (CD-574): ` +
          `add it to SCHEMA_SPECS in vitest.integration.config.mts, which run alone after the others.\n${text.trim().slice(0, 200)}`,
      );
    }
    return query.apply(this, args);
  };
  proto[guarded] = true;
}
