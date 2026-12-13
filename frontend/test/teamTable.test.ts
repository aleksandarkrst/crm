// Employees → Team (CD-590): the table's rows and filters and the Team picker (`npm test` in frontend).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filterTeamRows, lowestUnits, managerHint, NO_TEAM, pickerEntries, placementNote, teamFilterChanged, teamRows, type TeamDirectoryRow, type TeamUnit } from '../src/store/teamTable.ts';
import type { TeamMember } from '../src/store/types.ts';

const team: TeamMember[] = [
  { id: 'u-ana', name: 'Ana Petrović', email: 'ana@x.test', role: 'Owner', status: 'Active', employeeId: 'e-ana' },
  { id: 'u-zoran', name: 'Zoran Ilić', email: 'zoran@x.test', role: 'Member', status: 'Active', employeeId: 'e-zoran' },
  { id: 'inv-1', name: 'Đorđe Kostić', email: 'djordje@x.test', role: 'Admin', status: 'Invited', employeeId: 'e-djordje', invite: { emailStatus: 'sent', emailSentAt: null, emailError: null, hasLink: true } },
  { id: 'inv-2', name: 'old@x.test', email: 'old@x.test', role: 'Member', status: 'Invited', employeeId: null },
];
const dir = (id: string, over: Partial<TeamDirectoryRow> = {}): TeamDirectoryRow => ({ id, fullName: id, jobTitle: null, unitId: null, unitName: null, status: 'active', userId: null, ...over });
const directory: TeamDirectoryRow[] = [
  dir('e-ana', { fullName: 'Ana Petrović', jobTitle: 'CEO', userId: 'u-ana' }),
  dir('e-zoran', { fullName: 'Zoran Ilić', unitId: 'impl', unitName: 'Implementation', userId: 'u-zoran' }),
  dir('e-djordje', { fullName: 'Đorđe Kostić', unitId: 'impl', unitName: 'Implementation' }),
  dir('e-left', { fullName: 'Branka Left', status: 'inactive', workEmail: 'branka@x.test', unitId: 'sales', unitName: 'Sales' }),
];

describe('teamRows', () => {
  const rows = teamRows(team, directory, 'u-ana');
  it('joins members and invitations with the directory, adds people who left, by name A to Z (Đ after D)', () => {
    assert.deepEqual(
      rows.map((r) => [r.name, r.status, r.unitName, r.self]),
      [
        ['Ana Petrović', 'active', null, true],
        ['Branka Left', 'inactive', 'Sales', false],
        ['Đorđe Kostić', 'pending', 'Implementation', false],
        ['Invitation sent', 'pending', null, false],
        ['Zoran Ilić', 'active', 'Implementation', false],
      ],
    );
    const left = rows.find((r) => r.kind === 'inactive')!;
    assert.equal(left.email, 'branka@x.test');
    assert.equal(left.role, null);
    assert.equal(left.employeeId, 'e-left');
    assert.equal(rows.find((r) => r.name === 'Ana Petrović')!.jobTitle, 'CEO');
  });
  it('filters by status (default Active and Pending), role and team, "No team" included', () => {
    assert.deepEqual(
      filterTeamRows(rows, { statuses: ['active', 'pending'], role: null, team: null }).map((r) => r.name),
      ['Ana Petrović', 'Đorđe Kostić', 'Invitation sent', 'Zoran Ilić'],
    );
    assert.deepEqual(filterTeamRows(rows, { statuses: ['inactive'], role: null, team: null }).map((r) => r.name), ['Branka Left']);
    assert.deepEqual(filterTeamRows(rows, { statuses: ['active', 'pending', 'inactive'], role: 'admin', team: null }).map((r) => r.name), ['Đorđe Kostić']);
    assert.deepEqual(filterTeamRows(rows, { statuses: ['active', 'pending'], role: null, team: 'impl' }).map((r) => r.name), ['Đorđe Kostić', 'Zoran Ilić']);
    assert.deepEqual(filterTeamRows(rows, { statuses: ['active', 'pending'], role: null, team: NO_TEAM }).map((r) => r.name), ['Ana Petrović', 'Invitation sent']);
  });
  it('says when a chip differs from its default', () => {
    assert.equal(teamFilterChanged({ statuses: ['pending', 'active'], role: null, team: null }), false);
    assert.equal(teamFilterChanged({ statuses: ['active'], role: null, team: null }), true);
    assert.equal(teamFilterChanged({ statuses: ['active', 'pending'], role: 'member', team: null }), true);
    assert.equal(teamFilterChanged({ statuses: ['active', 'pending'], role: null, team: NO_TEAM }), true);
  });
});

