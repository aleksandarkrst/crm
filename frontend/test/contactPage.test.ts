import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changeSentence, historyRows } from '../src/store/companyHistory.ts';
import { birthdayIso, birthdayText, byOutcome, checkBirthday, companyLine, CONTACT_TABS, contactTouches, lastContacted, meetingLine, opportunityLine } from '../src/store/contactPage.ts';

describe('the contact page tabs', () => {
  it('are Details, Company, Opportunities, Meetings, Tasks, Projects, History', () => {
    assert.deepEqual(
      CONTACT_TABS.map((t) => t.label),
      ['Details', 'Company', 'Opportunities', 'Meetings', 'Tasks', 'Projects', 'History'],
    );
  });
});

describe('the birthday as day and month', () => {
  it('shows a stored date as "14.03."', () => {
    assert.equal(birthdayText('1985-03-14'), '14.03.');
    assert.equal(birthdayText(''), '');
    assert.equal(birthdayText(undefined), '');
  });

  it('accepts a typed day and month and tidies it', () => {
    assert.deepEqual(checkBirthday('14.03.'), { ok: true, value: '14.03.' });
    assert.deepEqual(checkBirthday('14.3'), { ok: true, value: '14.03.' });
    assert.deepEqual(checkBirthday(' 1.3. '), { ok: true, value: '01.03.' });
    assert.deepEqual(checkBirthday('29.02.'), { ok: true, value: '29.02.' });
    // A phone keypad without a dot (CD-538 review): a comma, or the four digits.
    assert.deepEqual(checkBirthday('14,03'), { ok: true, value: '14.03.' });
    assert.deepEqual(checkBirthday('1403'), { ok: true, value: '14.03.' });
    assert.deepEqual(checkBirthday(''), { ok: true, value: '' });
  });

  it('refuses a day the month does not have, or anything else', () => {
    for (const bad of ['31.04.', '30.02.', '00.01.', '14.13.', '14', 'March 14', '1985-03-14']) assert.equal(checkBirthday(bad).ok, false, bad);
  });

  it('keeps the stored year, uses 2000 without one, and 2000 for 29 February in a year without it', () => {
    assert.equal(birthdayIso('14.03.', '1985-04-12'), '1985-03-14');
    assert.equal(birthdayIso('14.03.', ''), '2000-03-14');
    assert.equal(birthdayIso('29.02.', '1985-04-12'), '2000-02-29');
    assert.equal(birthdayIso('29.02.', '1988-04-12'), '1988-02-29');
    assert.equal(birthdayIso('', '1985-04-12'), '');
  });
});

describe('the lines under a company, meeting and opportunity', () => {
  it('says the industry and city it knows', () => {
    assert.equal(companyLine('Retail', 'Novi Sad'), 'Retail, Novi Sad');
    assert.equal(companyLine('—', 'Novi Sad'), 'Novi Sad');
    assert.equal(companyLine('', ''), '');
  });

  it('says when and where a meeting is, or that the minutes were sent', () => {
    assert.equal(meetingLine({ day: '2026-03-04', time: '10:00', location: 'Belgrade office', minutesSent: false }), '4 Mar, 10:00, Belgrade office');
    assert.equal(meetingLine({ day: '2026-03-04', time: '10:00', location: 'Belgrade office', minutesSent: true }), '4 Mar, 10:00, minutes sent');
    assert.equal(meetingLine({ day: '2026-12-24', time: '09:30', location: null, minutesSent: false }), '24 Dec, 09:30');
  });

  it('says the stage and value, or Won and Lost', () => {
    assert.equal(opportunityLine('open', 'Proposal', '€12,000'), 'Proposal, €12,000');
    assert.equal(opportunityLine('won', 'Closed', '€5,000'), 'Won, €5,000');
    assert.equal(opportunityLine('lost', 'Closed', '€0'), 'Lost, €0');
  });

  it('lists open opportunities first, then won, then lost', () => {
    const rows = [
      { id: 'a', outcome: 'lost' as const },
      { id: 'b', outcome: 'open' as const },
      { id: 'c', outcome: 'won' as const },
      { id: 'd', outcome: 'open' as const },
    ];
    assert.deepEqual(
      byOutcome(rows).map((r) => r.id),
      ['b', 'd', 'c', 'a'],
    );
  });
});

