// The Approval week (CD-573): the blue and red rings, the strip and the approval line. `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiTimesheetDay, ApiTimesheetRow, ApiWeekHistory } from '../src/lib/timesheetApi.ts';
import { approvalLine, changedCells, daysText, historyRowName, overLimitCells, resubmittedBy, statusText, stripLines } from '../src/store/approverWeek.ts';

const MON = '2026-10-05';
const dates = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11'];
const day = (date: string, over: Partial<ApiTimesheetDay> = {}): ApiTimesheetDay => ({
  date,
  status: 'submitted',
  submittedAt: null,
  expectedMinutes: 480,
  minutes: 0,
  required: true,
  editable: false,
  holiday: null,
  absence: null,
  pendingAbsence: null,
  flags: [],
  comment: null,
  returnedAt: null,
  returnedBy: null,
  approvedAt: null,
  approvedBy: null,
  approvedExpectedMinutes: null,
  approvedMinutes: null,
  resubmittedAt: null,
  reply: null,
  ...over,
});
const row = (over: Partial<ApiTimesheetRow> & Pick<ApiTimesheetRow, 'key' | 'id'>): ApiTimesheetRow => ({
  kind: 'task',
  code: 'T-4',
  name: 'Inspect engine',
  path: 'Agrokop › Engine overhaul',
  lockedReason: null,
  edit: 'none',
  limit: null,
  cells: {},
  minutes: 0,
  ...over,
});
const label = (d: string) => ({ '2026-10-05': 'Mon 5 Oct', '2026-10-06': 'Tue 6 Oct', '2026-10-07': 'Wed 7 Oct', '2026-10-08': 'Thu 8 Oct', '2026-10-09': 'Fri 9 Oct' })[d] ?? d;
const long = (d: string) => ({ '2026-10-07': 'Wednesday 7 Oct', '2026-10-09': 'Friday 9 Oct' })[d] ?? d;
const when = (iso: string) => (iso.includes('T09') ? 'Mon 12 Oct, 09:10' : 'Mon 12 Oct, 10:05');
const fmt = { label, long, when };
const change = (over: Partial<ApiWeekHistory['changes'][number]>): ApiWeekHistory['changes'][number] => ({
  at: '2026-10-12T09:30:00Z',
  actorName: 'Luka Đurić',
  onBehalf: false,
  date: MON,
  action: 'updated',
  field: 'minutes',
  from: null,
  to: null,
  row: 'T-4 Inspect engine',
  minutes: 0,
  note: null,
  ...over,
});
const returned = (date: string, at = '2026-10-12T09:10:00Z') => ({ date, kind: 'returned', actorName: 'Dragan Popović', onBehalf: false, comment: 'Fix it', approvalMode: 'week' as const, at });

