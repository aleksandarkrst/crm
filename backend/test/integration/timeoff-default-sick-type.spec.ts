/**
 * The default "Sick leave" type (CD-584, CD-577): migration 0138's data step on a workspace with
 * and without a "Sick leave" type (replayed as the owner in a transaction that is rolled back, so
 * nothing it does stays), and a workspace made by code older than the migration, which gets its
 * default on demand when a record is confirmed without a type.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_MIGRATION_DATABASE_URL } from './env';
import { createTenant, ok, type Session, signIn } from './helpers';
import { asTenantSql, joinAsEmployee } from './people-helpers';
import { inRolledBackTransaction } from './schema-specs';

const statements = readFileSync(join(__dirname, '../../drizzle/0138_default_sick_leave_type.sql'), 'utf8')
  .split('--> statement-breakpoint')
  .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
  .filter(Boolean);

interface TypeRow {
  id: string;
  name: string;
  payer_note: string | null;
  position: number;
  active: boolean;
  is_default: boolean;
}
interface SickType {
  id: string;
  name: string;
  active: boolean;
  isDefault: boolean;
}

let owner: Session;
let emp: Session;
let withType: string;
let withoutType: string;
let older: string;
let olderNamed: string;
let db: Client;
const PAYER = '65%. Employer for the first 30 days, then RFZO.';

beforeAll(async () => {
  [owner, emp] = (await Promise.all(['dst-owner', 'dst-emp'].map((l) => signIn(l)))) as [Session, Session];
  withType = await createTenant(owner, 'Has Sick leave');
  withoutType = await createTenant(owner, 'Has no Sick leave');
  older = await createTenant(owner, 'Older code');
  olderNamed = await createTenant(owner, 'Older code, named');
  db = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL || DEFAULT_MIGRATION_DATABASE_URL });
  await db.connect();
});

afterAll(async () => {
  await db?.end();
});

const typesOf = async (tenant: string) => (await db.query<TypeRow>(`select id, name, payer_note, position, active, is_default from sick_leave_types where tenant_id = $1 order by position, name`, [tenant])).rows;

describe('the 0138 data step', () => {
  it('marks an existing "Sick leave" type, or adds one first; nothing else changes', async () => {
    expect(statements.map((s) => s.split(/\s/)[0])).toEqual(['UPDATE', 'INSERT', 'UPDATE']);
    await inRolledBackTransaction(db, async () => {
      // As before the migration: no default; one workspace already has "Sick leave" (inactive here), the other doesn't.
      await db.query(`update sick_leave_types set is_default = false, active = false, name = 'sick leave' where tenant_id = $1 and is_default`, [withType]);
      // A name the unique index sees as different (a trailing space): matched as the index does, it is left alone.
      await db.query(`insert into sick_leave_types (tenant_id, name, position) values ($1, 'Sick leave ', 9)`, [withType]);
      await db.query(`delete from sick_leave_types where tenant_id = $1 and is_default`, [withoutType]);
      // The unpaid "Other" as before (Aleksandar, 8 Dec): still "Other" in one workspace, renamed by the workspace itself in the other.
      const other = async (tenant: string) => (await db.query<{ id: string; name: string }>("select id, name from timeoff_reasons where tenant_id = $1 and kind = 'other_absence' and name in ('Other unpaid absence', 'Other', 'Family duties')", [tenant])).rows[0]!;
      await db.query("update timeoff_reasons set name = 'Other' where tenant_id = $1 and kind = 'other_absence' and name = 'Other unpaid absence'", [withType]);
      await db.query("update timeoff_reasons set name = 'Family duties' where tenant_id = $1 and kind = 'other_absence' and name = 'Other unpaid absence'", [withoutType]);
      const otherBefore = { with: await other(withType), without: await other(withoutType) };
      expect(otherBefore.with.name).toBe('Other');
      const before = { with: await typesOf(withType), without: await typesOf(withoutType) };
      expect(before.without.map((t) => t.name)).not.toContain('Sick leave');
      for (const s of statements) await db.query(s);
      // Run twice: the second time changes nothing.
      for (const s of statements) await db.query(s);
      const after = { with: await typesOf(withType), without: await typesOf(withoutType) };

      const marked = before.with.find((t) => t.name === 'sick leave')!;
      expect(after.with).toHaveLength(before.with.length);
      expect(after.with.find((t) => t.id === marked.id)).toMatchObject({ name: 'sick leave', is_default: true, active: true });
      expect(after.with.find((t) => t.name === 'Sick leave ')).toMatchObject({ is_default: false });
      expect(after.with.filter((t) => t.id !== marked.id)).toEqual(before.with.filter((t) => t.id !== marked.id));

      expect(after.without).toHaveLength(before.without.length + 1);
      expect(after.without[0]).toMatchObject({ name: 'Sick leave', payer_note: PAYER, position: 0, active: true, is_default: true });
      expect(after.without.slice(1)).toEqual(before.without);
      // "Other" is renamed in place (same row, so requests keep pointing at it); a workspace's own name stays.
      expect(await other(withType)).toEqual({ id: otherBefore.with.id, name: 'Other unpaid absence' });
      expect(await other(withoutType)).toEqual({ id: otherBefore.without.id, name: 'Family duties' });
      // Every workspace has exactly one default.
      const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from tenants t where (select count(*) from sick_leave_types s where s.tenant_id = t.id and s.is_default) <> 1`);
      expect(rows[0]!.n).toBe(0);
    });
  });
});

describe('provisioning', () => {
  it('a new workspace gets "Other unpaid absence", not "Other" (Aleksandar, 8 Dec)', async () => {
    const unpaid = (await ok<{ name: string }[]>('GET', '/timeoff/reasons?kind=other_absence', { token: owner.token, tenant: withType })).map((r) => r.name);
    expect(unpaid).toContain('Other unpaid absence');
    expect(unpaid).not.toContain('Other');
    expect((await ok<{ name: string }[]>('GET', '/timeoff/reasons?kind=paid_leave', { token: owner.token, tenant: withType })).map((r) => r.name)).toContain('Other, by company rules');
  });
});

describe('a workspace made by older code (no default)', () => {
  it('gets "Sick leave" on demand when a record is confirmed without a type', async () => {
    const empId = await joinAsEmployee(owner, older, emp);
    await asTenantSql(older, `delete from sick_leave_types where is_default`);
    expect((await ok<SickType[]>('GET', '/timeoff/sick-leave-types', { token: owner.token, tenant: older })).some((t) => t.isDefault)).toBe(false);
    const r = await ok<{ id: string; status: string; type: { name: string } | null }>('POST', '/timeoff/sick-leave', { token: owner.token, tenant: older, body: { employeeId: empId, startDate: '2026-02-02', endDate: '2026-02-03', confirm: true } });
    expect(r).toMatchObject({ status: 'confirmed', type: { name: 'Sick leave' } });
    const types = await ok<SickType[]>('GET', '/timeoff/sick-leave-types', { token: owner.token, tenant: older });
    expect(types.filter((t) => t.isDefault).map((t) => t.name)).toEqual(['Sick leave']);
    expect(types[0]!.isDefault).toBe(true);
  });

  it('uses its own "Sick leave" type, whatever its case, when it has one', async () => {
    const empId = await joinAsEmployee(owner, olderNamed, emp);
    const [kept] = await asTenantSql<{ id: string }>(olderNamed, `update sick_leave_types set is_default = false, name = 'SICK LEAVE' where is_default returning id`);
    const r = await ok<{ id: string }>('POST', '/timeoff/sick-leave', { token: owner.token, tenant: olderNamed, body: { employeeId: empId, startDate: '2026-02-02', endDate: '2026-02-03' } });
    const confirmed = await ok<{ type: { id: string; name: string } }>('POST', `/timeoff/sick-leave/${r.id}/confirm`, { token: owner.token, tenant: olderNamed, body: {} }, 200);
    expect(confirmed.type).toEqual({ id: kept!.id, name: 'SICK LEAVE' });
    const types = await ok<SickType[]>('GET', '/timeoff/sick-leave-types', { token: owner.token, tenant: olderNamed });
    expect(types.filter((t) => t.isDefault).map((t) => t.id)).toEqual([kept!.id]);
    expect(types).toHaveLength(6);
  });
});
