/**
 * The workspace's names for the built-in time off types (CD-584, CD-582): Vacation and Unpaid leave
 * are saved through /timeoff/settings, Sick leave is the default sick leave type's name. They show
 * in the timesheet's time off rows (re-synced from today on after a rename), Today's status, the
 * refusals and the time off emails. An empty name is refused.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { call, createTenant, eventually, mailTo, ok, type Session, signIn } from './helpers';
import { joinAsEmployee, START, withoutPreloadedHolidays } from './people-helpers';

interface Settings {
  vacationName: string;
  unpaidLeaveName: string;
  paidLeaveYearlyLimit: number;
}
interface Day {
  date: string;
  absence: { kind: string; label: string } | null;
  pendingAbsence: string | null;
}

let owner: Session, mgr: Session, emp: Session, fresh: Session;
let tenant: string;
const id = {} as Record<'mgr' | 'emp' | 'fresh', string>;
const as = (s: Session) => ({ token: s.token, tenant });
const NEXT = new Date().getUTCFullYear() + 1;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
/** The first Monday on or after `date`: next year's 2 March can be a Saturday (CD-600). */
const mondayFrom = (date: string) => (mondayOf(date) < date ? addDays(mondayOf(date), 7) : date);
/** "2 Mar 2028", as the email subjects write a date. */
const subjectDay = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const day = async (date: string) => (await ok<{ days: Day[] }>('GET', `/timesheet/week?week=${mondayOf(date)}`, as(emp))).days.find((d) => d.date === date)!;
const settled = (date: string, check: (d: Day) => boolean, what: string) => eventually(async () => ((d) => (check(d) ? d : null))(await day(date)), what, 30_000);
const statusLabel = async (date: string) => (await ok<{ rows: { id: string; label: string }[] }>('GET', `/timesheet/status?date=${date}`, as(mgr))).rows.find((r) => r.id === id.emp)?.label;

beforeAll(async () => {
  [owner, mgr, emp, fresh] = (await Promise.all(['tn-owner', 'tn-mgr', 'tn-emp', 'tn-fresh'].map((l) => signIn(l)))) as [Session, Session, Session, Session];
  tenant = await createTenant(owner, 'Time off names');
  await withoutPreloadedHolidays(owner, tenant);
  for (const [key, s] of [['mgr', mgr], ['emp', emp], ['fresh', fresh]] as const) id[key] = await joinAsEmployee(owner, tenant, s);
  await ok('PATCH', `/people/employees/${id.mgr}`, { ...as(owner), body: { employmentStartDate: START } }, 200);
  await ok('PATCH', `/people/employees/${id.emp}`, { ...as(owner), body: { employmentStartDate: START, managerId: id.mgr } }, 200);
});

describe('the timesheet and Today\'s status follow a rename', () => {
  it('rows written with the default names carry the new ones after a rename, from today on', async () => {
    const monday = (await ok<{ thisWeek: string }>('GET', '/timesheet/week', as(emp))).thisWeek;
    const vac = addDays(monday, 14);
    const sick = addDays(monday, 16);
    const pending = addDays(monday, 22);
    const r = await ok<{ id: string }>('POST', '/timeoff/requests', { ...as(emp), body: { type: 'vacation', startDate: vac, endDate: vac } });
    await ok('POST', `/timeoff/requests/${r.id}/approve`, { ...as(mgr), body: {} }, 200);
    await ok('POST', '/timeoff/sick-leave', { ...as(owner), body: { employeeId: id.emp, startDate: sick, endDate: sick, confirm: true } });
    await ok('POST', '/timeoff/requests', { ...as(emp), body: { type: 'vacation', startDate: pending, endDate: pending } });
    expect((await settled(vac, (d) => !!d.absence, 'the vacation line')).absence).toMatchObject({ kind: 'vacation', label: 'Vacation' });
    expect((await settled(sick, (d) => !!d.absence, 'the sick leave line')).absence).toMatchObject({ kind: 'sick_leave', label: 'Sick leave' });
    expect((await day(pending)).pendingAbsence).toBe('Vacation pending');
    expect(await statusLabel(vac)).toBe('Vacation');
    expect(await statusLabel(sick)).toBe('Sick leave');

    await ok('PATCH', '/timeoff/settings', { ...as(owner), body: { vacationName: 'Godišnji odmor' } });
    const [def] = (await ok<{ id: string; isDefault: boolean }[]>('GET', '/timeoff/sick-leave-types', as(owner))).filter((t) => t.isDefault);
    await ok('PATCH', `/timeoff/sick-leave-types/${def!.id}`, { ...as(owner), body: { name: 'Bolovanje' } });
    await settled(vac, (d) => d.absence?.label === 'Godišnji odmor', 'the renamed vacation line');
    await settled(sick, (d) => d.absence?.label === 'Bolovanje', 'the renamed sick leave line');
    expect((await day(pending)).pendingAbsence).toBe('Godišnji odmor pending');
    expect(await statusLabel(vac)).toBe('Godišnji odmor');
    expect(await statusLabel(sick)).toBe('Bolovanje');
  });
});

