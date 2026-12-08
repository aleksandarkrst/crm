import { describe, expect, it } from 'vitest';
import { balanceAdjustedEmail, carryOverExpiringEmail, requestedEmail } from '../src/modules/timeoff/balance-emails';
import { decidedEmail } from '../src/modules/timeoff/request-emails';
import { checkRequest } from '../src/modules/timeoff/request-rules';
import { describeType } from '../src/modules/timeoff/requests.service';
import { DEFAULT_TIMEOFF_NAMES, midSentence } from '../src/modules/timeoff/timeoff-names';
import { labelOf } from '../src/modules/timeoff/timesheet-sync';

/** The workspace's names for the built-in types (CD-584, CD-582) in the texts that name them. */
const names = { vacation: 'Godišnji odmor', unpaidLeave: 'Neplaćeno odsustvo', sickLeave: 'Bolovanje' };

describe('time off names (CD-584)', () => {
  it('lowers the first letter mid-sentence, keeping abbreviations', () => {
    expect(midSentence('Vacation')).toBe('vacation');
    expect(midSentence('Godišnji odmor')).toBe('godišnji odmor');
    expect(midSentence('PTO')).toBe('PTO');
    expect(midSentence('HR leave')).toBe('HR leave');
    expect(midSentence('V')).toBe('v');
  });

  it('describes and labels the built-ins with the workspace names, the defaults otherwise', () => {
    expect(describeType('vacation', null)).toBe('vacation');
    expect(describeType('unpaid_leave', null)).toBe('unpaid leave');
    expect(describeType('vacation', null, names)).toBe('godišnji odmor');
    expect(describeType('unpaid_leave', null, names)).toBe('neplaćeno odsustvo');
    expect(describeType('paid_leave', 'Marriage', names)).toBe('paid leave (Marriage)');
    expect(labelOf('vacation', null, DEFAULT_TIMEOFF_NAMES)).toBe('Vacation');
    expect(labelOf('vacation', null, names)).toBe('Godišnji odmor');
    expect(labelOf('unpaid_leave', null, names)).toBe('Neplaćeno odsustvo');
    expect(labelOf('paid_leave', 'Marriage', names)).toBe('Paid leave: Marriage');
    expect(labelOf('other_absence', 'Maternity leave', names)).toBe('Other absence: Maternity leave');
  });

  it('names Vacation in the first-month refusal', () => {
    const input = { type: 'vacation' as const, startDate: '2026-11-02', endDate: '2026-11-03', today: '2026-10-20', byAdmin: false, employmentStart: '2026-10-15', workingDays: 2 };
    expect(checkRequest(input)?.message).toBe('Vacation can be used after one month of work, from 15 Nov 2026');
    expect(checkRequest({ ...input, vacationName: 'Godišnji odmor' })?.message).toBe('Godišnji odmor can be used after one month of work, from 15 Nov 2026');
  });

  it('names Vacation in the request and balance emails', () => {
    const decided = decidedEmail({ to: 'a@x.test', employeeName: 'Ana', deciderName: 'Marko', workspaceName: 'WBM', appUrl: 'https://app.pultly.com', decision: 'approved', what: 'godišnji odmor', startDate: '2026-11-02', endDate: '2026-11-03', workingDays: 2, comment: null, remaining: 5, vacationName: names.vacation });
    expect(decided.text).toContain('approved your godišnji odmor');
    expect(decided.text).toContain('Godišnji odmor days left: 5');
    const requested = requestedEmail({ to: 'm@x.test', approverName: 'Marko', employeeName: 'Ana', workspaceName: 'WBM', appUrl: 'https://app.pultly.com', what: 'godišnji odmor', startDate: '2026-11-02', endDate: '2026-11-03', workingDays: 2, note: null, balanceAfter: 3, requestId: 'r1', vacationName: names.vacation });
    expect(requested.text).toContain('Godišnji odmor days left after approval: 3');
    const adjusted = balanceAdjustedEmail({ to: 'a@x.test', employeeName: 'Ana', actorName: 'Marko', workspaceName: 'WBM', appUrl: 'https://app.pultly.com', poolYear: 2026, days: 2, kind: 'correction', reason: 'Fix', remaining: 10, available: 8, vacationName: names.vacation });
    expect(adjusted.subject).toBe('Your godišnji odmor balance for 2026 was adjusted: +2 days');
    expect(carryOverExpiringEmail({ to: 'a@x.test', employeeName: 'Ana', workspaceName: 'WBM', appUrl: 'https://app.pultly.com', year: 2026, expiring: 3, vacationName: names.vacation }).subject).toBe('3 godišnji odmor days from 2025 expire on 30 June');
    expect(carryOverExpiringEmail({ to: 'a@x.test', employeeName: 'Ana', workspaceName: 'WBM', appUrl: 'https://app.pultly.com', year: 2026, expiring: 1 }).subject).toBe('1 vacation day from 2025 expire on 30 June');
  });
});
