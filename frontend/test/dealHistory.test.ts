// The opportunity's Activity tab (CD-558): field changes and activity merged, with who and when.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dealActivityText, dealChangeText, dealHistoryRows, dealValueText } from '../src/store/dealHistory.ts';

const change = (field: string | null, oldValue: unknown, newValue: unknown, extra: Record<string, unknown> = {}) => ({
  id: 'h' + Math.random(),
  action: 'updated' as const,
  field,
  oldValue,
  newValue,
  oldLabel: null,
  newLabel: null,
  actor: { userId: 'u1', name: 'Ana Petrović' },
  changedAt: '2026-11-04T10:00:00Z',
  ...extra,
});

describe('dealChangeText', () => {
  it('says what changed, with names for ids', () => {
    assert.equal(dealChangeText(change('amount', '0.00', '1200.00')), 'changed Value from 0.00 to 1200.00');
    assert.equal(dealChangeText(change('ownerUserId', 'u1', 'u2', { oldLabel: 'Ana', newLabel: 'Milan' })), 'changed Opportunity owner from Ana to Milan');
    assert.equal(dealChangeText(change('pain', null, 'Outages')), 'changed Pain from empty to Outages');
    assert.equal(dealChangeText(change('qualificationSteps', [], ['Confirm budget', 'Agree on timeline'])), 'changed To be qualified from empty to Confirm budget, Agree on timeline');
    assert.equal(dealChangeText(change('taxMode', 'exclusive', 'inclusive')), 'changed Tax from Tax exclusive to Tax inclusive');
  });
  it('the creation', () => {
    assert.equal(dealChangeText({ ...change(null, null, null), action: 'created' }), 'created the opportunity');
  });
  it('leaves out what the timeline already says, and what is not a sentence', () => {
    for (const field of ['stageId', 'qualifiedAt', 'lostReason', 'discounts', 'installments', 'fitScore']) assert.equal(dealChangeText(change(field, 1, 2)), null, field);
  });
});

describe('dealValueText', () => {
  it('shortens a long text', () => {
    assert.equal(dealValueText('pain', 'x'.repeat(100), null).length, 89);
  });
});

describe('dealActivityText', () => {
  it('is the title, then what it says, keeping the title as it is', () => {
    assert.equal(dealActivityText({ title: 'Note', detail: 'Call back\non Monday' }), 'Note: Call back on Monday');
    assert.equal(dealActivityText({ title: 'Meeting scheduled · Kickoff', detail: '' }), 'Meeting scheduled · Kickoff');
  });
});

describe('dealHistoryRows', () => {
  it('merges both, newest first, with who; an entry just made is on top', () => {
    const rows = dealHistoryRows(
      [change('amount', '0', '100', { changedAt: '2026-11-04T10:00:00Z' })],
      [
        { date: '5 Nov', channel: 'NT', title: 'Note', detail: 'Later', actor: 'Milan', at: '2026-11-05T09:00:00Z', id: 'a1' },
        { date: '3 Nov', channel: 'SYS', title: 'Opportunity created', detail: '', actor: null, at: '2026-11-03T09:00:00Z', id: 'a2' },
        { date: 'Today', channel: 'NT', title: 'Note', detail: 'Just now', actor: 'Ana' },
      ],
    );
    assert.deepEqual(
      rows.map((r) => [r.actor, r.text]),
      [
        ['Ana', 'Note: Just now'],
        ['Milan', 'Note: Later'],
        ['Ana Petrović', 'changed Value from 0 to 100'],
        [null, 'Opportunity created'],
      ],
    );
  });
});
