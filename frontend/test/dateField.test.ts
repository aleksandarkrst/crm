// Unit tests of the typed glass date field (CD-568: QA on staging found the Date of New work order could
// only be picked from the calendar). `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dmy, readTypedDay, wholeDay } from '../src/store/dateField.ts';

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
