// Unit tests of the Timeline's month, kinds and phone lines (CD-578). `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { absenceLines, cellTitle, isWeekend, kindName, kindOf, monthDates, monthTitle, personLine, shiftMonth, weekdayShort } from '../src/store/timeOffTimeline.ts';

const names = { vacation: 'Vacation', sickLeave: 'Sick leave' };
const renamed = { vacation: 'Godišnji odmor', sickLeave: 'Bolovanje' };

describe('Timeline month', () => {
  it('names the month and moves across years', () => {
    assert.equal(monthTitle('2026-10'), 'October 2026');
    assert.equal(shiftMonth('2026-01', -1), '2025-12');
    assert.equal(shiftMonth('2026-12', 1), '2027-01');
    assert.equal(shiftMonth('2026-10', 0), '2026-10');
  });

  it('lists every day of the month with its weekday', () => {
    assert.equal(monthDates('2026-10').length, 31);
    assert.equal(monthDates('2026-02').length, 28);
    assert.equal(monthDates('2028-02').length, 29);
    assert.equal(monthDates('2026-10')[0], '2026-10-01');
    assert.equal(weekdayShort('2026-10-01'), 'Th');
    assert.equal(isWeekend('2026-10-03'), true);
    assert.equal(isWeekend('2026-10-05'), false);
  });
});

describe('Timeline kinds', () => {
  it('maps the API types onto four kinds, Other absence as Unpaid time off', () => {
    assert.equal(kindOf('vacation'), 'vacation');
    assert.equal(kindOf('paid_leave'), 'paid');
    assert.equal(kindOf('unpaid_leave'), 'unpaid');
    assert.equal(kindOf('other_absence'), 'unpaid');
    assert.equal(kindOf('sick_leave'), 'sick');
  });

  it('names Vacation and Sick leave as the workspace does, the other two by kind', () => {
    assert.equal(kindName('vacation', renamed), 'Godišnji odmor');
    assert.equal(kindName('sick', renamed), 'Bolovanje');
    assert.equal(kindName('paid', renamed), 'Paid time off');
    assert.equal(kindName('unpaid', renamed), 'Unpaid time off');
    assert.equal(cellTitle('sick', true, names), 'Sick leave (pending)');
    assert.equal(cellTitle('vacation', false, names), 'Vacation');
  });
});

describe('Timeline phone lines', () => {
  const c = (date: string, type: 'vacation' | 'paid_leave' | 'unpaid_leave' | 'other_absence' | 'sick_leave', status: 'approved' | 'pending', requestId: string) => ({ date, type, status, requestId });

  it('writes each request once, by its first day, pending ones marked', () => {
    const cells = [c('2026-10-30', 'vacation', 'pending', 'b'), c('2026-10-26', 'vacation', 'approved', 'a'), c('2026-10-28', 'vacation', 'approved', 'a'), c('2026-10-27', 'vacation', 'approved', 'a'), c('2026-10-29', 'vacation', 'pending', 'b')];
    assert.deepEqual(absenceLines(cells, '2026-10', new Set(), names), ['Vacation 26 to 28 Oct', 'Vacation 29 to 30 Oct (pending)']);
  });

  it('writes a single day, and a sick leave by the workspace name', () => {
    assert.deepEqual(absenceLines([c('2026-10-12', 'sick_leave', 'pending', 's')], '2026-10', new Set(), renamed), ['Bolovanje 12 Oct (pending)']);
  });

  it('says all month when every working day is covered, holidays aside', () => {
    const working = monthDates('2026-11').filter((d) => !isWeekend(d) && d !== '2026-11-11');
    const cells = working.map((d) => c(d, 'other_absence', 'approved', 'u'));
    assert.deepEqual(absenceLines(cells, '2026-11', new Set(['2026-11-11']), names), ['Unpaid time off all month']);
    assert.deepEqual(absenceLines(cells.slice(1), '2026-11', new Set(['2026-11-11']), names), ['Unpaid time off 3 to 30 Nov']);
  });

  it('keeps a sick leave and a request with the same id apart', () => {
    const cells = [c('2026-10-05', 'sick_leave', 'approved', 'x'), c('2026-10-07', 'paid_leave', 'approved', 'x')];
    assert.deepEqual(absenceLines(cells, '2026-10', new Set(), names), ['Sick leave 5 Oct', 'Paid time off 7 Oct']);
  });

  it('puts the unit first, then the absences', () => {
    assert.equal(personLine('Data team', ['Vacation 26 to 28 Oct']), 'Data team, Vacation 26 to 28 Oct');
    assert.equal(personLine('Data team', []), 'Data team');
    assert.equal(personLine(null, ['Vacation 26 Oct']), 'Vacation 26 Oct');
    assert.equal(personLine(null, []), '');
  });
});
