// Unit tests of Time off → Balances (CD-579): the line under a name, the Expiring 30 Jun cell, the signed
// adjustments, Adjust balance's Days rule, the filters from the URL and the selection kept after a filter. `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adjustDays, balancesFilters, employeesCount, expiringLabel, managerOptions, rowSubLine, selectedShown, signedDays, sortByName } from '../src/store/timeOffBalances.ts';

const emp = (over: Partial<{ hasStartDate: boolean; jobTitle: string | null }> = {}) => ({ id: 'e-1', fullName: 'Luka Đurić', jobTitle: 'Analyst', hasStartDate: true, ...over });

describe('balances: the line under a name', () => {
  it('shows the unit', () => assert.equal(rowSubLine({ unit: { id: 'u', name: 'Data team' }, employee: emp() }), 'Data team'));
  it('adds "Start date missing" with a comma, no middle dot', () => assert.equal(rowSubLine({ unit: { id: 'u', name: 'Data team' }, employee: emp({ hasStartDate: false }) }), 'Data team, Start date missing'));
  it('reads "Start date missing" alone without a unit', () => assert.equal(rowSubLine({ unit: null, employee: emp({ hasStartDate: false }) }), 'Start date missing'));
  it('falls back to the job title without a unit', () => assert.equal(rowSubLine({ unit: null, employee: emp() }), 'Analyst'));
  it('is empty without a unit or a job title', () => assert.equal(rowSubLine({ unit: null, employee: emp({ jobTitle: null }) }), ''));
});

describe('balances: figures', () => {
  it('Expiring 30 Jun is "-" when none', () => {
    assert.equal(expiringLabel(0), '-');
    assert.equal(expiringLabel(3), '3');
  });
  it('adjustments are signed', () => {
    assert.equal(signedDays(2), '+2');
    assert.equal(signedDays(-3), '-3');
    assert.equal(signedDays(0), '0');
  });
  it('counts employees', () => {
    assert.equal(employeesCount(1), '1 employee');
    assert.equal(employeesCount(2), '2 employees');
  });
});

describe('balances: Adjust balance days', () => {
  it('takes a whole number from -60 to 60', () => {
    assert.equal(adjustDays('2'), 2);
    assert.equal(adjustDays(' -5 '), -5);
    assert.equal(adjustDays('+60'), 60);
    assert.equal(adjustDays('-60'), -60);
  });
  it('refuses 0, out of range, decimals and text', () => {
    for (const t of ['0', '61', '-61', '1.5', 'two', '']) assert.equal(adjustDays(t), null, t);
  });
});

describe('balances: filters and selection', () => {
  it('reads the filters from the URL', () => {
    assert.deepEqual(balancesFilters(new URLSearchParams('year=2025&unit=u1&manager=m1&policy=p1&expiring=1')), { year: 2025, unitId: 'u1', managerId: 'm1', policyId: 'p1', expiring: true });
    assert.deepEqual(balancesFilters(new URLSearchParams('year=nope')), { year: undefined, unitId: undefined, managerId: undefined, policyId: undefined, expiring: false });
  });
  it('sorts by last name in Serbian order: Č after C, Đ after D, Ž after Z', () => {
    const rows = ['Luka Đurić', 'Jelena Savić', 'Dragan Dimić', 'Ana Čolić', 'Mia Colić', 'Zoran Žikić', 'Ivan Zec'].map((fullName) => ({ employee: { fullName } }));
    assert.deepEqual(
      sortByName(rows).map((r) => r.employee.fullName),
      ['Mia Colić', 'Ana Čolić', 'Dragan Dimić', 'Luka Đurić', 'Jelena Savić', 'Ivan Zec', 'Zoran Žikić'],
    );
  });
  it('lists every manager of all the people, in Serbian order, whatever the table shows', () => {
    const people = [
      { id: 'm1', fullName: 'Zoran Žikić', managerId: null },
      { id: 'm2', fullName: 'Dragan Đokić', managerId: 'm1' },
      { id: 'e1', fullName: 'Ana Marković', managerId: 'm2' },
      { id: 'e2', fullName: 'Luka Ilić', managerId: 'm1' },
    ];
    assert.deepEqual(managerOptions(people, null), [
      { value: 'm2', label: 'Dragan Đokić' },
      { value: 'm1', label: 'Zoran Žikić' },
    ]);
    assert.deepEqual(
      managerOptions(people, 'm2').map((o) => o.value),
      ['m2', 'm1'],
      'picking one keeps the others',
    );
  });
  it('keeps the picked manager listed before the people are read, so the chip names the URL value', () => {
    assert.deepEqual(managerOptions([], 'm9'), [{ value: 'm9', label: 'Unknown manager' }]);
  });
  it('keeps only the selected rows still shown, in the table order', () => {
    const rows = [{ employee: emp({}) }, { employee: { ...emp(), id: 'e-3' } }];
    assert.deepEqual(selectedShown(new Set(['e-3', 'e-2', 'e-1']), rows), ['e-1', 'e-3']);
  });
});
