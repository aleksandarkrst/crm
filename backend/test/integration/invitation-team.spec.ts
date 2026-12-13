/**
 * Invite people with a team (CD-590): POST /team/invitations takes an optional `unitId`, a unit with
 * no units inside it. The invitation's employee record gets the unit and the manager the org rules
 * give, and keeps them after accepting. A unit with units inside, or another workspace's, is refused.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { call, createTenant, ok, type Session, signIn } from './helpers';
import { accessOf, asTenantSql, createDepartment, createTeam } from './people-helpers';

let owner: Session;
let outsider: Session;
let tenant: string;
let otherTenant: string;
let ownerEmployee: string;
let delivery: string;
let implementation: string;
let support: string;
let otherTeam: string;
const as = () => ({ token: owner.token, tenant });

const placement = async (employeeId: string) =>
  (await asTenantSql<{ unit_id: string | null; manager_id: string | null }>(tenant, 'select unit_id, manager_id from employees where id = $1', [employeeId]))[0]!;
const invitationOf = async (email: string) => (await ok('GET', '/team', as())).invitations.find((i: { email: string }) => i.email === email) as { id: string; employeeId: string | null };

beforeAll(async () => {
  [owner, outsider] = await Promise.all([signIn('invteam-owner'), signIn('invteam-outsider')]);
  tenant = await createTenant(owner, 'Invite Team');
  otherTenant = await createTenant(outsider, 'Invite Team Other');
  ownerEmployee = (await accessOf(owner, tenant)).employeeId as string;
  delivery = await createDepartment(tenant, 'Delivery');
  implementation = await createTeam(tenant, delivery, 'Implementation');
  support = await createDepartment(tenant, 'Support');
  // The owner leads Implementation: people invited into it report to them.
  await asTenantSql(tenant, 'update org_units set lead_employee_id = $1 where id = $2', [ownerEmployee, implementation]);
  otherTeam = await createDepartment(otherTenant, 'Elsewhere');
});

describe('invitation with a team', () => {
  it('puts the record in the team with its lead as manager, and keeps it after accepting', async () => {
    const invitee = await signIn('invteam-ana');
    const { token } = await ok('POST', '/team/invitations', { ...as(), body: { email: invitee.email, role: 'member', firstName: 'Ana', lastName: 'Petrović', unitId: implementation } });
    const { employeeId } = await invitationOf(invitee.email);
    expect(employeeId).toBeTruthy();
    expect(await placement(employeeId!)).toEqual({ unit_id: implementation, manager_id: ownerEmployee });

    await ok('POST', `/invitations/${token}/accept`, { token: invitee.token }, 200);
    expect((await accessOf(invitee, tenant)).employeeId).toBe(employeeId);
    expect(await placement(employeeId!)).toEqual({ unit_id: implementation, manager_id: ownerEmployee });
  });

  it('takes a top-level unit with no units inside', async () => {
    const email = `invteam-support-${Date.now()}@example.test`;
    await ok('POST', '/team/invitations', { ...as(), body: { email, unitId: support } });
    const { employeeId } = await invitationOf(email);
    expect((await placement(employeeId!)).unit_id).toBe(support);
  });

  it('refuses a unit with units inside, an unknown unit and another workspace’s unit, and creates nothing', async () => {
    const email = `invteam-refused-${Date.now()}@example.test`;
    for (const unitId of [delivery, '00000000-0000-4000-8000-000000000000', otherTeam]) {
      const res = await call('POST', '/team/invitations', { ...as(), body: { email, unitId } });
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(JSON.stringify(res.body)).toContain('Pick a team at the lowest level of the Org chart.');
    }
    expect((await call('POST', '/team/invitations', { ...as(), body: { email, unitId: 'not-a-uuid' } })).status).toBe(400);
    expect(await invitationOf(email)).toBeUndefined();
    expect(await asTenantSql(tenant, 'select id from employees where lower(work_email) = $1', [email])).toEqual([]);
  });

  it('moves a record an Admin added by hand (no account yet) into the team, and audits it', async () => {
    const email = `invteam-existing-${Date.now()}@example.test`;
    const { id } = await ok('POST', '/people/employees', { ...as(), body: { firstName: 'Petar', lastName: 'Nikolić', workEmail: email, employmentStartDate: '2024-03-01' } });
    await asTenantSql(tenant, 'update employees set unit_id = $1 where id = $2', [support, id]);
    await ok('POST', '/team/invitations', { ...as(), body: { email, unitId: implementation } });
    expect((await invitationOf(email)).employeeId).toBe(id);
    expect(await placement(id)).toEqual({ unit_id: implementation, manager_id: ownerEmployee });
    const audits = await asTenantSql<{ n: number }>(tenant, `select count(*)::int as n from audit_logs where action = 'employees.assigned' and data->>'employeeId' = $1 and data->>'via' = 'invitation'`, [id]);
    expect(audits[0]!.n).toBe(1);
  });

  it('without a unit works as before: the record has no team', async () => {
    const email = `invteam-none-${Date.now()}@example.test`;
    await ok('POST', '/team/invitations', { ...as(), body: { email } });
    const { employeeId } = await invitationOf(email);
    expect(await placement(employeeId!)).toEqual({ unit_id: null, manager_id: null });
  });
});
