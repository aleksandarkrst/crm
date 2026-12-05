// An opportunity this tab saved stays as saved in the last load (`npm test` in frontend). The v1.0.3
// promote's e2e caught a reopened opportunity back on Won: a live refresh of other lists rebuilt it
// from the last load's row, from before the Reopen.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiDeal, ApiDealRow } from '../src/lib/api.ts';
import { withSavedDeal } from '../src/store/dealRows.ts';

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
    const next = withSavedDeal(row(), saved);
    assert.equal(next.deal.outcome, 'open');
    assert.equal(next.deal.stageId, 'negotiation');
    assert.equal(next.deal.updatedAt, '2026-12-05T10:00:01.000Z');
  });

  it("keeps the row's own fields: contacts and owner name", () => {
    const next = withSavedDeal(row(), answer({ title: 'Fleet 2', updatedAt: '2026-12-05T10:00:01.000Z' }));
    assert.equal(next.deal.title, 'Fleet 2');
    assert.deepEqual(next.contactIds, ['c1']);
    assert.equal(next.ownerName, 'Wes Winner');
  });

  it('an answer older than the row (two writes crossed) leaves the row as it is', () => {
    const r = row({ stageId: 'negotiation', outcome: 'open', updatedAt: '2026-12-05T10:00:02.000Z' });
    assert.equal(withSavedDeal(r, answer({ stageId: 'won', outcome: 'won', updatedAt: '2026-12-05T10:00:01.000Z' })), r);
  });

  it('a new stage starts its late days at 0; a field save keeps them', () => {
    const late = row({ stageId: 'proposal', outcome: 'open', stageLateDays: 4 });
    const moved = withSavedDeal(late, answer({ stageId: 'negotiation', outcome: 'open', stageEnteredAt: '2026-12-05T10:00:01.000Z', updatedAt: '2026-12-05T10:00:01.000Z' }));
    assert.equal(moved.deal.stageLateDays, 0);
    const titled = withSavedDeal(late, answer({ stageId: 'proposal', outcome: 'open', title: 'Fleet 2', updatedAt: '2026-12-05T10:00:01.000Z' }));
    assert.equal(titled.deal.stageLateDays, 4);
  });

  it('a close (lost in the same stage) has no late days; given late days win', () => {
    const late = row({ stageId: 'proposal', outcome: 'open', stageLateDays: 4 });
    const lost = withSavedDeal(late, answer({ stageId: 'proposal', outcome: 'lost', lostAt: '2026-12-05T10:00:01.000Z', updatedAt: '2026-12-05T10:00:01.000Z' }));
    assert.equal(lost.deal.stageLateDays, 0);
    assert.equal(withSavedDeal(late, { ...answer({ stageId: 'proposal', outcome: 'open', updatedAt: '2026-12-05T10:00:01.000Z' }), stageLateDays: 6 }).deal.stageLateDays, 6);
  });
});
