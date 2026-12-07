// Unit tests of Settings → Time off's request types table (CD-582): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiTimeOffReason } from '../src/lib/timeOffApi.ts';
import { builtInNames, defaultSickType, holidayYears, nameProblem, policyLine, readDaysPerOccasion, requestTypeRows } from '../src/screens/settings/requestTypes.ts';

const reason = (over: Partial<ApiTimeOffReason>): ApiTimeOffReason => ({ id: over.name ?? 'r', kind: 'paid_leave', name: 'Marriage', maxDays: 5, countsTowardLimit: true, paidByEmployer: true, active: true, position: 1, used: 0, ...over });
const sickType = (name: string, isDefault?: boolean) => ({ id: name, name, payerNote: null, active: true, used: 0, isDefault });

describe('requestTypeRows', () => {
  const reasons = [
    reason({ name: 'Marriage' }),
    reason({ name: 'Blood donation', maxDays: 2, countsTowardLimit: false }),
    reason({ name: 'Moving house', maxDays: null, countsTowardLimit: false, active: false }),
    reason({ kind: 'other_absence', name: 'Maternity leave', maxDays: null, countsTowardLimit: false, paidByEmployer: false }),
    reason({ kind: 'other_absence', name: 'Military service', maxDays: null, countsTowardLimit: false, paidByEmployer: false }),
  ];
  const rows = requestTypeRows(reasons, { vacation: 'Vacation', sick: 'Sick leave', unpaid: 'Unpaid leave' });

  it("reads Vacation, Sick leave, the paid types, Unpaid leave, then the other unpaid types, each with its kind", () => {
    assert.deepEqual(
      rows.map((r) => [r.name, r.kind]),
      [
        ['Vacation', 'vacation'],
        ['Sick leave', 'sick'],
        ['Marriage', 'paid'],
        ['Blood donation', 'paid'],
        ['Moving house', 'paid'],
        ['Unpaid leave', 'unpaid'],
        ['Maternity leave', 'unpaid'],
        ['Military service', 'unpaid'],
      ],
    );
  });

  it('shows Days and Yearly limit by kind, "-" where there is nothing', () => {
    const by = (name: string) => rows.find((r) => r.name === name)!;
    assert.deepEqual([by('Vacation').days, by('Vacation').limit], ['From the vacation policy', '-']);
    assert.deepEqual([by('Marriage').days, by('Marriage').limit], ['5', 'Counts toward it']);
    assert.deepEqual([by('Blood donation').days, by('Blood donation').limit], ['2', '-']);
    assert.deepEqual([by('Moving house').days, by('Moving house').limit], ['-', '-']);
    assert.deepEqual([by('Sick leave').days, by('Unpaid leave').days, by('Maternity leave').days], ['-', '-', '-']);
  });

  it('marks the three built-ins, and keeps an inactive type in the table', () => {
    assert.deepEqual(
      rows.filter((r) => r.builtIn).map((r) => r.name),
      ['Vacation', 'Sick leave', 'Unpaid leave'],
    );
    assert.equal(rows.find((r) => r.name === 'Moving house')!.active, false);
  });
});

describe('built-in names', () => {
  it('uses the workspace names, else the defaults', () => {
    const settings = { paidLeaveYearlyLimit: 5, decisionCopyAdmins: false, decisionCopyEmails: [] };
    assert.deepEqual(builtInNames(settings, null), { vacation: 'Vacation', sick: 'Sick leave', unpaid: 'Unpaid leave' });
    assert.deepEqual(builtInNames({ ...settings, vacationName: 'Godišnji odmor', unpaidLeaveName: ' ' }, sickType('Bolovanje')), { vacation: 'Godišnji odmor', sick: 'Bolovanje', unpaid: 'Unpaid leave' });
  });

  it('finds the sick leave type by its default flag, else by the name "Sick leave"', () => {
    assert.equal(defaultSickType([sickType('Pregnancy related'), sickType('Bolovanje', true)])?.name, 'Bolovanje');
    assert.equal(defaultSickType([sickType('Pregnancy related'), sickType('sick leave')])?.name, 'sick leave');
    assert.equal(defaultSickType([sickType('Pregnancy related')]), null);
    assert.equal(defaultSickType(null), null);
  });
});

describe('policyLine', () => {
  const p = { baseDays: 20, maxDays: null, experienceRules: [{ fromYears: 10, extraDays: 2 }, { fromYears: 5, extraDays: 1 }], carryOver: true, carryOverCap: null, employees: 38 };
  it('reads days, extra days, carry-over and people', () => {
    assert.equal(policyLine(p), '20 days, +1 from 5 years, +2 from 10 years, carry over until 30 June, 38 people');
    assert.equal(policyLine({ ...p, maxDays: 25, experienceRules: [], carryOver: false, employees: 1 }), '20 days, at most 25, no carry-over, 1 person');
    assert.equal(policyLine({ ...p, experienceRules: [{ fromYears: 1, extraDays: 1 }], carryOverCap: 5 }), '20 days, +1 from 1 year, carry over up to 5 days until 30 June, 38 people');
  });
  it('has no middle dot', () => assert.doesNotMatch(policyLine(p), /·/));
});

describe('fields', () => {
  it('needs a name', () => {
    assert.equal(nameProblem('  '), 'Give the request type a name');
    assert.equal(nameProblem('Moving house'), '');
  });
  it('reads days per occasion: empty is no limit, else 1 to 60', () => {
    assert.deepEqual(readDaysPerOccasion(''), { days: null });
    assert.deepEqual(readDaysPerOccasion(' 5 '), { days: 5 });
    for (const bad of ['0', '61', '2.5', 'x']) assert.ok('problem' in readDaysPerOccasion(bad), bad);
  });
  it('offers last, this and next year for holidays', () => assert.deepEqual(holidayYears(2026), [2025, 2026, 2027]));
});
