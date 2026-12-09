import { z } from 'zod';
import { nonEmptyPatch } from '../../shared/validation/common';
import { mondayOf } from './timesheet-rules';

/**
 * The dates the timesheet can compute with (CD-571 review): a week's deadline and the holidays it looks
 * ahead to run a few weeks past it, which leaves the calendar after 9999 (a 500 before). Not a product
 * limit on how far ahead hours go: 1900 to 9998 is simply every date that works.
 */
export const DATE_RANGE = { min: '1900-01-01', max: '9998-12-31' } as const;
// Compared as strings, which only holds for a well-formed date: a malformed one fails z.iso.date() first.
const isoDate = z.iso.date().refine((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || (d >= DATE_RANGE.min && d <= DATE_RANGE.max), 'Pick a date between 1900 and 9998');
/** A week is its Monday. */
// Zod still runs the refinement after a failed date check: an empty or bad value must not reach mondayOf (it threw a 500).
const weekStart = isoDate.refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && mondayOf(d) === d, 'A week starts on a Monday');
/** A task or a work order, never both (time_entries_target_ck). */
const target = { taskId: z.uuid().optional(), workOrderId: z.uuid().optional() };
const oneTarget = (v: { taskId?: string; workOrderId?: string }) => !!v.taskId !== !!v.workOrderId;
const ONE_TARGET = { message: 'Pick a task or a work order' };
/** The Timesheet's rows may also be the project itself (CD-350): exactly one of the three. */
const rowTarget = { ...target, projectId: z.uuid().optional() };
const oneRowTarget = (v: { taskId?: string; workOrderId?: string; projectId?: string }) => [v.taskId, v.workOrderId, v.projectId].filter(Boolean).length === 1;
const ONE_ROW_TARGET = { message: 'Pick a task, a work order or a project' };

/** Someone else's timesheet (CD-317): Admins only; left out, the caller's own. */
const forEmployee = { employeeId: z.uuid().optional() };

/** GET /api/timesheet/week?week=2026-10-05 (default: this week); `employeeId` for an Admin acting on behalf (CD-317). */
export const WeekQuery = z.object({ week: weekStart.optional(), ...forEmployee });
export type WeekQuery = z.infer<typeof WeekQuery>;

/** GET /api/timesheet/approvals/:employeeId/week and /history: the week alone (the employee is the path). */
export const WeekOnlyQuery = z.object({ week: weekStart.optional() });
export type WeekOnlyQuery = z.infer<typeof WeekOnlyQuery>;

/** GET /api/timesheet/loggable?employeeId= (CD-317). */
export const LoggableQuery = z.object(forEmployee);
export type LoggableQuery = z.infer<typeof LoggableQuery>;

/**
 * PUT /api/timesheet/cells: one cell's hours (whole minutes in steps of 15, 0 clears it) and,
 * optionally, its note (empty clears it).
 */
export const SetCell = z
  .object({
    date: isoDate,
    ...rowTarget,
    ...forEmployee,
    minutes: z
      .number()
      .int()
      .min(0)
      .max(1440, 'At most 24 h')
      .refine((m) => m % 15 === 0, 'Use steps of 15 minutes'),
    note: z
      .string()
      .max(500, 'A note can have up to 500 characters')
      .transform((v) => (v.trim() === '' ? null : v))
      .nullable()
      .optional(),
  })
  .refine(oneRowTarget, ONE_ROW_TARGET);
export type SetCell = z.infer<typeof SetCell>;

/** POST /api/timesheet/rows: "+ Add task or work order". */
export const AddRow = z.object({ weekStart, ...rowTarget, ...forEmployee }).refine(oneRowTarget, ONE_ROW_TARGET);
export type AddRow = z.infer<typeof AddRow>;

/** POST /api/timesheet/rows/remove (CD-354): the row's X, the row and the person's hours on it this week. */
export const RemoveRow = AddRow;
export type RemoveRow = z.infer<typeof RemoveRow>;

/** POST /api/timesheet/copy: Copy last week into `weekStart`, rows only or rows and hours. */
export const CopyWeek = z.object({ weekStart, mode: z.enum(['rows', 'hours']), ...forEmployee });
export type CopyWeek = z.infer<typeof CopyWeek>;

/** GET /api/timesheet/copy and POST /recall (recall is always the caller's own: `employeeId` is ignored there). */
export const WeekAction = z.object({ weekStart, ...forEmployee });
export type WeekAction = z.infer<typeof WeekAction>;

/** POST /api/timesheet/submit: the week, or with `date` one of its days (Day by day mode, CD-156). */
export const SubmitWeek = z
  .object({ weekStart, date: isoDate.optional(), ...forEmployee })
  .refine((v) => !v.date || mondayOf(v.date) === v.weekStart, { message: 'The day must be in that week', path: ['date'] });
export type SubmitWeek = z.infer<typeof SubmitWeek>;

/** POST /api/timesheet/resubmit (CD-158): the week's Rejected days, or one of them (Day by day mode), with an optional reply to the approver. */
export const ResubmitWeek = z
  .object({
    weekStart,
    date: isoDate.optional(),
    ...forEmployee,
    reply: z
      .string()
      .max(1000, 'A reply can have up to 1,000 characters')
      .transform((v) => (v.trim() === '' ? null : v.trim()))
      .nullable()
      .optional(),
  })
  .refine((v) => !v.date || mondayOf(v.date) === v.weekStart, { message: 'The day must be in that week', path: ['date'] });
