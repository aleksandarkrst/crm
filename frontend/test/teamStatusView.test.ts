// Employees → Today's status (CD-591): the filters, the two tiles and the groups (`npm test` in frontend).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiStatusRow } from '../src/lib/timesheetApi.ts';
import { chipOptions, longDate, readStatus, scopedRows, shownRows, type StatusFilter, statusFilterChanged, statusGroups, statusOptions, statusValue, teamCell, tileCounts } from '../src/store/teamStatusView.ts';

const sales = { id: 'd-sales', name: 'Sales' };
const delivery = { id: 'd-delivery', name: 'Delivery' };
const field = { id: 't-field', name: 'Field sales' };
const support = { id: 't-support', name: 'Support' };
const row = (id: string, name: string, over: Partial<ApiStatusRow> = {}): ApiStatusRow => ({ id, name, jobTitle: null, department: null, team: null, manager: null, status: 'working', label: 'Working', detail: null, note: null, report: true, ...over });
const rows: ApiStatusRow[] = [
  row('e-vesna', 'Vesna Owner'),
  row('e-nikola', 'Nikola Manager', { department: sales, manager: { id: 'e-vesna', name: 'Vesna Owner' } }),
  row('e-luka', 'Luka Đurić', { department: sales, team: field, manager: { id: 'e-nikola', name: 'Nikola Manager' }, status: 'time_off', label: 'Vacation', detail: 'Vacation, 8 to 14 Dec, back on 15 Dec' }),
  row('e-ana', 'Ana Sick', { department: sales, team: field, manager: { id: 'e-nikola', name: 'Nikola Manager' }, status: 'sick_leave', label: 'Sick leave', detail: 'Sick leave since 9 Dec' }),
  row('e-sara', 'Sara Support', { department: delivery, team: support, manager: { id: 'e-vesna', name: 'Vesna Owner' }, status: 'non_working', label: 'Not a working day' }),
  row('e-nova', 'Nova Future', { department: delivery, status: 'not_employed', label: 'Not employed', detail: 'Starts 4 Jan 2027' }),
];
const none: StatusFilter = { q: '', department: null, team: null, manager: null, status: null, all: false, grouped: true };

describe("Today's status: statuses (CD-591)", () => {
  it('shows sick leave as Time off and never a business trip', () => {
    assert.equal(statusValue('sick_leave'), 'time_off');
    assert.equal(statusValue('time_off'), 'time_off');
    assert.equal(statusValue('business_trip'), 'working');
  });

  it('offers Not employed only with former and future employees shown, and no business trip', () => {
    assert.deepEqual(statusOptions(false), ['working', 'time_off', 'public_holiday', 'non_working']);
    assert.deepEqual(statusOptions(true), ['working', 'time_off', 'public_holiday', 'non_working', 'not_employed']);
  });

  it("reads the address's status: an old sick_leave link is Time off; unknown values and hidden Not employed are none", () => {
    assert.equal(readStatus('sick_leave', false), 'time_off');
    assert.equal(readStatus('business_trip', false), null);
    assert.equal(readStatus('not_employed', false), null);
    assert.equal(readStatus('not_employed', true), 'not_employed');
    assert.equal(readStatus(null, false), null);
  });
});

describe("Today's status: tiles and filters (CD-591)", () => {
  it('counts Working and Time off (sick leave included) of everyone in scope, leaving the not employed out by default', () => {
    assert.deepEqual(tileCounts(scopedRows(rows, none)), { working: 2, timeOff: 2, of: 5 });
    assert.deepEqual(tileCounts(scopedRows(rows, { ...none, all: true })), { working: 2, timeOff: 2, of: 6 });
  });

  it('keeps N to the other filters: the Status filter narrows the table, not the tiles', () => {
    const scoped = scopedRows(rows, { ...none, status: 'time_off' });
    assert.equal(tileCounts(scoped).of, 5);
    assert.deepEqual(
      shownRows(scoped, 'time_off').map((r) => r.id),
      ['e-luka', 'e-ana'],
    );
  });

  it('searches by name, folding đ and accents', () => {
    assert.deepEqual(
      scopedRows(rows, { ...none, q: 'djuric' }).map((r) => r.id),
      ['e-luka'],
    );
    assert.deepEqual(
      scopedRows(rows, { ...none, q: 'Đur' }).map((r) => r.id),
      ['e-luka'],
    );
  });

  it("filters by department, team, and a manager's whole subtree", () => {
    assert.deepEqual(
      scopedRows(rows, { ...none, department: sales.id }).map((r) => r.id),
      ['e-nikola', 'e-luka', 'e-ana'],
    );
    assert.deepEqual(
      scopedRows(rows, { ...none, team: support.id }).map((r) => r.id),
      ['e-sara'],
    );
    assert.deepEqual(
      scopedRows(rows, { ...none, manager: 'e-vesna' }).map((r) => r.id),
      ['e-nikola', 'e-luka', 'e-ana', 'e-sara'],
    );
  });

  it('narrows the Team chip to the picked department', () => {
    assert.deepEqual(
      chipOptions(rows, null).teams.map((t) => t.id),
      [field.id, support.id],
    );
    assert.deepEqual(
      chipOptions(rows, delivery.id).teams.map((t) => t.id),
      [support.id],
    );
    assert.deepEqual(
      chipOptions(rows, null).managers.map((m) => m.id),
      ['e-nikola', 'e-vesna'],
    );
  });

  it('shows Clear when anything differs from its default', () => {
    assert.equal(statusFilterChanged(none), false);
    assert.equal(statusFilterChanged({ ...none, q: '  ' }), false);
    assert.equal(statusFilterChanged({ ...none, grouped: false }), true);
    assert.equal(statusFilterChanged({ ...none, all: true }), true);
    assert.equal(statusFilterChanged({ ...none, status: 'working' }), true);
  });
});

describe("Today's status: the table (CD-591)", () => {
  it('groups by department in the chip order, No department last, empty groups left out, names sorted', () => {
    const scoped = scopedRows(rows, none);
    const groups = statusGroups(scoped, chipOptions(rows, null).departments, true);
    assert.deepEqual(
      groups.map((g) => [g.id, g.rows.map((r) => r.id)]),
      [
        [delivery.id, ['e-sara']],
        [sales.id, ['e-ana', 'e-luka', 'e-nikola']],
        ['none', ['e-vesna']],
      ],
    );
    assert.deepEqual(statusGroups([], chipOptions(rows, null).departments, true), []);
  });

  it('is one unnamed group when flat', () => {
    const groups = statusGroups(scopedRows(rows, none), [], false);
    assert.equal(groups.length, 1);
    assert.equal(groups[0]!.name, '');
    assert.equal(groups[0]!.rows.length, 5);
  });

  it('shows the team, empty when none; a flat list shows the department instead', () => {
    assert.equal(teamCell(rows[2]!, true), 'Field sales');
    assert.equal(teamCell(rows[1]!, true), '', 'the group row already names the department');
    assert.equal(teamCell(rows[0]!, true), '');
    assert.equal(teamCell(rows[2]!, false), 'Field sales');
    assert.equal(teamCell(rows[1]!, false), 'Sales');
    assert.equal(teamCell(rows[0]!, false), '');
  });

  it('writes the day as "Thursday 10 Dec 2026"', () => {
    assert.equal(longDate('2026-12-10'), 'Thursday 10 Dec 2026');
    assert.equal(longDate('2027-01-03'), 'Sunday 3 Jan 2027');
  });
});
