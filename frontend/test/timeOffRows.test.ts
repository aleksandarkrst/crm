// Unit tests of Time off's rows and date labels (CD-576). `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { datePieces, dayLabel, days, newestFirst, rangeLabel, readableDates, requestedLabel, sickDatesLabel, takenReason, takenSpan, workingDays } from '../src/store/timeOffRows.ts';

describe('Time off date labels', () => {
  it('writes a day and a span, the month and year once where they are the same', () => {
    assert.equal(dayLabel('2026-06-04'), '4 Jun 2026');
    assert.equal(rangeLabel('2026-06-04', '2026-06-04'), '4 Jun 2026');
    assert.equal(rangeLabel('2026-12-23', '2026-12-25'), '23 to 25 Dec 2026');
    assert.equal(rangeLabel('2026-11-28', '2026-12-02'), '28 Nov to 2 Dec 2026');
    assert.equal(rangeLabel('2026-12-29', '2027-01-02'), '29 Dec 2026 to 2 Jan 2027');
  });

  it('writes an open sick leave as still open', () => {
    assert.equal(sickDatesLabel('2026-10-12', null), 'From 12 Oct 2026, still open');
    assert.equal(sickDatesLabel('2026-02-02', '2026-02-04'), '2 to 4 Feb 2026');
  });

  it('writes when it was requested on the workspace clock', () => {
    assert.equal(requestedLabel('2026-10-12T07:40:00Z', 'Europe/Belgrade'), 'Mon 12 Oct 2026, 09:40');
    assert.equal(requestedLabel('2026-10-11T23:15:00Z', 'Europe/Belgrade'), 'Mon 12 Oct 2026, 01:15');
    assert.equal(requestedLabel('nonsense', 'Europe/Belgrade'), '');
  });

  it('writes the ISO dates of an API message as the pages do', () => {
    assert.equal(readableDates('Overlaps your vacation 2027-01-11 to 2027-01-12.'), 'Overlaps your vacation 11 to 12 Jan 2027.');
    assert.equal(readableDates('Since 2026-06-04, and 2026-12-29 to 2027-01-02'), 'Since 4 Jun 2026, and 29 Dec 2026 to 2 Jan 2027');
    assert.equal(readableDates('No dates here'), 'No dates here');
  });

  it('counts days', () => {
    assert.equal(workingDays(1), '1 working day');
    assert.equal(workingDays(4), '4 working days');
    assert.equal(days(1), '1 day');
    assert.equal(days(0), '0 days');
  });
});

describe('Time off rows', () => {
  it('puts requests and sick leave in one list, the newest start first', () => {
    const rows = [
      { id: 'r1', start: '2026-08-10' },
      { id: 's1', start: '2026-02-02' },
      { id: 'r2', start: '2026-12-23' },
      { id: 's2', start: '2026-12-01' },
      { id: 'r0', start: '2026-12-01' },
    ];
    assert.deepEqual(
      newestFirst(rows).map((r) => r.id),
      ['r2', 'r0', 's2', 'r1', 's1'],
    );
    assert.equal(rows[0]!.id, 'r1', 'the input is left alone');
  });
});

describe('days already taken (CD-576, 8 Dec)', () => {
  const spans = [
    takenSpan({ name: 'Vacation', sick: false }, 'pending', '2026-12-29', '2026-12-30'),
    takenSpan({ name: 'Vacation', sick: false }, 'approved', '2026-12-21', '2026-12-23'),
    takenSpan({ name: 'Vacation', sick: false }, 'withdrawn', '2026-12-17', '2026-12-18'),
    takenSpan({ name: 'Sick leave', sick: true }, 'pending', '2027-01-04', null),
  ].filter((s): s is NonNullable<typeof s> => s !== null);
  it('blocks pending and approved spans with their reason, not withdrawn ones', () => {
    assert.equal(takenReason(spans, '2026-12-29'), 'Already requested: Vacation, pending');
    assert.equal(takenReason(spans, '2026-12-22'), 'Already approved: Vacation');
    assert.equal(takenReason(spans, '2026-12-17'), null);
    assert.equal(takenReason(spans, '2026-12-24'), null);
  });
  it('blocks an open sick leave from its first day on', () => {
    assert.equal(takenReason(spans, '2027-01-03'), null);
    assert.equal(takenReason(spans, '2027-03-01'), 'Already requested: Sick leave, pending');
  });
  it('lets sick leave go over time off: only sick leave blocks it', () => {
    assert.equal(takenReason(spans, '2026-12-22', true), null);
    assert.equal(takenReason(spans, '2027-01-05', true), 'Already requested: Sick leave, pending');
  });
});

describe('datePieces (CD-587)', () => {
  it('breaks a dates label only after its comma or before "to", never inside a day', () => {
    assert.deepEqual(datePieces('From 4 May 2027, still open'), ['From 4 May 2027,', 'still open']);
    assert.deepEqual(datePieces('29 Dec 2026 to 2 Jan 2027'), ['29 Dec 2026', 'to 2 Jan 2027']);
    assert.deepEqual(datePieces('28 Nov to 2 Dec 2026'), ['28 Nov', 'to 2 Dec 2026']);
    assert.deepEqual(datePieces('4 Jun 2026'), ['4 Jun 2026']);
  });
});