export type ResubmitWeek = z.infer<typeof ResubmitWeek>;

/** GET /api/timesheet/approvals?week=2026-10-05 (default: the latest week whose deadline passed). */
export const ApprovalsQuery = z.object({ week: weekStart.optional() });
export type ApprovalsQuery = z.infer<typeof ApprovalsQuery>;

const inWeek = (v: { weekStart: string; dates?: string[] }) => !v.dates || v.dates.every((d) => mondayOf(d) === v.weekStart);
const IN_WEEK = { message: 'The days must be in that week', path: ['dates'] };
/** One person's week; `dates` picks days of it (Day by day mode, or Return selected days). */
const weekDays = { employeeId: z.uuid(), weekStart, dates: z.array(isoDate).min(1).max(7).optional() };

/** POST /api/timesheet/approvals/approve (CD-157). */
export const ApproveDays = z.object(weekDays).refine(inWeek, IN_WEEK);
export type ApproveDays = z.infer<typeof ApproveDays>;

/** POST /api/timesheet/approvals/unlock (CD-159, Admins): approved days back to the employee, with a reason of 10 to 1,000 characters (spec 9.2). */
export const UnlockDays = z
  .object({ ...weekDays, reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(1000, 'A reason can have up to 1,000 characters') })
  .refine(inWeek, IN_WEEK);
export type UnlockDays = z.infer<typeof UnlockDays>;

/** POST /api/timesheet/approvals/return (CD-157): the comment is required (spec 5.3 T4). */
export const ReturnDays = z.object({ ...weekDays, comment: z.string().trim().min(1, 'Enter a comment').max(1000, 'A comment can have up to 1,000 characters') }).refine(inWeek, IN_WEEK);
export type ReturnDays = z.infer<typeof ReturnDays>;

/** 24-hour "HH:MM". */
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const entryMinutes = z
  .number()
  .int()
  .min(15, 'Enter the hours first')
  .max(1440, 'At most 24 h')
  .refine((m) => m % 15 === 0, 'Use steps of 15 minutes');
const entryNote = z
  .string()
  .max(500, 'A note can have up to 500 characters')
  .transform((v) => (v.trim() === '' ? null : v))
  .nullable();

/**
 * POST /api/timesheet/entries (CD-276): an entry from the task or work order page, the caller's own.
 * Hours as `minutes`, or Start → End (`startTime`, `endTime`; then the minutes are their difference).
 */
export const CreateEntry = z
  .object({ ...target, date: isoDate, minutes: entryMinutes.optional(), startTime: hhmm.optional(), endTime: hhmm.optional(), note: entryNote.optional() })
  .refine(oneTarget, ONE_TARGET)
  .refine((v) => (v.startTime === undefined) === (v.endTime === undefined), { message: 'Enter a start and an end' })
  .refine((v) => v.minutes !== undefined || v.startTime !== undefined, { message: 'Enter the hours first' });
export type CreateEntry = z.infer<typeof CreateEntry>;

/** PATCH /api/timesheet/entries/:id: date, hours, Start → End (null clears both) and note. */
export const UpdateEntry = nonEmptyPatch(z.object({ date: isoDate, minutes: entryMinutes, startTime: hhmm.nullable(), endTime: hhmm.nullable(), note: entryNote }).partial());
export type UpdateEntry = z.infer<typeof UpdateEntry>;

const holidayName = z.string().trim().min(1, 'Enter a name').max(100, 'At most 100 characters');
/** Hours off: whole minutes in steps of 15; null (or left out) is the whole standard day. */
const holidayMinutes = z
  .number()
  .int()
  .min(15, 'At least 0.25 hours')
  .max(1440, 'At most 24 hours')
  .refine((m) => m % 15 === 0, 'Use steps of 0.25 hours')
  .nullable();

/** GET /api/timesheet/holidays?year=2026 (this year by default). */
export const HolidaysQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
export type HolidaysQuery = z.infer<typeof HolidaysQuery>;

/** POST /api/timesheet/holidays (owners and admins): `date` is the first day, `endDate` the last of a span (CD-318). */
export const CreateHoliday = z.object({ date: isoDate, endDate: isoDate.nullable().optional(), name: holidayName, minutes: holidayMinutes.optional() });
export type CreateHoliday = z.infer<typeof CreateHoliday>;

/** POST /api/timesheet/holidays/preload (Admins): the country, and optionally one year to generate now. */
export const HolidayPreloadInput = z.object({ country: z.enum(['none', 'serbia']), year: z.number().int().min(2000).max(2100).optional() });
export type HolidayPreloadInput = z.infer<typeof HolidayPreloadInput>;

/** PATCH /api/timesheet/holidays/:id (owners and admins). */
export const UpdateHoliday = nonEmptyPatch(z.object({ date: isoDate, endDate: isoDate.nullable(), name: holidayName, minutes: holidayMinutes }).partial());
export type UpdateHoliday = z.infer<typeof UpdateHoliday>;

/** GET /api/timesheet/status?date=2026-10-13&scope=reports (CD-162): default today and everyone the caller may see. */
export const TeamStatusQuery = z.object({ date: isoDate.optional(), scope: z.enum(['all', 'reports']).optional() });
export type TeamStatusQuery = z.infer<typeof TeamStatusQuery>;
