// An opportunity this tab saved stays as saved in the last load (`npm test` in frontend). The v1.0.3
// promote's e2e caught a reopened opportunity back on Won: a live refresh of other lists rebuilt it
// from the last load's row, from before the Reopen.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiDeal, ApiDealRow, ApiFunnel } from '../src/lib/api.ts';
import { lateDaysOf, stageTargetDays, withSavedDeal } from '../src/store/dealRows.ts';

const NOW = Date.parse('2026-12-05T12:00:00.000Z');
const deal = (over: Partial<ApiDeal> = {}): ApiDeal =>
  ({
    id: 'd1',
    title: 'Fleet',
    stageId: 'won',
    stageEnteredAt: '2026-12-01T10:00:00.000Z',
    outcome: 'won',
    lostAt: null,
    updatedAt: '2026-12-05T10:00:00.000Z',
    stageLateDays: 0,
    ...over,
  }) as ApiDeal;
const row = (over: Partial<ApiDeal> = {}): ApiDealRow => ({ deal: deal(over), contactIds: ['c1'], ownerName: 'Wes Winner' });
// A write's answer: the deal without the list's computed late days.
const answer = (over: Partial<ApiDeal>): ApiDeal => {
  const { stageLateDays: _late, ...rest } = deal(over);
  return rest as ApiDeal;
};

describe('withSavedDeal', () => {
  it('a Reopen answer replaces the won row: open, in the stage before Won', () => {
    const saved = answer({ stageId: 'negotiation', outcome: 'open', stageEnteredAt: '2026-12-05T10:00:01.000Z', updatedAt: '2026-12-05T10:00:01.000Z' });
    const next = withSavedDeal(row(), saved, 7, NOW);
    assert.equal(next.deal.outcome, 'open');
    assert.equal(next.deal.stageId, 'negotiation');
    assert.equal(next.deal.updatedAt, '2026-12-05T10:00:01.000Z');
    assert.equal(next.deal.stageLateDays, 0, 'just entered');
  });

  it("keeps the row's own fields: contacts and owner name", () => {
    const next = withSavedDeal(row(), answer({ title: 'Fleet 2', updatedAt: '2026-12-05T10:00:01.000Z' }), null, NOW);
    assert.equal(next.deal.title, 'Fleet 2');
    assert.deepEqual(next.contactIds, ['c1']);
    assert.equal(next.ownerName, 'Wes Winner');
  });

  it('an answer older than the row (two writes crossed) leaves the row as it is', () => {
    const r = row({ stageId: 'negotiation', outcome: 'open', updatedAt: '2026-12-05T10:00:02.000Z' });
    assert.equal(withSavedDeal(r, answer({ stageId: 'won', outcome: 'won', updatedAt: '2026-12-05T10:00:01.000Z' }), null, NOW), r);
  });

  it('late days are counted again from the stage target: a move starts them at 0, a field save keeps the count', () => {
    // In Proposal since 1 Dec (4 whole days), target 2: 2 days late.
    const late = row({ stageId: 'proposal', outcome: 'open', stageLateDays: 2 });
    const moved = withSavedDeal(late, answer({ stageId: 'negotiation', outcome: 'open', stageEnteredAt: '2026-12-05T10:00:01.000Z', updatedAt: '2026-12-05T10:00:01.000Z' }), 2, NOW);
    assert.equal(moved.deal.stageLateDays, 0);
    const titled = withSavedDeal(late, answer({ stageId: 'proposal', outcome: 'open', title: 'Fleet 2', updatedAt: '2026-12-05T10:00:01.000Z' }), 2, NOW);
    assert.equal(titled.deal.stageLateDays, 2);
  });

  it('a lost one has no late days, and reopened in the same stage it is late again (Bugbot on #269)', () => {
    const open = row({ stageId: 'proposal', outcome: 'open', stageLateDays: 2 });
    const lost = withSavedDeal(open, answer({ stageId: 'proposal', outcome: 'lost', lostAt: '2026-12-05T10:00:01.000Z', updatedAt: '2026-12-05T10:00:01.000Z' }), 2, NOW);
    assert.equal(lost.deal.stageLateDays, 0);
    const reopened = withSavedDeal(lost, answer({ stageId: 'proposal', outcome: 'open', lostAt: null, updatedAt: '2026-12-05T10:00:02.000Z' }), 2, NOW);
    assert.equal(reopened.deal.stageLateDays, 2);
  });

  it('late days in the answer win', () => {
    const r = row({ stageId: 'proposal', outcome: 'open', stageLateDays: 2 });
    assert.equal(withSavedDeal(r, { ...answer({ stageId: 'proposal', outcome: 'open', updatedAt: '2026-12-05T10:00:01.000Z' }), stageLateDays: 6 }, 2, NOW).deal.stageLateDays, 6);
  });
});

describe('lateDaysOf (as the API counts them)', () => {
  const at = (iso: string) => ({ outcome: 'open' as const, stageEnteredAt: iso });
  it('whole days in the stage minus the target, never below 0', () => {
    assert.equal(lateDaysOf(at('2026-11-25T12:00:00.000Z'), 7, NOW), 3);
    assert.equal(lateDaysOf(at('2026-11-25T12:00:01.000Z'), 7, NOW), 2, 'not a whole tenth day yet');
    assert.equal(lateDaysOf(at('2026-12-04T12:00:00.000Z'), 7, NOW), 0);
  });
  it('no target, or won or lost: 0', () => {
    assert.equal(lateDaysOf(at('2026-11-01T00:00:00.000Z'), null, NOW), 0);
    assert.equal(lateDaysOf(at('2026-11-01T00:00:00.000Z'), 0, NOW), 0);
    assert.equal(lateDaysOf({ outcome: 'won', stageEnteredAt: '2026-11-01T00:00:00.000Z' }, 7, NOW), 0);
    assert.equal(lateDaysOf({ outcome: 'lost', stageEnteredAt: '2026-11-01T00:00:00.000Z' }, 7, NOW), 0);
  });
});

describe('stageTargetDays', () => {
  const funnels = [
    { id: 'f1', targetDays: 10, stages: [{ id: 's1', targetDays: 3 }, { id: 's2', targetDays: null }] },
    { id: 'f2', targetDays: null, stages: [{ id: 's3', targetDays: null }] },
  ] as unknown as ApiFunnel[];
  it("the stage's own target, else its funnel's, else none", () => {
    assert.equal(stageTargetDays(funnels, 's1'), 3);
    assert.equal(stageTargetDays(funnels, 's2'), 10);
    assert.equal(stageTargetDays(funnels, 's3'), null);
    assert.equal(stageTargetDays(funnels, 'gone'), null);
  });
});