const unit = (id: string, name: string, over: Partial<TeamUnit> = {}): TeamUnit => ({ id, name, parentId: null, leadEmployeeId: null, leadName: null, members: 0, ...over });
const units: TeamUnit[] = [
  unit('delivery', 'Delivery', { leadEmployeeId: 'e-maja', leadName: 'Maja Lukić' }),
  unit('impl', 'Implementation', { parentId: 'delivery', leadEmployeeId: 'e-nikola', leadName: 'Nikola Pavlović', members: 4 }),
  unit('support', 'Support', { parentId: 'delivery', members: 1 }),
  unit('sales', 'Sales', { members: 0 }),
  unit('admin', 'Administration', { members: 2, leadEmployeeId: 'e-ana', leadName: 'Ana Petrović' }),
];

describe('the Team picker', () => {
  it('offers only the lowest level: teams under their department, top-level units on their own, by name', () => {
    assert.deepEqual(lowestUnits(units).map((u) => u.id).sort(), ['admin', 'impl', 'sales', 'support']);
    assert.deepEqual(
      pickerEntries(units).map((e) => (e.kind === 'option' ? e.option.name : `${e.name}: ${e.options.map((o) => `${o.name} (${o.sub})`).join(', ')}`)),
      ['Administration', 'Delivery: Implementation (Lead Nikola Pavlović, 4 people), Support (No lead yet, 1 person)', 'Sales'],
    );
    const impl = pickerEntries(units).flatMap((e) => (e.kind === 'group' ? e.options : [e.option])).find((o) => o.id === 'impl')!;
    assert.equal(impl.parentName, 'Delivery');
  });
  it('searches team and department names', () => {
    assert.deepEqual(pickerEntries(units, 'deliv').map((e) => (e.kind === 'group' ? e.options.length : -1)), [2]);
    assert.deepEqual(pickerEntries(units, 'sup').flatMap((e) => (e.kind === 'group' ? e.options.map((o) => o.name) : [e.option.name])), ['Support']);
    assert.deepEqual(pickerEntries(units, 'nothing'), []);
    assert.deepEqual(pickerEntries([]), []);
  });
  it('the hint names who becomes the manager: the lead, else the nearest lead above, else the CEO', () => {
    const names = new Map([['e-ceo', 'Vesna CEO']]);
    assert.equal(managerHint('impl', units, names, null), "Nikola Pavlović, the team's lead, becomes their manager.");
    assert.equal(managerHint('support', units, names, null), 'The team has no lead yet, so Maja Lukić becomes their manager.');
    assert.equal(managerHint('sales', units, names, 'e-ceo'), 'The team has no lead yet, so Vesna CEO becomes their manager.');
    assert.equal(managerHint('sales', units, names, null), 'The team has no lead yet, so they start without a manager.');
  });
});

describe('placementNote (the success view when the picked team did not apply)', () => {
  it('says nothing when the person was placed, or no team was asked for', () => {
    assert.equal(placementNote({ placement: 'placed' }, 'Ana'), null);
    assert.equal(placementNote({}, 'Ana'), null);
  });
  it('names the unit a record keeps', () => {
    assert.equal(placementNote({ placement: 'kept', unitName: 'Delivery' }, 'Maja'), 'Maja already has a place on the Org chart (Delivery), so it stays as it is. Change it on their page.');
    assert.equal(placementNote({ placement: 'kept', unitName: null }, ''), 'This person already has a place on the Org chart, so it stays as it is. Change it on their page.');
  });
  it('says someone who left joins without a team', () => {
    assert.equal(placementNote({ placement: 'none' }, 'Goran'), 'Goran left the company before, so they join without a team. Set it on their page once they have joined.');
  });
});
