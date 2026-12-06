import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Specs that change the schema while they run (ALTER TABLE and the like, e.g. a migration's statements
 * replayed in a rolled-back transaction). They run alone, after every other file (CD-574): an ALTER
 * TABLE holds an AccessExclusiveLock until its transaction ends, and a request from a spec running
 * beside it that already holds a lock on another table it reads deadlocks with it. The other specs'
 * setup file (test/integration/no-schema-changes.ts) refuses such statements, so a new one lands here.
 */
const SCHEMA_SPECS = ['test/integration/company-status-backfill.spec.ts'];

/**
 * Integration tests: the built API (dist/main.js) against a real, migrated PostgreSQL. The API
 * connects as the non-owner runtime role, so row-level security applies. Run with
 * `npm run test:integration` (see "Tests" in the top-level README).
 */
export default defineConfig({
  test: {
    // Runs once for both projects below: one API and worker for the whole run.
    globalSetup: ['test/integration/global-setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 60_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/integration/**/*.spec.ts'],
          exclude: [...configDefaults.exclude, ...SCHEMA_SPECS],
          setupFiles: ['test/integration/no-schema-changes.ts'],
        },
      },
      {
        extends: true,
        // A higher group order starts once the group above has finished; one file at a time.
        test: { name: 'integration-schema', include: SCHEMA_SPECS, maxWorkers: 1, sequence: { groupOrder: 1 } },
      },
    ],
  },
});
