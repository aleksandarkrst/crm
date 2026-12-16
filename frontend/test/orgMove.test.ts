// Unit tests of the Org chart's move confirmations and drag hints (CD-588): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiOrgUnit } from '../src/lib/api.ts';
import { dropHint, orgMove, todayLine } from '../src/store/orgChart.ts';

const unit = (id: string, name: string, parentId: string | null = null, leadEmployeeId: string | null = null) =>
  ({ id, levelId: 'l', parentId, name, code: null, leadEmployeeId, leadName: null, version: '', members: 0, units: 0 }) as ApiOrgUnit;

// Sales (lead Dragan); Delivery (lead Maja) → Implementation (lead Nikola), Support (no lead).
const units = [unit('sales', 'Sales', null, 'dragan'), unit('delivery', 'Delivery', null, 'maja'), unit('impl', 'Implementation', 'delivery', 'nikola'), unit('support', 'Support', 'delivery')];
const people = [
  { id: 'vesna', fullName: 'Vesna Jovanović' },
  { id: 'dragan', fullName: 'Dragan Popović' },
  { id: 'maja', fullName: 'Maja Lukić' },
  { id: 'nikola', fullName: 'Nikola Pavlović' },
  { id: 'luka', fullName: 'Luka Đurić' },
];
const luka = { id: 'luka', unitId: 'sales', managerId: 'dragan' };

describe('orgMove', () => {
  it('names the teams by path and the lead who becomes the manager', () => {
    assert.deepEqual(orgMove(units, people, luka, 'impl', 'vesna'), { from: 'Sales', to: 'Delivery › Implementation', oldManager: 'Dragan Popović', newManager: 'Nikola Pavlović', managerChanges: true });
  });

  it('takes the lead above when the team has none', () => {
    const move = orgMove(units, people, luka, 'support', 'vesna');
    assert.equal(move.newManager, 'Maja Lukić');
    assert.equal(move.managerChanges, true);
  });

  it('keeps the manager when it would not change, and on "No team"', () => {
    const fromImpl = { id: 'luka', unitId: 'impl', managerId: 'nikola' };
    assert.equal(orgMove(units, people, { ...fromImpl, unitId: 'support', managerId: 'maja' }, 'support', 'vesna').managerChanges, false);
    const out = orgMove(units, people, fromImpl, null, 'vesna');
    assert.deepEqual(out, { from: 'Delivery › Implementation', to: null, oldManager: 'Nikola Pavlović', newManager: 'Nikola Pavlović', managerChanges: false });
  });

  it('says "no team" and "no manager" for someone without either', () => {
    const petar = { id: 'petar', unitId: null, managerId: null };
    const move = orgMove(units, people, petar, 'sales', 'vesna');
    assert.equal(move.from, null);
    assert.equal(move.oldManager, null);
    assert.equal(todayLine(move), 'Today they have no team and no manager.');
  });
});

describe('the move sheet and the drag hint', () => {
  it('says where they are today', () => {
    assert.equal(todayLine(orgMove(units, people, luka, 'impl', 'vesna')), 'Today they are in Sales and report to Dragan Popović.');
    assert.equal(todayLine({ from: 'Sales', to: null, oldManager: null, newManager: null, managerChanges: false }), 'Today they are in Sales and have no manager.');
  });

  it('hints the move, the new manager only when it changes', () => {
    assert.equal(dropHint('Luka Đurić', { kind: 'unit', move: orgMove(units, people, luka, 'impl', 'vesna') }), 'Drop to move Luka Đurić here. Nikola Pavlović becomes their manager.');
    const same = orgMove(units, people, { id: 'luka', unitId: 'support', managerId: 'maja' }, 'delivery', 'vesna');
    assert.equal(dropHint('Luka Đurić', { kind: 'unit', move: same }), 'Drop to move Luka Đurić here.');
    assert.equal(dropHint('Luka Đurić', { kind: 'unit', move: orgMove(units, people, luka, null, 'vesna') }), 'Drop to take Luka Đurić out of their team.');
    assert.equal(dropHint('Luka Đurić', { kind: 'person', manager: 'Maja Lukić' }), "Drop to make Maja Lukić Luka Đurić's manager.");
  });

  it('never uses a middle dot', () => {
    const texts = [todayLine(orgMove(units, people, luka, 'impl', 'vesna')), dropHint('Luka Đurić', { kind: 'unit', move: orgMove(units, people, luka, 'impl', 'vesna') })];
    for (const t of texts) assert.ok(!t.includes('·'), t);
  });
});
