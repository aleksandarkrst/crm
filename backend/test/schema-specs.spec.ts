/**
 * CD-574: the integration specs that run in parallel may not change the schema (changesSchema, the
 * rule no-schema-changes.ts enforces), and a schema spec's rolled-back transaction is tried once more
 * when Postgres picks it as a deadlock's victim (inRolledBackTransaction).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changesSchema, DEADLOCK, inRolledBackTransaction, withoutComments } from './integration/schema-specs';

const migration = (file: string) =>
  readFileSync(join(__dirname, '../drizzle', file), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);

describe('changesSchema', () => {
  it.each([
    'ALTER TABLE "companies" NO FORCE ROW LEVEL SECURITY;',
    'alter table companies add column x int',
    'LOCK companies IN ACCESS EXCLUSIVE MODE',
    'lock table companies',
    'begin; lock companies in share mode',
    'DO $$ BEGIN LOCK companies; END $$',
    'DROP TABLE scratch',
    'ALTER INDEX companies_name_idx RENAME TO companies_name_idx2',
    'drop index companies_name_idx',
    'CREATE INDEX companies_name_idx ON companies (name)',
    'create unique index on companies (pib)',
    'REINDEX TABLE companies',
    'VACUUM FULL companies',
    'vacuum (analyze, full) companies',
    'CLUSTER companies USING companies_pkey',
    'create policy p on companies using (true)',
    'DROP POLICY tenant_isolation ON companies',
    '-- lift FORCE first\nALTER TABLE companies NO FORCE ROW LEVEL SECURITY',
    '/* as the owner */ LOCK companies',
  ])('refuses %j', (sql) => {
    expect(changesSchema(sql)).toBe(true);
  });

  it.each([
    'select * from companies where id = $1',
    'SELECT time_entries_check_lock(OLD)',
    'select lock from time_cards',
    "update notes set text = 'a cluster of sites' where id = $1",
    'truncate audit_logs',
    'VACUUM ANALYZE companies',
    'CREATE TRIGGER refuse BEFORE INSERT ON companies FOR EACH ROW EXECUTE FUNCTION refuse()',
    'DROP TRIGGER IF EXISTS refuse ON companies',
    'select 1 -- then alter table companies',
    '/* drop table companies */ select 1',
  ])('lets %j through', (sql) => {
    expect(changesSchema(sql)).toBe(false);
  });

  it('refuses every statement 0123 lifts FORCE RLS with, and lets 0047’s backfill (people-visibility) through', () => {
    const lifts = migration('0123_company_status_backfill.sql').filter((s) => /NO FORCE ROW LEVEL SECURITY/.test(s));
    expect(lifts).toHaveLength(5);
    for (const s of lifts) expect(changesSchema(s), s).toBe(true);
    expect(changesSchema(migration('0047_employee_created_from_invite.sql')[1]!)).toBe(false);
  });

  it('drops line and block comments', () => {
    expect(withoutComments('select 1 -- note\n/* a\nb */ from t').replace(/\s+/g, ' ').trim()).toBe('select 1 from t');
  });
});

describe('inRolledBackTransaction', () => {
  const fakeDb = () => {
    const sent: string[] = [];
    return { sent, query: async (text: string) => void sent.push(text) };
  };
  const deadlock = () => Object.assign(new Error('deadlock detected'), { code: DEADLOCK });

  it('runs the work once and always rolls back', async () => {
    const db = fakeDb();
    let runs = 0;
    await inRolledBackTransaction(db, async () => void runs++);
    expect(runs).toBe(1);
    expect(db.sent).toEqual(['begin', 'rollback']);
  });

  it('tries once more after a deadlock, in a new transaction', async () => {
    const db = fakeDb();
    let runs = 0;
    await inRolledBackTransaction(db, async () => {
      if (++runs === 1) throw deadlock();
    });
    expect(runs).toBe(2);
    expect(db.sent).toEqual(['begin', 'rollback', 'begin', 'rollback']);
  });

  it('gives up after a second deadlock', async () => {
    const db = fakeDb();
    let runs = 0;
    await expect(
      inRolledBackTransaction(db, async () => {
        runs++;
        throw deadlock();
      }),
    ).rejects.toMatchObject({ code: DEADLOCK });
    expect(runs).toBe(2);
    expect(db.sent).toEqual(['begin', 'rollback', 'begin', 'rollback']);
  });

  it('does not retry any other failure (a failed expectation stays a failure)', async () => {
    const db = fakeDb();
    let runs = 0;
    await expect(
      inRolledBackTransaction(db, async () => {
        runs++;
        throw new Error('expected client, got lead');
      }),
    ).rejects.toThrow('expected client, got lead');
    expect(runs).toBe(1);
    expect(db.sent).toEqual(['begin', 'rollback']);
  });
});
