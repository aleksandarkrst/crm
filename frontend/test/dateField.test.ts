// Unit tests of the typed glass date field (CD-568: QA on staging found the Date of New work order could
// only be picked from the calendar). `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dmy, dmyRange, firstBlocked, readTypedDay, readTypedRange, wholeDay, wholeRange } from '../src/store/dateField.ts';

const TODAY = '2026-12-06';

describe('dmy', () => {
  it('reads an ISO date as dd.mm.yyyy', () => {
    assert.equal(dmy('2027-03-05'), '05.03.2027');
  });
});

describe('readTypedDay', () => {
  it('takes a typed dd.mm.yyyy, with or without leading zeros', () => {
    assert.deepEqual(readTypedDay('15.03.2027', null, TODAY), { kind: 'day', iso: '2027-03-15' });
    assert.deepEqual(readTypedDay(' 5.3.2027 ', '2027-01-01', TODAY), { kind: 'day', iso: '2027-03-05' });
    assert.deepEqual(readTypedDay('29.02.2028', null, TODAY), { kind: 'day', iso: '2028-02-29' });
  });
  it('takes the other forms a date field knows (ISO, words, no year)', () => {
    assert.deepEqual(readTypedDay('2027-03-15', null, TODAY), { kind: 'day', iso: '2027-03-15' });
    assert.deepEqual(readTypedDay('15 Mar 2027', null, TODAY), { kind: 'day', iso: '2027-03-15' });
    assert.deepEqual(readTypedDay('15.3.', null, TODAY), { kind: 'day', iso: '2026-03-15' });
  });
  it('says an impossible or unreadable date is bad', () => {
    for (const text of ['31.02.2027', '29.02.2027', '32.01.2027', '15.13.2027', '0.1.2027', 'soon', '15/03/27/1']) assert.deepEqual(readTypedDay(text, '2027-03-15', TODAY), { kind: 'bad' }, text);
  });
  it('keeps the date when the same day is typed again', () => {
    assert.deepEqual(readTypedDay('15.03.2027', '2027-03-15', TODAY), { kind: 'same' });
    assert.deepEqual(readTypedDay('15.3.2027', '2027-03-15', TODAY), { kind: 'same' });
  });
  it('clears a date when the field is emptied; an empty field stays empty', () => {
    assert.deepEqual(readTypedDay('  ', '2027-03-15', TODAY), { kind: 'clear' });
    assert.deepEqual(readTypedDay('', null, TODAY), { kind: 'same' });
  });
});

describe('wholeDay', () => {
  it('is the day once dd.mm.yyyy is typed out in full, two-digit day and month, and real', () => {
    assert.equal(wholeDay('15.03.2027', TODAY), '2027-03-15');
    assert.equal(wholeDay('05.03.2027', TODAY), '2027-03-05');
  });
  it('waits while the year is short, and for an impossible date', () => {
    for (const text of ['15.03.', '15.03.20', '15.03.202', '31.02.2027', '2027-03-15']) assert.equal(wholeDay(text, TODAY), null, text);
  });
  // Review of #280: editing a date passes through real dates nobody chose; they wait for Enter or leaving the field.
  it('waits for a one-digit day or month (Backspace in 20.03.2027, 03 going to 12, a short 5.3.2027)', () => {
    for (const text of ['2.03.2027', '15.1.2027', '5.3.2027']) assert.equal(wholeDay(text, TODAY), null, text);
  });
});

describe('readTypedDay with spaces after the dots', () => {
  it('reads "15. 3. 2027." as 15.03.2027', () => {
    assert.deepEqual(readTypedDay('15. 3. 2027.', null, TODAY), { kind: 'day', iso: '2027-03-15' });
    assert.deepEqual(readTypedDay('15. 03. 2027', null, TODAY), { kind: 'day', iso: '2027-03-15' });
    assert.deepEqual(readTypedDay('15. 3.', null, TODAY), { kind: 'day', iso: '2026-03-15' });
  });
});

