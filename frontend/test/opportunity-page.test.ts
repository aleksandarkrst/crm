// The Opportunity page's texts and rules (CD-536): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chevronTone, closedText, contactLine, daysSince, forwardBlockedText, leftOpenMeta, lockedText, openLine, sponsorTag, stageTimeText, tabFromLink, todoMeta } from '../src/store/opportunityPage.ts';

describe('the stage bar (CD-536)', () => {
  it("says what blocks a later stage, in the spec's words", () => {
    assert.equal(forwardBlockedText(['2 to-dos open in Proposal', 'Proposal approval is pending']), "Can't move forward: 2 to-dos open in Proposal; proposal approval is pending.");
  });

  it('shows the Locked line with the same blockers', () => {
    assert.equal(lockedText(["Documentation isn't marked complete in Proposal"]), "Locked: documentation isn't marked complete in Proposal, move it on with the stage bar");
  });

  it('colours past, current and later stages, and Won once won', () => {
    assert.deepEqual([0, 1, 2, 3].map((i) => chevronTone(i, 1, 'open', i === 3)), ['done', 'current', 'later', 'later']);
    assert.deepEqual([0, 1, 2, 3].map((i) => chevronTone(i, 3, 'won', i === 3)), ['done', 'done', 'done', 'won']);
    // A lost opportunity has no current stage.
    assert.equal(chevronTone(1, 1, 'lost', false), 'later');
  });

  it('writes the target and the days in this stage', () => {
    assert.equal(stageTimeText(10, 12), 'Target 10 days, in this stage 12 days');
    assert.equal(stageTimeText(1, 1), 'Target 1 day, in this stage 1 day');
    assert.equal(stageTimeText(null, 3), 'In this stage 3 days');
    assert.equal(stageTimeText(5, null), 'Target 5 days');
    assert.equal(stageTimeText(null, null), '');
  });

  it('counts whole days since a time, never below zero', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    assert.equal(daysSince('2026-11-28T13:00:00Z', now), 1);
    assert.equal(daysSince('2026-12-01T00:00:00Z', now), 0);
    assert.equal(daysSince(undefined, now), null);
    assert.equal(daysSince('not a date', now), null);
  });
});

describe('the header of a closed opportunity (CD-536)', () => {
  it('says Won today or Lost today, else the day', () => {
    assert.equal(closedText('won', '2026-11-30', '2026-11-30', '30 Nov 2026'), 'Won today');
    assert.equal(closedText('lost', '2026-11-30', '2026-11-30', '30 Nov 2026'), 'Lost today');
    assert.equal(closedText('won', '2026-11-12', '2026-11-30', '12 Nov 2026'), 'Won on 12 Nov 2026');
    assert.equal(closedText('lost', null, '2026-11-30', ''), 'Lost');
  });
});

describe('the To-do tab and the side column (CD-536)', () => {
  it('writes the lines under a to-do and on the card', () => {
    assert.equal(todoMeta('Email', 'Ana Petrović'), 'Email, Ana Petrović');
    assert.equal(todoMeta('Meeting', null), 'Meeting');
    assert.equal(openLine(2), '2 open');
    assert.equal(openLine(0), 'All done');
    assert.equal(leftOpenMeta('First touch'), 'First touch, left open');
  });

  it("writes a contact's title and role, without the placeholder dash", () => {
    assert.equal(contactLine('CFO', 'Decision maker'), 'CFO, Decision maker');
    assert.equal(contactLine('—', 'Champion'), 'Champion');
    assert.equal(contactLine('', ''), '');
  });

  it('tags the sponsor and the power sponsor', () => {
    assert.equal(sponsorTag('c1', 'c1', 'c2'), 'Sponsor');
    assert.equal(sponsorTag('c2', 'c1', 'c2'), 'Power sponsor');
    assert.equal(sponsorTag('c3', 'c1', 'c2'), null);
    assert.equal(sponsorTag(undefined, '', ''), null);
  });

  it("opens the Documents tab from Today's Review link", () => {
    assert.equal(tabFromLink('docs'), 'documents');
    assert.equal(tabFromLink(null), 'todo');
  });
});