describe('the contact history', () => {
  const change = (over: Record<string, unknown>) => ({ id: 'x', action: 'updated', field: 'email', oldValue: null, newValue: 'ana@acme.com', oldLabel: null, newLabel: null, label: null, actor: { id: 'u', name: 'Dora Details' }, changedAt: '2026-11-20T10:00:00Z', ...over }) as Parameters<typeof changeSentence>[0] & { id: string; changedAt: string };

  it('names contact fields and says the contact was created', () => {
    assert.equal(changeSentence(change({}), 'contact'), 'Dora Details changed Email from empty to ana@acme.com');
    assert.equal(changeSentence(change({ field: 'buyerRole', newValue: 'Influencer' }), 'contact'), 'Dora Details changed Role in the decision from empty to Influencer');
    assert.equal(changeSentence(change({ action: 'created', field: null }), 'contact'), 'Dora Details created the contact');
    assert.equal(changeSentence(change({ action: 'created', field: null })), 'Dora Details created the company');
  });

  it('merges the contact\'s changes with the activity on their opportunities, newest first', () => {
    const rows = historyRows([change({ id: 'a', changedAt: '2026-11-20T10:00:00Z' })], [{ date: '27 Nov', channel: 'PH', title: 'Call', detail: 'ok', actor: 'Ana', at: '2026-11-27T09:00:00Z' }], 'contact');
    assert.deepEqual(
      rows.map((r) => r.text),
      ['Call: ok', 'Dora Details changed Email from empty to ana@acme.com'],
    );
  });
});

describe('Last contacted (Aleksandar: "It should count emails and meetings")', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const day = (at: string) => at.slice(0, 10);

  it('is the newest held meeting or email: its day and what it was', () => {
    const touches = [
      { at: '2026-11-26T09:00:00Z', what: 'Meeting · Kickoff at Umbrella' },
      { at: '2026-11-27T15:00:00Z', what: 'Email · Umbrella rollout' },
    ];
    assert.deepEqual(lastContacted(touches, now, day, '2026-11-29'), { value: '2 days ago', sub: 'Email · Umbrella rollout' });
    assert.deepEqual(lastContacted(touches.slice(0, 1), now, day, '2026-11-29'), { value: '3 days ago', sub: 'Meeting · Kickoff at Umbrella' });
  });

  it('counts an email logged a moment ago (no time yet) as today, and nothing dated later', () => {
    assert.deepEqual(lastContacted([{ at: undefined, what: 'Email · Umbrella rollout' }], now, day, '2026-11-29'), { value: 'Today', sub: 'Email · Umbrella rollout' });
    assert.deepEqual(lastContacted([{ at: '2026-12-02T09:00:00Z', what: 'Email · Later' }], now, day, '2026-11-29'), { value: '-', sub: 'No meeting or email yet' });
  });

  it('is a plain "-" with no meeting or email', () => {
    assert.deepEqual(lastContacted([], now, day, '2026-11-29'), { value: '-', sub: 'No meeting or email yet' });
  });

  it('counts a held meeting with the contact, not a planned one whose time has passed, and only email entries', () => {
    const meetings = [
      { status: 'planned', startsAt: '2026-11-28T09:00:00Z', title: 'Missed review' },
      { status: 'held', startsAt: '2026-11-26T09:00:00Z', title: 'Kickoff at Umbrella' },
    ];
    const timeline = [
      { channel: 'PH', at: '2026-11-28T15:00:00Z', opportunity: 'Umbrella rollout' },
      { channel: 'LI', at: '2026-11-28T16:00:00Z', opportunity: 'Umbrella rollout' },
      { channel: 'MT', at: '2026-11-28T17:00:00Z', opportunity: 'Umbrella rollout' },
    ];
    const touches = contactTouches(meetings, timeline);
    assert.deepEqual(touches, [{ at: '2026-11-26T09:00:00Z', what: 'Meeting · Kickoff at Umbrella' }]);
    assert.deepEqual(lastContacted(touches, now, day, '2026-11-29'), { value: '3 days ago', sub: 'Meeting · Kickoff at Umbrella' });
    // Planned only: nothing counts.
    assert.deepEqual(contactTouches(meetings.slice(0, 1), []), []);
    // An email entry (a logged email, minutes sent, a ticked email to-do) counts.
    assert.deepEqual(contactTouches([], [{ channel: 'EM', at: '2026-11-27T10:00:00Z', opportunity: 'Umbrella rollout' }]), [{ at: '2026-11-27T10:00:00Z', what: 'Email · Umbrella rollout' }]);
  });
});