describe('typed ranges (CD-576)', () => {
  it('reads two dates in either order, with an en dash, a spaced hyphen or a hyphen after the year', () => {
    assert.deepEqual(readTypedRange('09.11.2026 – 13.11.2026', null, TODAY), { kind: 'range', from: '2026-11-09', to: '2026-11-13' });
    assert.deepEqual(readTypedRange('9.11.2026 - 13.11.2026', null, TODAY), { kind: 'range', from: '2026-11-09', to: '2026-11-13' });
    assert.deepEqual(readTypedRange('13.11.2026-09.11.2026', null, TODAY), { kind: 'range', from: '2026-11-09', to: '2026-11-13' });
    assert.deepEqual(readTypedRange('15. 3. 2027. – 16. 3. 2027.', null, TODAY), { kind: 'range', from: '2027-03-15', to: '2027-03-16' });
  });

  it('takes one date as a single day, and leaves the same range alone', () => {
    assert.deepEqual(readTypedRange('04.06.2026', null, TODAY), { kind: 'range', from: '2026-06-04', to: '2026-06-04' });
    const current = { from: '2026-11-09', to: '2026-11-13' };
    assert.deepEqual(readTypedRange(dmyRange(current), current, TODAY), { kind: 'same' });
    assert.deepEqual(readTypedRange('13.11.2026 – 09.11.2026', current, TODAY), { kind: 'same' });
  });

  it('clears on an empty field and says so for what is not a range', () => {
    assert.deepEqual(readTypedRange('  ', { from: '2026-11-09', to: '2026-11-09' }, TODAY), { kind: 'clear' });
    assert.deepEqual(readTypedRange('', null, TODAY), { kind: 'same' });
    assert.deepEqual(readTypedRange('31.02.2027 – 03.03.2027', null, TODAY), { kind: 'bad', message: "31.02.2027 isn't a date. Type dd.mm.yyyy." });
    assert.deepEqual(readTypedRange('32.13.2027', { from: '2027-01-04', to: '2027-01-05' }, TODAY), { kind: 'bad', message: "32.13.2027 isn't a date. Type dd.mm.yyyy." });
    assert.deepEqual(readTypedRange('next week', null, TODAY), { kind: 'bad', message: "next week isn't a date. Type dd.mm.yyyy." });
    assert.deepEqual(readTypedRange('09.11.2026 –', null, TODAY), { kind: 'bad', message: "09.11.2026 – isn't a range of dates. Type dd.mm.yyyy – dd.mm.yyyy." });
  });

  it('takes a range typed out in full while typing, not a half-typed one', () => {
    assert.deepEqual(wholeRange('09.11.2026 – 13.11.2026', TODAY), { from: '2026-11-09', to: '2026-11-13' });
    assert.equal(wholeRange('09.11.2026 – 13.11.202', TODAY), null);
    assert.equal(wholeRange('09.11.2026', TODAY), null);
  });

  it('reads a range as dd.mm.yyyy', () => {
    assert.equal(dmyRange({ from: '2026-11-09', to: '2026-11-13' }), '09.11.2026 – 13.11.2026');
    assert.equal(dmyRange({ from: '2026-06-04', to: '2026-06-04' }), '04.06.2026');
  });
});

describe('firstBlocked (CD-576)', () => {
  const taken = new Set(['2026-12-29', '2026-12-30']);
  const blocked = (d: string) => (taken.has(d) ? 'Already requested: Vacation, pending' : null);
  it('finds a blocked day inside a range, in either order, ends included', () => {
    assert.equal(firstBlocked('2026-12-28', '2026-12-31', blocked), '2026-12-29');
    assert.equal(firstBlocked('2026-12-31', '2026-12-30', blocked), '2026-12-30');
    assert.equal(firstBlocked('2026-12-29', '2026-12-29', blocked), '2026-12-29');
  });
  it('lets a range clear of them through, across a month and a year', () => {
    assert.equal(firstBlocked('2026-12-21', '2026-12-28', blocked), null);
    assert.equal(firstBlocked('2026-12-31', '2027-01-04', blocked), null);
  });
});
