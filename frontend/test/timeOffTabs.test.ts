// Unit tests of Time off's pages (CD-503, CD-576): a manager without the admin role sees Approvals once their own
// access is read, with the People directory never loaded; old `?tab=` links land on the page's route. `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiPeopleAccess } from '../src/lib/api.ts';
import type { PeopleState } from '../src/store/people.ts';
import { canOpenTimeOff, myTimeOffState, tabPage, timeOffAccess, timeOffPageOf, timeOffTarget, timeOffWaits, wantedTimeOffPage, withCallerAccess } from '../src/store/timeOffTabs.ts';

const emptyPeople = (): PeopleState => ({ employees: [], levels: [], units: [], access: null, loaded: false, loading: false, error: null });
const managerAccess: ApiPeopleAccess = { employeeId: 'e-1', roles: ['employee', 'manager'], directReportIds: ['e-2'], reportIds: ['e-2'] };
const employeeAccess: ApiPeopleAccess = { employeeId: 'e-3', roles: ['employee'], directReportIds: [], reportIds: [] };
const member = { admin: false, access: employeeAccess, country: 'RS' };
const manager = { admin: false, access: managerAccess, country: 'RS' };
const serbianAdmin = { admin: true, access: null, country: 'RS' };

describe('Time off pages', () => {
  it('stores the caller access without marking the directory read', () => {
    const people = withCallerAccess(emptyPeople(), managerAccess);
    assert.deepEqual(people.access?.roles, ['employee', 'manager']);
    assert.equal(people.loaded, false);
    assert.deepEqual(people.employees, []);
  });

  it('shows Approvals and Balances to a manager without the admin role, from the caller access alone', () => {
    const people = withCallerAccess(emptyPeople(), managerAccess);
    const viewer = { admin: false, access: people.access, country: 'RS' };
    assert.deepEqual(timeOffAccess(viewer), { approvals: true, decisions: false });
    assert.equal(canOpenTimeOff('approvals', viewer), true);
    assert.equal(canOpenTimeOff('balances', viewer), true);
    assert.equal(canOpenTimeOff('decisions', viewer), false);
  });

  it('shows a member My time off and the Timeline only', () => {
    assert.deepEqual(
      (['my', 'approvals', 'timeline', 'balances', 'decisions'] as const).filter((p) => canOpenTimeOff(p, member)),
      ['my', 'timeline'],
    );
  });

  it('shows Decisions to Admins only in Serbia', () => {
    assert.deepEqual(timeOffAccess(serbianAdmin), { approvals: true, decisions: true });
    assert.equal(canOpenTimeOff('decisions', { admin: true, access: null, country: 'DE' }), false);
  });

  it('reads the page from the route', () => {
    assert.equal(timeOffPageOf('/timeoff'), 'my');
    assert.equal(timeOffPageOf('/timeoff/'), 'my');
    assert.equal(timeOffPageOf('/timeoff/approvals'), 'approvals');
    assert.equal(timeOffPageOf('/timeoff/timeline'), 'timeline');
    assert.equal(timeOffPageOf('/timeoff/balances'), 'balances');
    assert.equal(timeOffPageOf('/timeoff/decisions'), 'decisions');
    assert.equal(timeOffPageOf('/timeoff/elsewhere'), 'my');
  });

  it('maps every old tab to its page', () => {
    assert.equal(tabPage('approvals'), 'approvals');
    assert.equal(tabPage('requests'), 'approvals');
    assert.equal(tabPage('sick'), 'approvals');
    assert.equal(tabPage('timeline'), 'timeline');
    assert.equal(tabPage('calendar'), 'timeline');
    assert.equal(tabPage('balances'), 'balances');
    assert.equal(tabPage('decisions'), 'decisions');
    assert.equal(tabPage('my'), 'my');
    assert.equal(tabPage('nonsense'), null);
    assert.equal(tabPage(null), null);
    assert.equal(wantedTimeOffPage('/timeoff', '?tab=sick'), 'approvals');
    assert.equal(wantedTimeOffPage('/timeoff/balances', ''), 'balances');
  });

  it('sends an old ?tab= link to its page, keeping the other parameters', () => {
    assert.equal(timeOffTarget('/timeoff', '?tab=approvals', serbianAdmin), '/timeoff/approvals');
    assert.equal(timeOffTarget('/timeoff', '?tab=requests&request=r-1', serbianAdmin), '/timeoff/approvals?request=r-1');
    assert.equal(timeOffTarget('/timeoff', '?tab=sick', manager), '/timeoff/approvals');
    assert.equal(timeOffTarget('/timeoff', '?tab=calendar&month=2026-11', member), '/timeoff/timeline?month=2026-11');
    assert.equal(timeOffTarget('/timeoff', '?tab=balances&year=2025&unit=u-1&manager=e-9&policy=p-1&expiring=1', manager), '/timeoff/balances?year=2025&unit=u-1&manager=e-9&policy=p-1&expiring=1');
    assert.equal(timeOffTarget('/timeoff', '?tab=decisions', serbianAdmin), '/timeoff/decisions');
    assert.equal(timeOffTarget('/timeoff', '?tab=my&year=2025', member), '/timeoff?year=2025');
  });

  it('sends a page the caller may not open to My time off', () => {
    assert.equal(timeOffTarget('/timeoff/balances', '', member), '/timeoff');
    assert.equal(timeOffTarget('/timeoff', '?tab=approvals', member), '/timeoff');
    assert.equal(timeOffTarget('/timeoff/decisions', '', { admin: true, access: null, country: 'DE' }), '/timeoff');
    assert.equal(timeOffTarget('/timeoff/elsewhere', '?year=2025', member), '/timeoff?year=2025');
  });

  it('leaves a page the caller may open as it is', () => {
    assert.equal(timeOffTarget('/timeoff', '', member), null);
    assert.equal(timeOffTarget('/timeoff', '?year=2025', member), null);
    assert.equal(timeOffTarget('/timeoff/timeline', '?month=2026-11', member), null);
    assert.equal(timeOffTarget('/timeoff/approvals', '', manager), null);
  });

  it('waits for the caller access before showing a managers page, not longer', () => {
    const unread = { admin: false, access: null, country: null };
    assert.equal(timeOffWaits('approvals', unread, undefined), true);
    assert.equal(timeOffWaits('balances', unread, undefined), true);
    assert.equal(timeOffWaits('my', unread, undefined), false);
    assert.equal(timeOffWaits('timeline', unread, undefined), false);
    assert.equal(timeOffWaits('approvals', { ...unread, admin: true }, undefined), false);
    assert.equal(timeOffWaits('approvals', { ...unread, access: managerAccess }, 'e-1'), false);
    // The read failed: show My time off rather than nothing.
    assert.equal(timeOffWaits('approvals', unread, null), false);
  });
});

describe('myTimeOffState (CD-587)', () => {
  const balance = { year: 2026 };

  it('says Loading on a fresh load, while the caller access or the balance is still being read', () => {
    assert.equal(myTimeOffState(undefined, null, null), 'loading');
    assert.equal(myTimeOffState('e-1', null, null), 'loading');
  });

  it('says there is no employee record only once that is known', () => {
    assert.equal(myTimeOffState(null, null, null), 'no-record');
    // The balance answered 403 or 404.
    assert.equal(myTimeOffState('e-1', { balance: null }, null), 'no-record');
  });

  it('shows the error, then the page', () => {
    assert.equal(myTimeOffState('e-1', null, 'Server error'), 'error');
    assert.equal(myTimeOffState('e-1', { balance }, null), 'ready');
  });
});
