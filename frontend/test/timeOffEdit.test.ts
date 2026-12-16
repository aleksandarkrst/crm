// Unit tests of the Person page's Time off Edit dialog (CD-589): Save sends only what the user changed
// against the values the dialog opened with, checks only those, and reports what saved before a call
// failed. `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { editValues, isEmptyPlan, planEdit, saveEdit, type EditPlan } from '../src/store/timeOffEdit.ts';

const profile = (extra: Partial<{ policyId: string; prior: number; years: { year: number; individualDays: number; individualReason: string | null }[] }> = {}) => ({
  policy: { id: extra.policyId ?? 'standard', name: 'Standard' },
  priorExperienceMonths: extra.prior ?? 30,
  currentYear: 2026,
  entitlements: extra.years ?? [
    { year: 2025, individualDays: 1, individualReason: 'Old' },
    { year: 2026, individualDays: 0, individualReason: null },
    { year: 2027, individualDays: 3, individualReason: null },
  ],
});

describe('editValues', () => {
  it('opens with the policy, the prior experience as years and months, and this year and the next', () => {
    assert.deepEqual(editValues(profile()), {
      policyId: 'standard',
      priorYears: '2',
      priorMonths: '6',
      years: { '2026': { days: '0', reason: '' }, '2027': { days: '3', reason: '' } },
    });
  });
});

describe('planEdit', () => {
  const opened = editValues(profile());

  it('sends nothing when nothing changed, even a year with days and no reason', () => {
    const plan = planEdit(opened, opened);
    assert.ok(!('problem' in plan));
    assert.ok(isEmptyPlan(plan));
  });

  it('sends only the year the user changed, with the reason trimmed', () => {
    const now = { ...opened, years: { ...opened.years, '2026': { days: '2', reason: ' Collective agreement ' } } };
    assert.deepEqual(planEdit(opened, now), { profile: {}, years: [{ year: 2026, individualDays: 2, individualReason: 'Collective agreement' }] });
  });

  it('clears the reason with the days', () => {
    const now = { ...opened, years: { ...opened.years, '2027': { days: '0', reason: 'gone' } } };
    assert.deepEqual(planEdit(opened, now), { profile: {}, years: [{ year: 2027, individualDays: 0, individualReason: null }] });
  });

  it('sends the policy and the prior experience only when changed', () => {
    assert.deepEqual(planEdit(opened, { ...opened, policyId: 'senior' }), { profile: { policyId: 'senior' }, years: [] });
    assert.deepEqual(planEdit(opened, { ...opened, priorMonths: '7' }), { profile: { priorExperienceMonths: 31 }, years: [] });
  });

  it('compares with the values it opened with, not a profile re-read meanwhile', () => {
    // Another Admin gave 2026 five days while the dialog was open; this user only changed the policy.
    const reread = editValues(profile({ years: [{ year: 2026, individualDays: 5, individualReason: 'Theirs' }] }));
    assert.equal(reread.years['2026']?.days, '5');
    assert.deepEqual(planEdit(opened, { ...opened, policyId: 'senior' }), { profile: { policyId: 'senior' }, years: [] });
  });

  it('ignores a year that was not there when the dialog opened', () => {
    const now = { ...opened, years: { ...opened.years, '2028': { days: '4', reason: 'New' } } };
    assert.deepEqual(planEdit(opened, now), { profile: {}, years: [] });
  });

  it('names the problem and the year to show', () => {
    assert.deepEqual(planEdit(opened, { ...opened, years: { ...opened.years, '2027': { days: '61', reason: 'x' } } }), { problem: 'Individual days 2027 are 0 to 60', year: '2027' });
    assert.deepEqual(planEdit(opened, { ...opened, years: { ...opened.years, '2026': { days: '2', reason: ' ' } } }), { problem: 'A reason is needed for the individual days of 2026', year: '2026' });
    assert.deepEqual(planEdit(opened, { ...opened, priorMonths: '12' }), { problem: 'Prior experience is years and months (0 to 11), up to 50 years' });
  });
});

describe('saveEdit', () => {
  const plan: EditPlan = {
    profile: { policyId: 'senior' },
    years: [
      { year: 2026, individualDays: 2, individualReason: 'A' },
      { year: 2027, individualDays: 1, individualReason: 'B' },
    ],
  };
  const fakeApi = (failOn?: number) => {
    const calls: string[] = [];
    return {
      calls,
      api: {
        updateProfile: async (_id: string, patch: EditPlan['profile']) => (calls.push(`profile ${patch.policyId}`), 'after profile'),
        updateEntitlement: async (_id: string, year: number) => {
          calls.push(`year ${year}`);
          if (year === failOn) throw new Error('refused');
          return `after ${year}`;
        },
      },
    };
  };

  it('sends the profile, then each year, and returns the last profile', async () => {
    const { api, calls } = fakeApi();
    assert.deepEqual(await saveEdit(api, 'e1', plan), { saved: 'after 2027' });
    assert.deepEqual(calls, ['profile senior', 'year 2026', 'year 2027']);
  });

  it('reports what saved before a call failed, and stops there', async () => {
    const { api, calls } = fakeApi(2026);
    const res = await saveEdit(api, 'e1', plan);
    assert.equal(res.saved, 'after profile');
    assert.equal((res.error as Error).message, 'refused');
    assert.deepEqual(calls, ['profile senior', 'year 2026']);
  });

  it('reports nothing saved when the first call fails', async () => {
    const api = { updateProfile: async () => Promise.reject(new Error('down')), updateEntitlement: async () => 'x' };
    const res = await saveEdit(api, 'e1', plan);
    assert.equal(res.saved, undefined);
    assert.equal((res.error as Error).message, 'down');
  });
});
