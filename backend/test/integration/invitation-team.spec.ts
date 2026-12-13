/**
 * Invite people with a team (CD-590): POST /team/invitations takes an optional `unitId`, a unit with
 * no units inside it. The invitation's employee record gets the unit and the manager the org rules
 * give, and keeps them after accepting. A unit with units inside, or another workspace's, is refused.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { call, createTenant, ok, type Session, signIn } from './helpers';
import { accessOf, asTenantSql, createDepartment, createTeam, joinAsEmployee } from './people-helpers';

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

  it('places a record an Admin added by hand without a team, and audits it', async () => {
    const email = `invteam-existing-${Date.now()}@example.test`;
    const { id } = await ok('POST', '/people/employees', { ...as(), body: { firstName: 'Petar', lastName: 'Nikolić', workEmail: email, employmentStartDate: '2024-03-01' } });
    const made = await ok('POST', '/team/invitations', { ...as(), body: { email, unitId: implementation } });
    expect(made.placement).toBe('placed');
    expect((await invitationOf(email)).employeeId).toBe(id);
    expect(await placement(id)).toEqual({ unit_id: implementation, manager_id: ownerEmployee });
    const audits = await asTenantSql<{ n: number }>(tenant, `select count(*)::int as n from audit_logs where action = 'employees.assigned' and data->>'employeeId' = $1 and data->>'via' = 'invitation'`, [id]);
    expect(audits[0]!.n).toBe(1);
  });

  it('keeps a hand-added record that already has a team where it is', async () => {
    const email = `invteam-placed-${Date.now()}@example.test`;
    const { id } = await ok('POST', '/people/employees', { ...as(), body: { firstName: 'Mila', lastName: 'Radić', workEmail: email, employmentStartDate: '2024-03-01' } });
    await asTenantSql(tenant, 'update employees set unit_id = $1 where id = $2', [support, id]);
    const made = await ok('POST', '/team/invitations', { ...as(), body: { email, unitId: implementation } });
    expect(made).toMatchObject({ placement: 'kept', unitName: 'Support' });
    expect((await placement(id)).unit_id).toBe(support);
  });

  it('invites again someone removed from the workspace who leads a department: they keep the department and its lead', async () => {
    const maja = await signIn('invteam-maja');
    const majaEmployee = await joinAsEmployee(owner, tenant, maja);
    await asTenantSql(tenant, 'update employees set unit_id = $1 where id = $2', [delivery, majaEmployee]);
    await asTenantSql(tenant, 'update org_units set lead_employee_id = $1 where id = $2', [majaEmployee, delivery]);
    await ok('DELETE', `/team/members/${maja.userId}`, as());
    // Before CD-590's fix this was 409 heads_unit for every team the picker offers (Delivery has teams inside).
    const made = await ok('POST', '/team/invitations', { ...as(), body: { email: maja.email, role: 'member', firstName: 'Maja', lastName: 'Lukić', unitId: implementation } });
    expect(made).toMatchObject({ placement: 'kept', unitName: 'Delivery' });
    expect((await invitationOf(maja.email)).employeeId).toBe(majaEmployee);
    expect((await placement(majaEmployee)).unit_id).toBe(delivery);
    const [unit] = await asTenantSql<{ lead_employee_id: string | null }>(tenant, 'select lead_employee_id from org_units where id = $1', [delivery]);
    expect(unit!.lead_employee_id).toBe(majaEmployee);
  });

  it('says when the email belongs to someone who left: no record to place, they join without a team', async () => {
    const email = `invteam-left-${Date.now()}@example.test`;
    const { id } = await ok('POST', '/people/employees', { ...as(), body: { firstName: 'Goran', lastName: 'Ilić', workEmail: email, employmentStartDate: '2024-03-01' } });
    await asTenantSql(tenant, 'update employees set deactivated_at = now() where id = $1', [id]);
    const made = await ok('POST', '/team/invitations', { ...as(), body: { email, unitId: implementation } });
    expect(made.placement).toBe('none');
    expect((await invitationOf(email)).employeeId).toBeNull();
  });

  it('without a unit works as before: the record has no team', async () => {
    const email = `invteam-none-${Date.now()}@example.test`;
    await ok('POST', '/team/invitations', { ...as(), body: { email } });
    const { employeeId } = await invitationOf(email);
    expect(await placement(employeeId!)).toEqual({ unit_id: null, manager_id: null });
  });
});
