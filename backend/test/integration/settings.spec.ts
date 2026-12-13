/**
 * Workspace settings (GET/PATCH /workspace), the user's own profile (GET/PATCH /profile) and the
 * deal's discovery fields: role rules, validation, tenant isolation and "only your own profile".
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { addMember, call, createTenant, firstFunnel, type Funnel, ok, readyCompany, type Session, signIn } from './helpers';
import { asTenantSql } from './people-helpers';

let owner: Session;
let admin: Session;
let member: Session;
let outsider: Session; // owner of another tenant
let tenant: string;
let otherTenant: string;
let funnel: Funnel;
let otherFunnel: Funnel;
let companyId: string;

beforeAll(async () => {
  [owner, admin, member, outsider] = await Promise.all([signIn('settings-owner'), signIn('settings-admin'), signIn('settings-member'), signIn('settings-outsider')]);
  tenant = await createTenant(owner, 'Settings');
  otherTenant = await createTenant(outsider, 'Other Settings');
  await addMember(owner, tenant, admin, 'admin');
  await addMember(owner, tenant, member, 'member');
  funnel = await firstFunnel(owner, tenant);
  companyId = (await readyCompany(owner, tenant)).id;
  otherFunnel = await firstFunnel(outsider, otherTenant);
});

const as = (s: Session, t = tenant) => ({ token: s.token, tenant: t });

describe('workspace settings', () => {
  it('start with defaults every member can read', async () => {
    const ws = await ok('GET', '/workspace', as(member));
    expect(ws).toMatchObject({ id: tenant, currency: 'EUR', timezone: 'Europe/Belgrade', fiscalYearStartMonth: 1, customerEmailLanguage: 'en' });
    expect(ws.name).toContain('Settings');
  });

  it('modules: all on by default; owners and admins turn them off, never Employees; GET /me lists them per workspace (CD-279, CD-590)', async () => {
    const all = ['planning', 'crm', 'projects', 'employees', 'timesheet', 'timeoff', 'finance', 'reporting'];
    expect((await ok('GET', '/workspace', as(member))).modules).toEqual(all);
    expect((await call('PATCH', '/workspace', { ...as(member), body: { modules: ['crm'] } })).status).toBe(403);
    expect((await call('PATCH', '/workspace', { ...as(admin), body: { modules: ['crm', 'service'] } })).status).toBe(400);
    expect((await call('PATCH', '/workspace', { ...as(admin), body: { modules: ['crm', 'crm'] } })).status).toBe(400);
    // Employees can't be turned off (CD-590).
    const off = await call('PATCH', '/workspace', { ...as(admin), body: { modules: ['crm', 'projects'] } });
    expect(off.status).toBe(400);
    expect(JSON.stringify(off.body)).toContain('The Employees module is always on.');
    expect((await call('PATCH', '/workspace', { ...as(owner), body: { modules: [] } })).status).toBe(400);
    expect((await ok('PATCH', '/workspace', { ...as(admin), body: { modules: ['crm', 'projects', 'employees'] } })).modules).toEqual(['crm', 'projects', 'employees']);
    const me = await ok('GET', '/me', { token: member.token });
    expect(me.tenants.find((t: { id: string }) => t.id === tenant).modules).toEqual(['crm', 'projects', 'employees']);
    // Employees alone is the fewest there can be.
    expect((await ok('PATCH', '/workspace', { ...as(owner), body: { modules: ['employees'] } })).modules).toEqual(['employees']);
    await ok('PATCH', '/workspace', { ...as(owner), body: { modules: all } });
  });

  it('shows Employees on for a workspace that turned it off before it became mandatory (CD-590)', async () => {
    await asTenantSql(tenant, "update tenants set modules = '{crm,projects}' where id = $1", [tenant]);
    expect((await ok('GET', '/workspace', as(member))).modules).toEqual(['crm', 'projects', 'employees']);
    expect((await ok('GET', '/me', { token: member.token })).tenants.find((t: { id: string }) => t.id === tenant).modules).toEqual(['crm', 'projects', 'employees']);
    await ok('PATCH', '/workspace', { ...as(owner), body: { modules: ['planning', 'crm', 'projects', 'employees', 'timesheet', 'timeoff', 'finance', 'reporting'] } });
  });

  it('keeps the legacy workforce key in the row while Employees, Timesheet or Time off is on, never in the API (CD-521)', async () => {
    const stored = async () => (await asTenantSql<{ modules: string[] }>(tenant, 'select modules from tenants where id = $1', [tenant]))[0]!.modules;
    expect(await stored()).toContain('workforce');
    expect((await ok('PATCH', '/workspace', { ...as(admin), body: { modules: ['crm', 'timeoff', 'employees'] } })).modules).toEqual(['crm', 'timeoff', 'employees']);
    expect((await stored()).sort()).toEqual(['crm', 'employees', 'timeoff', 'workforce']);
    expect((await ok('GET', '/me', { token: member.token })).tenants.find((t: { id: string }) => t.id === tenant).modules).toEqual(['crm', 'timeoff', 'employees']);
    // Employees is always on (CD-590), so the key always stays.
    await ok('PATCH', '/workspace', { ...as(admin), body: { modules: ['crm', 'projects', 'employees'] } });
    expect(await stored()).toEqual(['crm', 'projects', 'employees', 'workforce']);
    expect((await call('PATCH', '/workspace', { ...as(admin), body: { modules: ['crm', 'workforce'] } })).status).toBe(400);
    await ok('PATCH', '/workspace', { ...as(owner), body: { modules: ['planning', 'crm', 'projects', 'employees', 'timesheet', 'timeoff', 'finance', 'reporting'] } });
  });

  it('owners and admins can change them, and the new name shows in GET /me', async () => {
    const name = `Renamed ${Date.now()}`;
    const ws = await ok('PATCH', '/workspace', { ...as(owner), body: { name, currency: 'rsd', timezone: 'Europe/London', fiscalYearStartMonth: 4 } });
    expect(ws).toMatchObject({ name, currency: 'RSD', timezone: 'Europe/London', fiscalYearStartMonth: 4 });
    expect(await ok('GET', '/workspace', as(member))).toMatchObject({ name, currency: 'RSD', timezone: 'Europe/London', fiscalYearStartMonth: 4 });
    const me = await ok('GET', '/me', { token: member.token });
    expect(me.tenants.find((t: { id: string }) => t.id === tenant).name).toBe(name);

    expect(await ok('PATCH', '/workspace', { ...as(admin), body: { timezone: 'UTC' } })).toMatchObject({ timezone: 'UTC', currency: 'RSD' });
  });

  it('owners and admins set the language of customer emails (CD-208)', async () => {
    expect(await ok('PATCH', '/workspace', { ...as(admin), body: { customerEmailLanguage: 'sr' } })).toMatchObject({ customerEmailLanguage: 'sr', currency: 'RSD' });
    expect(await ok('GET', '/workspace', as(member))).toMatchObject({ customerEmailLanguage: 'sr' });
    expect((await call('PATCH', '/workspace', { ...as(member), body: { customerEmailLanguage: 'en' } })).status).toBe(403);
    expect(await ok('PATCH', '/workspace', { ...as(owner), body: { customerEmailLanguage: 'en' } })).toMatchObject({ customerEmailLanguage: 'en' });
  });

  it("members can't change them", async () => {
    const res = await call('PATCH', '/workspace', { ...as(member), body: { name: 'Hijacked' } });
    expect(res.status).toBe(403);
    expect((await ok('GET', '/workspace', as(member))).name).not.toBe('Hijacked');
  });

  // CD-523: members don't see the Workspace settings in the app, and the API refuses them every
  // section's changes (and the owners-and-admins-only reads) as well. The role check comes before
  // the body is read, so any id and body will do.
  const someId = '00000000-0000-4000-8000-000000000000';
  it.each([
    ['PATCH', '/workspace'],
    ['PUT', '/workspace/logo'],
    ['DELETE', '/workspace/logo'],
    ['POST', '/team/invitations'],
    ['PATCH', `/team/members/${someId}`],
    ['POST', '/crm/funnels'],
    ['PATCH', `/crm/funnels/${someId}`],
    ['POST', '/crm/custom-fields'],
    ['POST', '/crm/document-templates'],
    ['GET', '/crm/bonus-rules'],
    ['PATCH', '/crm/bonus-rules'],
    ['POST', '/project-types'],
    ['GET', '/technicians'],
    ['POST', '/timesheet/holidays'],
    ['PATCH', '/timeoff/settings'],
    ['POST', '/timeoff/policies'],
  ] as const)('members get 403 on %s %s (CD-523)', async (method, path) => {
    const res = await call(method, path, { ...as(member), body: method === 'GET' ? undefined : {} });
    expect(res.status, JSON.stringify(res.body)).toBe(403);
  });

  it.each([
    ['an unknown time zone', { timezone: 'Mars/Olympus_Mons' }],
    ['an offset instead of a time zone', { timezone: '+01:00' }],
    ['an unknown currency', { currency: 'EUROS' }],
    ['a made-up currency code', { currency: 'XYZ' }],
    ['month 0', { fiscalYearStartMonth: 0 }],
    ['month 13', { fiscalYearStartMonth: 13 }],
    ['a fractional month', { fiscalYearStartMonth: 1.5 }],
    ['an empty name', { name: '   ' }],
    ['a name over 100 characters', { name: 'x'.repeat(101) }],
    ['an unsupported customer email language', { customerEmailLanguage: 'de' }],
    ['an empty body', {}],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await call('PATCH', '/workspace', { ...as(owner), body });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
  });

  it("can't be read or changed in another tenant", async () => {
    expect((await call('GET', '/workspace', as(owner, otherTenant))).status).toBe(403);
    expect((await call('PATCH', '/workspace', { ...as(owner, otherTenant), body: { name: 'Taken over' } })).status).toBe(403);
    // The other tenant's own view is untouched by changes here.
    expect(await ok('GET', '/workspace', as(outsider, otherTenant))).toMatchObject({ id: otherTenant, currency: 'EUR', fiscalYearStartMonth: 1, customerEmailLanguage: 'en' });
  });
});

describe('profile settings', () => {
  it('start with defaults and the name from sign-in', async () => {
    const p = await ok('GET', '/profile', as(member));
    expect(p).toMatchObject({
      userId: member.userId,
      email: member.email,
      displayName: member.name,
      jobTitle: null,
      language: 'en',
      dateFormat: 'DD.MM.YYYY',
      startPage: 'pipeline',
      defaultFunnelId: null,
      dailyDigest: true,
    });
  });

  it('saves your own settings', async () => {
    const body = { displayName: 'Mia Member', jobTitle: 'Account manager', phone: '+381 60 000 000', language: 'sr', dateFormat: 'YYYY-MM-DD', startPage: 'today', defaultFunnelId: funnel.id, dailyDigest: false };
    const p = await ok('PATCH', '/profile', { ...as(member), body });
    expect(p).toMatchObject(body);
    expect(await ok('GET', '/profile', as(member))).toMatchObject(body);
    // The new name is what the rest of the app shows.
    expect((await ok('GET', '/me', { token: member.token })).user.displayName).toBe('Mia Member');
    const team = await ok('GET', '/team', as(owner));
    expect(team.members.find((m: { userId: string }) => m.userId === member.userId).displayName).toBe('Mia Member');
  });

  it('keeps a name set in the profile when the user signs in again', async () => {
    const again = await ok<{ accessToken: string }>('POST', '/auth/dev-login', { body: { email: member.email, name: 'Token Name' } }, 200);
    // Saving the profile drops the cached user, so the next request signs in with the new token's name.
    await ok('PATCH', '/profile', { ...as(member), body: { dailyDigest: false } });
    expect((await ok('GET', '/me', { token: again.accessToken })).user.displayName).toBe('Mia Member');
    expect((await ok('GET', '/profile', { token: again.accessToken, tenant })).displayName).toBe('Mia Member');
  });

  it('empty text clears a field', async () => {
    expect(await ok('PATCH', '/profile', { ...as(member), body: { jobTitle: '', phone: '' } })).toMatchObject({ jobTitle: null, phone: null });
  });

  it('only changes your own profile', async () => {
    const before = await ok('GET', '/profile', as(owner));
    await ok('PATCH', '/profile', { ...as(admin), body: { displayName: 'Ada Admin', startPage: 'contacts' } });
    expect(await ok('GET', '/profile', as(owner))).toEqual(before);
    // There is no way to address someone else: unknown fields such as a user id are ignored.
    await ok('PATCH', '/profile', { ...as(admin), body: { userId: owner.userId, jobTitle: 'Not the owner' } });
    expect((await ok('GET', '/profile', as(owner))).jobTitle).toBe(before.jobTitle);
    expect((await ok('GET', '/profile', as(admin))).jobTitle).toBe('Not the owner');
  });

  it('keeps workspace-specific settings per workspace', async () => {
    // The outsider joins this tenant too; their settings in their own tenant don't change.
    await addMember(owner, tenant, outsider, 'member');
    await ok('PATCH', '/profile', { ...as(outsider), body: { defaultFunnelId: funnel.id, dailyDigest: false, jobTitle: 'Consultant' } });
    const own = await ok('GET', '/profile', as(outsider, otherTenant));
    expect(own).toMatchObject({ defaultFunnelId: null, dailyDigest: true, jobTitle: 'Consultant' });
  });

  it("rejects another tenant's funnel as the default funnel", async () => {
    const res = await call('PATCH', '/profile', { ...as(member), body: { defaultFunnelId: otherFunnel.id } });
    expect(res.status).toBe(400);
    expect((await ok('GET', '/profile', as(member))).defaultFunnelId).toBe(funnel.id);
  });

  it.each([
    ['an unknown language', { language: 'xx' }],
    ['an unknown date format', { dateFormat: 'D/M/Y' }],
    ['an unknown start page', { startPage: 'settings' }],
    ['an empty name', { displayName: '' }],
    ['a long job title', { jobTitle: 'x'.repeat(101) }],
    ['a non-boolean digest', { dailyDigest: 'yes' }],
    ['an empty body', {}],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await call('PATCH', '/profile', { ...as(member), body });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
  });

  it("requires membership of the workspace named in X-Tenant-Id", async () => {
    expect((await call('GET', '/profile', as(member, otherTenant))).status).toBe(403);
    expect((await call('PATCH', '/profile', { ...as(member, otherTenant), body: { jobTitle: 'x' } })).status).toBe(403);
  });
});

describe('deal discovery fields', () => {
  it('are saved on create and update, and returned by get and list', async () => {
    const deal = await ok('POST', '/crm/deals', {
      ...as(member),
      body: { title: 'Discovery deal', funnelId: funnel.id, companyId, headline: 'One story', need: 'a repositioning.', discoveryDate: '2026-09-03' },
    });
    expect(deal).toMatchObject({ headline: 'One story', need: 'a repositioning.', constraint: null, decisionMaker: null, discoveryDate: '2026-09-03' });

    const patched = await ok('PATCH', `/crm/deals/${deal.id}`, { ...as(member), body: { constraint: 'three approvals', decisionMaker: 'the CMO', need: '' } });
    expect(patched).toMatchObject({ headline: 'One story', need: null, constraint: 'three approvals', decisionMaker: 'the CMO', discoveryDate: '2026-09-03' });

    expect(await ok('GET', `/crm/deals/${deal.id}`, as(owner))).toMatchObject({ constraint: 'three approvals', decisionMaker: 'the CMO' });
    const rows = await ok('GET', '/crm/deals?limit=200', as(owner));
    expect(rows.find((r: { deal: { id: string } }) => r.deal.id === deal.id).deal).toMatchObject({ headline: 'One story', discoveryDate: '2026-09-03' });
  });

  it.each([
    ['a headline over 200 characters', { headline: 'x'.repeat(201) }],
    ['a need over 1000 characters', { need: 'x'.repeat(1001) }],
    ['a constraint over 500 characters', { constraint: 'x'.repeat(501) }],
    ['a decision maker over 200 characters', { decisionMaker: 'x'.repeat(201) }],
    ['a date that is not a date', { discoveryDate: '3 Sep' }],
  ])('rejects %s with 400', async (_label, body) => {
    const deal = await ok('POST', '/crm/deals', { ...as(member), body: { title: 'Validated deal', funnelId: funnel.id, companyId } });
    expect((await call('PATCH', `/crm/deals/${deal.id}`, { ...as(member), body })).status).toBe(400);
  });

  it("can't be changed from another tenant", async () => {
    const deal = await ok('POST', '/crm/deals', { ...as(owner), body: { title: 'Private deal', funnelId: funnel.id, companyId, need: 'secret' } });
    expect((await call('PATCH', `/crm/deals/${deal.id}`, { ...as(outsider, otherTenant), body: { need: 'leaked' } })).status).toBe(404);
    expect((await ok('GET', `/crm/deals/${deal.id}`, as(owner))).need).toBe('secret');
  });
});
