import { describe, expect, it } from 'vitest';
import { dayStatus, nextWorkingDayAfter, rangeText, shortDate, type StatusAbsence, type StatusInput } from '../src/modules/timesheet/team-status';

const WEEKDAYS = [1, 2, 3, 4, 5];
// 2026-10-12 is a Monday; 17 and 18 Oct are the weekend.
const base = (over: Partial<StatusInput> = {}): StatusInput => ({
  date: '2026-10-14',
  employment: { start: '2024-01-01', end: null },
  holiday: undefined,
  dayMinutes: 480,
  workingDays: WEEKDAYS,
  absences: [],
  enteredMinutes: 0,
  nextWorkingDay: (d) => nextWorkingDayAfter(d, WEEKDAYS, () => false),
  ...over,
});
const vacation: StatusAbsence = { kind: 'time_off', label: 'Vacation', from: '2026-10-12', to: '2026-10-16' };
const sick: StatusAbsence = { kind: 'sick_leave', label: 'Sick leave', from: '2026-10-13', to: '2026-10-14' };
const trip: StatusAbsence = { kind: 'business_trip', label: 'Vienna, AT', from: '2026-10-16', to: '2026-10-19' };

describe("Today's status rule (CD-162, spec 12.2)", () => {
  it('formats dates as "14 Oct", with the year when asked (CD-591)', () => {
    expect(shortDate('2026-10-14')).toBe('14 Oct');
    expect(shortDate('2026-10-14', true)).toBe('14 Oct 2026');
  });

  it('writes ranges in one month, across months and across years (CD-591)', () => {
    expect(rangeText('2026-12-08', '2026-12-14', '2026-12-10')).toBe('8 to 14 Dec');
    expect(rangeText('2026-11-28', '2026-12-03', '2026-12-01')).toBe('28 Nov to 3 Dec');
    expect(rangeText('2026-12-28', '2027-01-04', '2026-12-30')).toBe('28 Dec 2026 to 4 Jan 2027');
    expect(rangeText('2026-12-28', '2027-01-04', '2027-01-02')).toBe('28 Dec 2026 to 4 Jan 2027');
    expect(rangeText('2026-12-10', '2026-12-10', '2026-12-10')).toBe('10 Dec');
  });

  it('is Working on a working day with nothing else', () => {
    expect(dayStatus(base())).toEqual({ status: 'working', label: 'Working', detail: null });
  });

  it('is Not employed before the start date (with the start) and after the end date', () => {
    expect(dayStatus(base({ employment: { start: '2026-11-02', end: null } }))).toEqual({ status: 'not_employed', label: 'Not employed', detail: 'Starts 2 Nov' });
    expect(dayStatus(base({ employment: { start: '2024-01-01', end: '2026-10-13' }, absences: [vacation] })).status).toBe('not_employed');
    expect(dayStatus(base({ employment: { start: '2024-01-01', end: '2026-10-14' } })).status).toBe('working');
  });

  it('puts a public holiday before a vacation covering it', () => {
    expect(dayStatus(base({ holiday: { date: '2026-10-14', name: 'Armistice Day', minutes: null }, absences: [vacation] }))).toEqual({ status: 'public_holiday', label: 'Public holiday', detail: 'Armistice Day' });
  });

  it('treats a part-day holiday as a working day with the holiday named', () => {
    expect(dayStatus(base({ holiday: { date: '2026-10-14', name: 'Christmas Eve', minutes: 240 } }))).toEqual({ status: 'working', label: 'Working', detail: 'Christmas Eve (part day)' });
    expect(dayStatus(base({ holiday: { date: '2026-10-14', name: 'Long holiday', minutes: 480 } })).status).toBe('public_holiday');
  });

  it('puts sick leave before time off and trips, with its dates and the day back (CD-591)', () => {
    expect(dayStatus(base({ absences: [vacation, trip, sick] }))).toEqual({ status: 'sick_leave', label: 'Sick leave', detail: 'Sick leave, 13 to 14 Oct, back on 15 Oct' });
    expect(dayStatus(base({ absences: [{ ...sick, to: null }] })).detail).toBe('Sick leave since 13 Oct');
    expect(dayStatus(base({ absences: [{ ...sick, from: '2026-10-14' }] })).detail).toBe('Sick leave, 14 Oct');
  });

  it("names sick leave with the workspace's name, never its type (CD-584, CD-591)", () => {
    expect(dayStatus(base({ absences: [{ ...sick, label: 'Bolovanje', to: null }] }))).toEqual({ status: 'sick_leave', label: 'Bolovanje', detail: 'Bolovanje since 13 Oct' });
  });

  it('shows the time off type, its dates and the day back, skipping the weekend and holidays (CD-591)', () => {
    expect(dayStatus(base({ absences: [trip, vacation] }))).toEqual({ status: 'time_off', label: 'Vacation', detail: 'Vacation, 12 to 16 Oct, back on 19 Oct' });
    const holidayMonday = (d: string) => nextWorkingDayAfter(d, WEEKDAYS, (x) => x === '2026-10-19');
    expect(dayStatus(base({ absences: [vacation], nextWorkingDay: holidayMonday })).detail).toBe('Vacation, 12 to 16 Oct, back on 20 Oct');
    expect(dayStatus(base({ absences: [{ ...vacation, label: 'Paid leave: Marriage' }] })).label).toBe('Paid leave: Marriage');
  });

  it('writes one day of time off as its date alone (CD-591)', () => {
    expect(dayStatus(base({ absences: [{ kind: 'time_off', label: 'Unpaid leave', from: '2026-10-14', to: '2026-10-14' }] })).detail).toBe('Unpaid leave, 14 Oct');
  });

  it('adds the year to dates in another year than the day shown (CD-591)', () => {
    const winter: StatusAbsence = { kind: 'time_off', label: 'Vacation', from: '2026-12-28', to: '2027-01-04' };
    const at = (date: string) => dayStatus(base({ date, absences: [winter], employment: { start: '2024-01-01', end: null } })).detail;
    expect(at('2026-12-30')).toBe('Vacation, 28 Dec 2026 to 4 Jan 2027, back on 5 Jan 2027');
    expect(at('2027-01-04')).toBe('Vacation, 28 Dec 2026 to 4 Jan 2027, back on 5 Jan');
    expect(dayStatus(base({ date: '2026-12-30', employment: { start: '2027-01-11', end: null } })).detail).toBe('Starts 11 Jan 2027');
  });

  it('keeps a trip over the weekend a business trip, not a non-working day, with no middle dot', () => {
    expect(dayStatus(base({ date: '2026-10-17', absences: [trip] }))).toEqual({ status: 'business_trip', label: 'Business trip', detail: 'Vienna, AT, 16 to 19 Oct, back on 20 Oct' });
  });

  it('keeps a vacation over the weekend time off', () => {
    const twoWeeks = { ...vacation, to: '2026-10-23' };
    expect(dayStatus(base({ date: '2026-10-18', absences: [twoWeeks] })).status).toBe('time_off');
  });

  it('is Not a working day on a weekend without hours, Working with "Weekend work" with hours', () => {
    expect(dayStatus(base({ date: '2026-10-17' }))).toEqual({ status: 'non_working', label: 'Not a working day', detail: null });
    expect(dayStatus(base({ date: '2026-10-17', enteredMinutes: 120 }))).toEqual({ status: 'working', label: 'Working', detail: 'Weekend work' });
  });

  it('follows the workspace working days', () => {
    expect(dayStatus(base({ date: '2026-10-17', workingDays: [1, 2, 3, 4, 5, 6] })).status).toBe('working');
    expect(dayStatus(base({ workingDays: [1, 2, 4, 5] })).status).toBe('non_working');
  });
});
