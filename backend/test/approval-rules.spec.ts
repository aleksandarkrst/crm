import { describe, expect, it } from 'vitest';
import { approvableDays, approvalRight, latestDueWeek, returnableDays, unlockableDays } from '../src/modules/timesheet/approval-rules';
import { deadlineInstant, deadlineOf, type TimesheetSettings, type WeekDay } from '../src/modules/timesheet/timesheet-rules';
import { zonedDayStart } from '../src/shared/time/zoned-time';

const day = (date: string, status: WeekDay['status'], required = true, minutes = 480): WeekDay => ({ date, status, required, minutes });
const week = (...statuses: WeekDay['status'][]): WeekDay[] => [
  ...statuses.map((s, i) => day(`2026-10-0${5 + i}`, s)),
  day('2026-10-10', 'draft', false, 0),
  day('2026-10-11', 'draft', false, 0),
];

describe('approvalRight (spec 8.3, Admin override decided 9 Oct)', () => {
  const target = { employeeId: 'e', managerId: 'm', managerActive: true, managerHasAccount: true };
  it('is the manager for their direct report, nobody for anyone else', () => {
    expect(approvalRight({ employeeId: 'm', isAdmin: false }, target)).toBe('approver');
    expect(approvalRight({ employeeId: 'x', isAdmin: false }, target)).toBeNull();
    expect(approvalRight({ employeeId: null, isAdmin: false }, target)).toBeNull();
  });
  it('is an override for an Admin while the manager can act, the approver when the manager cannot', () => {
    expect(approvalRight({ employeeId: 'a', isAdmin: true }, target)).toBe('override');
    expect(approvalRight({ employeeId: 'a', isAdmin: true }, { ...target, managerId: null })).toBe('approver');
    expect(approvalRight({ employeeId: 'a', isAdmin: true }, { ...target, managerActive: false })).toBe('approver');
    expect(approvalRight({ employeeId: 'a', isAdmin: true }, { ...target, managerHasAccount: false })).toBe('approver');
    expect(approvalRight({ employeeId: 'm', isAdmin: true }, target)).toBe('approver');
  });
  it('never lets anyone approve their own week', () => {
    expect(approvalRight({ employeeId: 'e', isAdmin: true }, target)).toBeNull();
    expect(approvalRight({ employeeId: 'e', isAdmin: false }, { ...target, managerId: 'e' })).toBeNull();
  });
});