describe('the Approval week', () => {
  it('names a row as the history does', () => {
    assert.equal(historyRowName(row({ key: 'a', id: 'a' })), 'T-4 Inspect engine');
    assert.equal(historyRowName(row({ key: 'p', id: 'p', kind: 'project', code: '', name: 'Engine overhaul', path: 'Agrokop › Engine overhaul' })), 'Engine overhaul (no task)');
  });

  it('rings only the cells of a resubmitted day whose hours changed since the return, with the old hours', () => {
    const a = row({ key: 'a', id: 'task-a', cells: { [MON]: { minutes: 240, note: null, entries: 1 }, '2026-10-06': { minutes: 480, note: null, entries: 1 } } });
    const b = row({ key: 'b', id: 'task-b', code: 'T-5', name: 'Report', cells: { [MON]: { minutes: 240, note: null, entries: 1 } } });
    const week = { days: [day(MON, { resubmittedAt: '2026-10-12T10:05:00Z' }), day('2026-10-06', { resubmittedAt: '2026-10-12T10:05:00Z' })], rows: [a, b] };
    const history: ApiWeekHistory = {
      events: [returned(MON), returned('2026-10-06')],
      changes: [
        // Before the return: doesn't count.
        change({ at: '2026-10-11T08:00:00Z', from: 0, to: 60 }),
        // Monday: T-4 from 6 h to 4 h, T-5 added with 4 h.
        change({ from: 360, to: 240 }),
        change({ action: 'created', field: null, row: 'T-5 Report', minutes: 240 }),
        // Tuesday: changed and changed back.
        change({ date: '2026-10-06', from: 480, to: 420 }),
        change({ date: '2026-10-06', from: 420, to: 480 }),
      ],
    };
    const marks = changedCells(week, history);
    assert.deepEqual(marks.get(`a:${MON}`), { was: 360, now: 240 });
    assert.deepEqual(marks.get(`b:${MON}`), { was: 0, now: 240 });
    assert.equal(marks.has('a:2026-10-06'), false);
    assert.equal(marks.size, 2);
  });

  it('follows hours moved to another day or another task, and ignores days not resubmitted', () => {
    const a = row({ key: 'a', id: 'task-a', cells: { '2026-10-07': { minutes: 480, note: null, entries: 1 } } });
    const b = row({ key: 'b', id: 'task-b', code: 'T-5', name: 'Report', cells: { [MON]: { minutes: 120, note: null, entries: 1 } } });
    const week = {
      days: [day(MON, { resubmittedAt: '2026-10-12T10:05:00Z' }), day('2026-10-07', { resubmittedAt: '2026-10-12T10:05:00Z' }), day('2026-10-08', { status: 'submitted' })],
      rows: [a, b],
    };
    const history: ApiWeekHistory = {
      events: [returned(MON), returned('2026-10-07')],
      changes: [
        // 8 h of T-4 moved from Monday to Wednesday.
        change({ field: 'date', from: MON, to: '2026-10-07', date: '2026-10-07', minutes: 480 }),
        // Monday's 2 h moved from T-4 to T-5.
        change({ field: 'taskId', from: 'task-a', to: 'task-b', row: 'T-5 Report', minutes: 120 }),
        // Thursday was never returned and resubmitted.
        change({ date: '2026-10-08', from: 60, to: 120 }),
      ],
    };
    const marks = changedCells(week, history);
    assert.deepEqual(marks.get('a:2026-10-07'), { was: 0, now: 480 });
    assert.deepEqual(marks.get(`a:${MON}`), { was: 600, now: 0 });
    assert.deepEqual(marks.get(`b:${MON}`), { was: 0, now: 120 });
    assert.equal(marks.has('a:2026-10-08'), false);
    assert.equal(changedCells(week, undefined).size, 0);
  });

  it('marks the cells where the running total passes the limit', () => {
    const a = row({ key: 'a', id: 'a', minutes: 360, limit: { limitMinutes: 180, loggedMinutes: 360, beforeMinutes: 60 }, cells: { [MON]: { minutes: 120, note: null, entries: 1 }, '2026-10-06': { minutes: 120, note: null, entries: 1 }, '2026-10-07': { minutes: 120, note: null, entries: 1 } } });
    const over = overLimitCells({ days: dates.map((d) => day(d)), rows: [a] });
    assert.deepEqual([...over], ['a:2026-10-06', 'a:2026-10-07']);
  });

  it('says each status on hover', () => {
    assert.equal(statusText('submitted', 'Luka'), 'Submitted: waiting for approval');
    assert.equal(statusText('approved', 'Luka'), 'Approved: locked');
    assert.equal(statusText('rejected', 'Luka'), 'Rejected: with Luka');
    assert.equal(statusText('draft', 'Luka'), 'Draft: not submitted');
  });

  it('names days as a range, a list or one day', () => {
    assert.equal(daysText(['2026-10-07', '2026-10-05', '2026-10-06'], label), 'Mon 5 Oct to Wed 7 Oct');
    assert.equal(daysText(['2026-10-05', '2026-10-06'], label), 'Mon 5 Oct and Tue 6 Oct');
    assert.equal(daysText(['2026-10-05', '2026-10-07', '2026-10-09'], label), 'Mon 5 Oct, Wed 7 Oct and Fri 9 Oct');
    assert.equal(daysText(['2026-10-09'], label), 'Fri 9 Oct');
  });

  it('writes the strip once per decision, without quotes, and short on a phone', () => {
    const rejected = { status: 'rejected' as const, comment: 'Missing the inspection.', returnedBy: 'Dragan Popović', returnedAt: '2026-10-12T09:10:00Z' };
    const days = [
      day('2026-10-07', rejected),
      day('2026-10-09', { ...rejected, comment: 'Wrong task.', status: 'submitted', resubmittedAt: '2026-10-12T10:05:00Z', reply: 'Moved to T-5.' }),
      day('2026-10-08', { status: 'submitted' }),
    ];
    assert.deepEqual(
      stripLines(days, 'Luka', fmt).map((l) => l.text),
      ['Wednesday 7 Oct was rejected by Dragan Popović, Mon 12 Oct, 09:10: Missing the inspection.', 'Friday 9 Oct was rejected by Dragan Popović, Mon 12 Oct, 09:10: Wrong task. Luka resubmitted it on Mon 12 Oct, 10:05: Moved to T-5.'],
    );
    assert.deepEqual(stripLines([days[1]!], 'Luka', fmt, true).map((l) => l.text), ['Rejected by Dragan Popović, Mon 12 Oct, 09:10: Wrong task. Resubmitted Mon 12 Oct, 10:05: Moved to T-5.']);
    // A week returned whole: one line for the five days.
    const week = dates.slice(0, 5).map((d) => day(d, rejected));
    assert.deepEqual(stripLines(week, 'Luka', fmt), [{ dates: dates.slice(0, 5), head: 'Mon 5 Oct to Fri 9 Oct were rejected by Dragan Popović, Mon 12 Oct, 09:10', comment: 'Missing the inspection.', after: '', text: 'Mon 5 Oct to Fri 9 Oct were rejected by Dragan Popović, Mon 12 Oct, 09:10: Missing the inspection.' }]);
    // Resubmitted without a reply ends with a period; no comment, no line.
    assert.match(stripLines([day(MON, { ...rejected, status: 'submitted', resubmittedAt: '2026-10-12T10:05:00Z' })], 'Luka', fmt)[0]!.text, /Luka resubmitted it on Mon 12 Oct, 10:05\.$/);
    assert.deepEqual(stripLines([day(MON, { status: 'rejected' })], 'Luka', fmt), []);
  });

  it('says who approved, once or per group of days', () => {
    const a = { status: 'approved' as const, approvedBy: 'Dragan Popović', approvedAt: '2026-10-12T09:30:00Z' };
    assert.equal(approvalLine([day(MON, a), day('2026-10-06', a)], { label, when: () => 'Mon 12 Oct, 09:30' }), 'Approved by Dragan Popović on Mon 12 Oct, 09:30. Approved days are locked.');
    const line = approvalLine([day(MON, a), day('2026-10-06', a), day('2026-10-07', { ...a, approvedAt: '2026-10-13T08:00:00Z' })], { label, when: (iso) => (iso.startsWith('2026-10-12') ? 'Mon 12 Oct, 09:30' : 'Tue 13 Oct, 08:00') });
    assert.equal(line, 'Mon 5 Oct and Tue 6 Oct approved by Dragan Popović on Mon 12 Oct, 09:30. Wed 7 Oct approved by Dragan Popović on Tue 13 Oct, 08:00. Approved days are locked.');
    assert.equal(approvalLine([day(MON)], { label, when }), null);
  });

  it("names who resubmitted when an Admin did it on the employee's behalf", () => {
    const ev = (kind: string, onBehalf: boolean, actorName: string, at: string) => ({ date: MON, kind, actorName, onBehalf, comment: null, approvalMode: 'week' as const, at });
    const history: ApiWeekHistory = { events: [ev('resubmitted', false, 'Luka Đurić', '2026-10-10T08:00:00Z'), ev('returned', false, 'Dragan Popović', '2026-10-11T08:00:00Z'), ev('resubmitted', true, 'Marko Ilić', '2026-10-12T10:05:00Z')], changes: [] };
    assert.equal(resubmittedBy(history, MON), 'Marko Ilić');
    assert.equal(resubmittedBy(history, '2026-10-06'), null);
    assert.equal(resubmittedBy({ events: [ev('resubmitted', false, 'Luka Đurić', '2026-10-12T10:05:00Z')], changes: [] }, MON), null);
    const d = day(MON, { comment: 'Fix it', returnedBy: 'Dragan Popović', returnedAt: '2026-10-12T09:10:00Z', resubmittedAt: '2026-10-12T10:05:00Z', reply: 'Corrected by the office.' });
    const by = (date: string) => resubmittedBy(history, date);
    assert.equal(stripLines([d], 'Luka', fmt, false, by)[0]!.after, 'Marko Ilić resubmitted it on behalf of Luka on Mon 12 Oct, 10:05: Corrected by the office.');
    assert.equal(stripLines([d], 'Luka', fmt, true, by)[0]!.after, 'Resubmitted by Marko Ilić on behalf of Luka, Mon 12 Oct, 10:05: Corrected by the office.');
    assert.equal(stripLines([d], 'Luka', fmt)[0]!.after, 'Luka resubmitted it on Mon 12 Oct, 10:05: Corrected by the office.');
  });
});
