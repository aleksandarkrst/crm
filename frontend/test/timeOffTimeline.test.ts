// Unit tests of the Timeline's month, kinds and phone lines (CD-578). `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { absenceBars, absenceLines, cellTitle, spanLabel, isWeekend, kindName, kindOf, monthDates, monthTitle, personLine, shiftMonth, weekdayShort } from '../src/store/timeOffTimeline.ts';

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

describe('Timeline bars', () => {
  const c = (date: string, type: 'vacation' | 'paid_leave' | 'unpaid_leave' | 'other_absence' | 'sick_leave', status: 'approved' | 'pending', requestId: string) => ({ date, type, status, requestId });
  const strip = (bars: ReturnType<typeof absenceBars>) => bars.map((b) => [b.kind, b.start + 1, b.span, b.openStart, b.openEnd, b.label]);

  it('writes a span once: one day, one month, two months', () => {
    assert.equal(spanLabel('2026-12-14', '2026-12-14'), '14 Dec');
    assert.equal(spanLabel('2026-12-14', '2026-12-16'), '14 to 16 Dec');
    assert.equal(spanLabel('2026-12-29', '2027-01-04'), '29 Dec to 4 Jan');
    assert.equal(spanLabel('2026-10-12', null), 'from 12 Oct');
  });

  it('labels a long absence by its real first and last day, beyond the months either side', () => {
    // Unpaid leave from 1 Oct 2026 to 29 Jan 2027, seen in November: October and December alone would say "1 Oct to 31 Dec".
    const nov = monthDates('2026-11').filter((d) => !isWeekend(d)).map((d) => c(d, 'unpaid_leave', 'approved', 'u'));
    const around = [...monthDates('2026-10'), ...monthDates('2026-12')].filter((d) => !isWeekend(d)).map((d) => c(d, 'unpaid_leave', 'approved', 'u'));
    assert.deepEqual(strip(absenceBars(nov, '2026-11', around, names)), [['unpaid', 1, 30, true, true, 'Unpaid time off, 1 Oct to 31 Dec']]);
    const spans = new Map([['request:u', { first: '2026-10-01', last: '2027-01-29' }]]);
    assert.deepEqual(strip(absenceBars(nov, '2026-11', around, names, spans)), [['unpaid', 1, 30, true, true, 'Unpaid time off, 1 Oct to 29 Jan']]);
    // A sick leave of a few months, seen in its first month: the next month alone doesn't hold its end.
    const sick = [c('2026-10-26', 'sick_leave', 'approved', 's'), c('2026-10-30', 'sick_leave', 'approved', 's')];
    const sickSpans = new Map([['sick:s', { first: '2026-10-26', last: '2027-02-12' }]]);
    assert.deepEqual(strip(absenceBars(sick, '2026-10', [], names, sickSpans)), [['sick', 26, 6, false, true, 'Sick leave, 26 Oct to 12 Feb']]);
    // An open sick leave is drawn up to its last day so far (today), not to the month's edge.
    const open = new Map([['sick:s', { first: '2026-10-26', last: null }]]);
    assert.deepEqual(strip(absenceBars(sick, '2026-10', [], names, open)), [['sick', 26, 5, false, false, 'Sick leave, from 26 Oct']]);
  });

  it('draws one bar per absence, straight through the weekend and a holiday inside it', () => {
    // Wed 23 Dec to Tue 29 Dec 2026: 24 is a holiday, 26 and 27 the weekend; the counted days are 23, 25, 28 and 29.
    const cells = ['2026-12-23', '2026-12-25', '2026-12-28', '2026-12-29'].map((d) => c(d, 'vacation', 'approved', 'v'));
    assert.deepEqual(strip(absenceBars(cells, '2026-12', [], names)), [['vacation', 23, 7, false, false, 'Vacation, 23 to 29 Dec']]);
  });

  it('keeps two absences on adjacent days apart, pending ones marked, in order', () => {
    const cells = [c('2026-12-22', 'vacation', 'pending', 'b'), c('2026-12-21', 'paid_leave', 'approved', 'a')];
    assert.deepEqual(strip(absenceBars(cells, '2026-12', [], names)), [
      ['paid', 21, 1, false, false, 'Paid time off, 21 Dec'],
      ['vacation', 22, 1, false, false, 'Vacation, 22 Dec (pending)'],
    ]);
  });

  it("runs to the month's edge, square there, when the absence goes on before or after it", () => {
    const cells = [c('2026-12-30', 'vacation', 'approved', 'v'), c('2026-12-31', 'vacation', 'approved', 'v'), c('2026-12-01', 'sick_leave', 'pending', 's')];
    const around = [c('2027-01-04', 'vacation', 'approved', 'v'), c('2026-11-30', 'sick_leave', 'pending', 's'), c('2027-01-05', 'paid_leave', 'approved', 'other')];
    assert.deepEqual(strip(absenceBars(cells, '2026-12', around, renamed)), [
      ['sick', 1, 1, true, false, 'Bolovanje, 30 Nov to 1 Dec (pending)'],
      ['vacation', 30, 2, false, true, 'Godišnji odmor, 30 Dec to 4 Jan'],
    ]);
    // A Friday last working day: the bar still runs over the weekend to the 31st.
    const may = [c('2026-05-29', 'vacation', 'approved', 'm')];
    assert.deepEqual(strip(absenceBars(may, '2026-05', [c('2026-06-01', 'vacation', 'approved', 'm')], names)), [['vacation', 29, 3, false, true, 'Vacation, 29 May to 1 Jun']]);
  });

  it('breaks a bar around another absence inside it', () => {
    // A vacation Mon 7 to Fri 11 Dec, interrupted by a sick leave on Wed 9.
    const cells = [c('2026-12-07', 'vacation', 'approved', 'v'), c('2026-12-08', 'vacation', 'approved', 'v'), c('2026-12-09', 'sick_leave', 'approved', 's'), c('2026-12-10', 'vacation', 'approved', 'v'), c('2026-12-11', 'vacation', 'approved', 'v')];
    assert.deepEqual(
      absenceBars(cells, '2026-12', [], names).map((b) => [b.kind, b.start + 1, b.span]),
      [
        ['vacation', 7, 2],
        ['sick', 9, 1],
        ['vacation', 10, 2],
      ],
    );
  });
});