describe('approvableDays (spec 5.3 T3)', () => {
  it('Whole week: all Submitted days, only once no required day is Draft or Rejected, never a selection', () => {
    expect(approvableDays(week('submitted', 'submitted', 'submitted', 'submitted', 'submitted'), 'week')).toEqual({ dates: ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09'] });
    expect(approvableDays(week('approved', 'submitted', 'submitted', 'submitted', 'submitted'), 'week')).toEqual({ dates: ['2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09'] });
    expect(approvableDays(week('draft', 'submitted', 'submitted', 'submitted', 'submitted'), 'week')).toEqual({ error: 'Approve the week once every required day is submitted' });
    expect(approvableDays(week('rejected', 'submitted', 'submitted', 'submitted', 'submitted'), 'week')).toEqual({ error: 'Approve the week once every required day is submitted' });
    expect(approvableDays(week('submitted', 'submitted', 'submitted', 'submitted', 'submitted'), 'week', ['2026-10-05'])).toEqual({ error: 'This workspace approves whole weeks' });
    expect(approvableDays(week('approved', 'approved', 'approved', 'approved', 'approved'), 'week')).toEqual({ error: 'Nothing to approve' });
  });
  it('Day by day: the chosen Submitted days, or all of them; a day no longer Submitted is a conflict', () => {
    const days = week('submitted', 'draft', 'submitted', 'rejected', 'approved');
    expect(approvableDays(days, 'day')).toEqual({ dates: ['2026-10-05', '2026-10-07'] });
    expect(approvableDays(days, 'day', ['2026-10-07'])).toEqual({ dates: ['2026-10-07'] });
    expect(approvableDays(days, 'day', ['2026-10-06'])).toEqual({ error: 'This week changed, please review it again', conflict: true });
    expect(approvableDays(week('draft', 'draft', 'draft', 'draft', 'draft'), 'day')).toEqual({ error: 'Nothing to approve' });
  });
});

describe('unlockableDays (spec 5.3 T6, CD-159)', () => {
  it('covers the chosen Approved days, or all of them; anything else is refused', () => {
    const days = week('approved', 'approved', 'submitted', 'rejected', 'draft');
    expect(unlockableDays(days)).toEqual({ dates: ['2026-10-05', '2026-10-06'] });
    expect(unlockableDays(days, ['2026-10-06'])).toEqual({ dates: ['2026-10-06'] });
    expect(unlockableDays(days, ['2026-10-07'])).toEqual({ error: 'Only approved days can be unlocked' });
    expect(unlockableDays(week('submitted', 'submitted', 'submitted', 'submitted', 'submitted'))).toEqual({ error: 'Nothing to unlock' });
  });
});

describe('returnableDays (spec 5.3 T4)', () => {
  it('returns the chosen Submitted days, or all of them, in either mode', () => {
    const days = week('submitted', 'draft', 'submitted', 'rejected', 'approved');
    expect(returnableDays(days)).toEqual({ dates: ['2026-10-05', '2026-10-07'] });
    expect(returnableDays(days, ['2026-10-05'])).toEqual({ dates: ['2026-10-05'] });
    expect(returnableDays(days, ['2026-10-09'])).toEqual({ error: 'This week changed, please review it again', conflict: true });
    expect(returnableDays(week('approved', 'approved', 'approved', 'approved', 'approved'))).toEqual({ error: 'Nothing to return' });
  });
});

describe('latestDueWeek (CD-572: Approvals opens on the latest week whose deadline passed)', () => {
  const passedAt = (now: string, deadline: TimesheetSettings['deadline']) => (monday: string) => {
    const due = deadlineOf(monday, { deadline } as TimesheetSettings);
    return deadlineInstant(zonedDayStart(due.date, 'Europe/Belgrade'), due.time) <= new Date(now);
  };
  const nextMonday10 = { weekday: 1, time: '10:00', week: 'next' } as const;

  it('on a Monday before a next-Monday 10:00 deadline, last week is not due yet: the week before last', () => {
    // Mon 7 Dec 2026, 01:27 in Belgrade (UTC+1): week 49 is due today at 10:00.
    expect(latestDueWeek('2026-12-07', passedAt('2026-12-07T00:27:00Z', nextMonday10))).toBe('2026-11-23');
  });

  it('from 10:00 that Monday, last week', () => {
    expect(latestDueWeek('2026-12-07', passedAt('2026-12-07T09:00:00Z', nextMonday10))).toBe('2026-11-30');
  });

  it('goes further back when holidays move the deadlines of the last two weeks past now', () => {
    // A company shutdown from Mon 30 Nov to Fri 11 Dec moves the Monday deadlines of weeks 48 and 49 to Mon 14 Dec.
    const shutdown = (d: string) => d >= '2026-11-30' && d <= '2026-12-11';
    const settings = { deadline: nextMonday10, workingDays: [1, 2, 3, 4, 5] } as unknown as TimesheetSettings;
    const passed = (monday: string) => {
      const due = deadlineOf(monday, settings, shutdown);
      return deadlineInstant(zonedDayStart(due.date, 'Europe/Belgrade'), due.time) <= new Date('2026-12-07T12:00:00Z');
    };
    expect(latestDueWeek('2026-12-07', passed)).toBe('2026-11-16');
    // Nothing due in the weeks it looks at: the oldest of them.
    expect(latestDueWeek('2026-12-07', () => false)).toBe('2026-11-02');
  });

  it('this week once its own deadline (Friday 17:00, same week) has passed, else last week', () => {
    const friday17 = { weekday: 5, time: '17:00', week: 'same' } as const;
    expect(latestDueWeek('2026-12-07', passedAt('2026-12-11T16:30:00Z', friday17))).toBe('2026-12-07');
    expect(latestDueWeek('2026-12-07', passedAt('2026-12-09T10:00:00Z', friday17))).toBe('2026-11-30');
  });
});
