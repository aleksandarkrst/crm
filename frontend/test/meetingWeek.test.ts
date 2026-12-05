// Unit tests of the Meetings week (CD-540, board C-Meetings): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hourSpan, meetingKind, whereWho, workDays } from '../src/store/meetingWeek.ts';

const TZ = 'Europe/Belgrade';
const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`).toISOString();
const person = (name: string, kind: 'internal' | 'external' = 'internal') => ({ id: name, kind, userId: null, contactId: null, name, email: null, deleted: false });

describe('hourSpan', () => {
  it('is 8:00 to 18:00 by default', () => {
    assert.deepEqual(hourSpan([]), { first: 8, last: 18 });
    assert.deepEqual(hourSpan([[{ top: 9 * 60, bottom: 10 * 60 }], []]), { first: 8, last: 18 });
  });
  it('grows to the whole hours of a meeting before or after them', () => {
    assert.deepEqual(hourSpan([[{ top: 7 * 60 + 30, bottom: 8 * 60 + 30 }], [{ top: 18 * 60, bottom: 19 * 60 + 15 }]]), { first: 7, last: 20 });
    // A short meeting is drawn at least 30 minutes long.
    assert.deepEqual(hourSpan([[{ top: 18 * 60 + 50, bottom: 18 * 60 + 55 }]]), { first: 8, last: 20 });
    assert.deepEqual(hourSpan([[{ top: 0, bottom: 1440 }]]), { first: 0, last: 24 });
  });
});

describe('workDays', () => {
  it('is Monday to Friday', () => {
    assert.deepEqual(workDays(WEEK, [], TZ), WEEK.slice(0, 5));
    assert.deepEqual(workDays(WEEK, [{ startsAt: at('2026-12-08', '10:00'), endsAt: at('2026-12-08', '11:00') }], TZ), WEEK.slice(0, 5));
  });
  it('shows Saturday or Sunday when a meeting falls on it', () => {
    assert.deepEqual(workDays(WEEK, [{ startsAt: at('2026-12-13', '10:00'), endsAt: at('2026-12-13', '11:00') }], TZ), [...WEEK.slice(0, 5), '2026-12-13']);
    // Friday night into Saturday morning.
    assert.deepEqual(workDays(WEEK, [{ startsAt: at('2026-12-11', '23:00'), endsAt: at('2026-12-12', '01:00') }], TZ), WEEK.slice(0, 6));
    // Ending at midnight isn't on the next day.
    assert.deepEqual(workDays(WEEK, [{ startsAt: at('2026-12-11', '22:00'), endsAt: at('2026-12-12', '00:00') }], TZ), WEEK.slice(0, 5));
  });
});

describe('a meeting on the calendar', () => {
  it('is with a client when it has a company, else internal', () => {
    assert.equal(meetingKind({ companyId: 'c1' }), 'client');
    assert.equal(meetingKind({ companyId: null }), 'internal');
  });
  it('says where and who from the team: two names, then +N', () => {
    assert.equal(whereWho({ location: 'Room 2', type: 'office', participants: [person('Ana Petrović'), person('Mila Client', 'external')] }), 'Room 2, Ana');
    assert.equal(whereWho({ location: '  ', type: 'online', participants: [person('Ana Petrović'), person('Miloš Kržić')] }), 'Online, Ana, Miloš');
    assert.equal(whereWho({ location: null, type: 'phone', participants: [person('Ana P'), person('Bo K'), person('Cy L'), person('Di M')] }), 'Call, Ana, Bo +2');
    assert.equal(whereWho({ location: 'Teams', type: 'online', participants: [] }), 'Teams');
  });
});