describe('the names API', () => {
  it('reads the defaults, then the saved names; only Admins save; an empty or long name is refused', async () => {
    await ok('PATCH', '/timeoff/settings', { ...as(owner), body: { vacationName: 'Vacation' } });
    expect(await ok<Settings>('GET', '/timeoff/settings', as(emp))).toMatchObject({ vacationName: 'Vacation', unpaidLeaveName: 'Unpaid leave' });
    expect((await call('PATCH', '/timeoff/settings', { ...as(emp), body: { vacationName: 'Mine' } })).status).toBe(403);
    const empty = await call<{ issues: { message: string }[] }>('PATCH', '/timeoff/settings', { ...as(owner), body: { unpaidLeaveName: '   ' } });
    expect(empty.status).toBe(400);
    expect(empty.body.issues.map((i) => i.message)).toContain('Give the request type a name');
    expect((await call('PATCH', '/timeoff/settings', { ...as(owner), body: { vacationName: 'x'.repeat(101) } })).status).toBe(400);
    const saved = await ok<Settings>('PATCH', '/timeoff/settings', { ...as(owner), body: { vacationName: ' Godišnji odmor ', unpaidLeaveName: 'Neplaćeno odsustvo' } });
    expect(saved).toMatchObject({ vacationName: 'Godišnji odmor', unpaidLeaveName: 'Neplaćeno odsustvo', paidLeaveYearlyLimit: 5 });
    expect(await ok<Settings>('GET', '/timeoff/settings', as(emp))).toMatchObject({ vacationName: 'Godišnji odmor', unpaidLeaveName: 'Neplaćeno odsustvo' });
  });
});

describe('refusals and emails use the names', () => {
  it('the first-month refusal names the renamed Vacation', async () => {
    const today = (await ok<{ thisWeek: string }>('GET', '/timesheet/week', as(fresh))).thisWeek;
    await ok('PATCH', `/people/employees/${id.fresh}`, { ...as(owner), body: { employmentStartDate: today } }, 200);
    const start = addDays(today, 7);
    const p = await ok<{ refusal: { code: string; message: string } | null }>('POST', '/timeoff/requests/preview', { ...as(fresh), body: { type: 'vacation', startDate: start, endDate: start } }, 200);
    expect(p.refusal?.code).toBe('first_month');
    expect(p.refusal?.message).toMatch(/^Godišnji odmor can be used after one month of work, from /);
    expect((await call('POST', '/timeoff/requests', { ...as(fresh), body: { type: 'vacation', startDate: start, endDate: start } })).body.message).toMatch(/^Godišnji odmor can be used/);
  });

  it('the request, decision and unpaid leave emails name the types as the workspace does', async () => {
    const march = mondayFrom(`${NEXT}-03-02`);
    const r = await ok<{ id: string }>('POST', '/timeoff/requests', { ...as(emp), body: { type: 'vacation', startDate: march, endDate: addDays(march, 1) } });
    // By the request's link, not the year: from mid-December the first test's requests fall in next year too.
    const requested = await eventually(async () => (await mailTo(owner, mgr.email)).find((m) => m.subject.startsWith('Time off requested') && m.text.includes(r.id)) ?? null, 'the requested email');
    expect(requested.text).toContain('requested godišnji odmor in Time off names');
    await ok('POST', `/timeoff/requests/${r.id}/approve`, { ...as(mgr), body: {} }, 200);
    const decided = await eventually(async () => (await mailTo(owner, emp.email)).find((m) => m.subject.startsWith(`Time off approved: ${subjectDay(march)}`)) ?? null, 'the decided email');
    expect(decided.text).toContain('approved your godišnji odmor');
    expect(decided.text).toMatch(/Godišnji odmor days left: \d+/);
    const april = mondayFrom(`${NEXT}-04-05`);
    const u = await ok<{ id: string }>('POST', '/timeoff/requests', { ...as(emp), body: { type: 'unpaid_leave', startDate: april, endDate: april } });
    await ok('POST', `/timeoff/requests/${u.id}/reject`, { ...as(mgr), body: { comment: 'Busy week' } }, 200);
    const rejected = await eventually(async () => (await mailTo(owner, emp.email)).find((m) => m.subject.startsWith(`Time off rejected: ${subjectDay(april)}`)) ?? null, 'the rejected email');
    expect(rejected.text).toContain('rejected your neplaćeno odsustvo');
  });
});
