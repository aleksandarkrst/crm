import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { paths } from '../lib/paths';
import { Screen } from '../components/Layout';
import { addDays, type ApiLoggable, type ApiTimesheetRow, type ApiTimesheetWeek, dayLabel, dayName, shortHours, targetOf, timesheetApi } from '../lib/timesheetApi';
import { projectError } from '../store/projects';
import { useStore } from '../store/store';
import { useTimesheetWeek } from '../store/timesheet';
import { when } from './approvals/parts';
import { askTimesheetConfirm, TimesheetConfirmHost } from './timesheet/confirm';
import { CopyDialog, skippedText } from './timesheet/CopyDialog';
import { AbsenceFlags, DayChips, dayTotal, DayView, Grid, longDay, RejectionStrip, rowLabel, type SaveCell, startDay, useOneDay, weekClosed } from './timesheet/Grid';
import { ResubmitDialog } from './timesheet/ResubmitDialog';
import { Tag, WeekStatusTag } from './timesheet/tags';

const LATE_NOTE = 'This week will be marked as submitted late.';
/** Week statuses with every required day sent: Submit week has nothing left to do. */
const SENT: ReadonlySet<ApiTimesheetWeek['status']> = new Set(['submitted', 'partly_approved', 'approved']);

/** "today", "yesterday", "3 days ago": how long ago the deadline passed. */
function sinceText(date: string, today: string): string {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

const listOf = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * The line under the grid (CD-571 "Under the grid"; "your manager", Aleksandar 6 Dec): what the
 * locked and rejected days mean, leaving out what doesn't apply, or that the whole week is sent. An
 * Admin on behalf reads it neutrally ("wait for approval"): the manager may be them (CD-571 review).
 */
function stateLine(week: Pick<ApiTimesheetWeek, 'status' | 'days'>, onBehalf: boolean): string | null {
  if (week.status === 'submitted') return onBehalf ? 'The whole week is submitted for approval.' : 'The whole week is with your manager. Recall submission makes the days Draft again, as long as none is approved.';
  const has = (status: string) => week.days.some((d) => d.status === status);
  const rejected = week.days.filter((d) => d.status === 'rejected').length;
  const parts: string[] = [];
  if (has('approved')) parts.push('Approved days are locked.');
  if (has('submitted')) parts.push(onBehalf ? 'Submitted days wait for approval.' : 'Submitted days wait for your manager.');
  if (rejected) parts.push(`Only the rejected ${rejected === 1 ? 'day' : 'days'} can be edited and resubmitted.`);
  if (week.days.some((d) => d.absence)) parts.push('A full day of time off takes no task hours.');
  return parts.length ? parts.join(' ') : null;
}

/** A glass card for an empty or failed page. */
function Empty({ title, text, action }: { title: string; text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="gs-glass tsg-card tsg-empty" data-testid="empty-state">
      <h2>{title}</h2>
      <p>{text}</p>
      {action && (
        <button type="button" className="gs-btn primary" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}

const arrow = (d: string) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

/**
 * My timesheet (CD-152; redesigned in CD-571, boards TS-*): the caller's week of hours on tasks,
 * projects and work orders, in the amber Timesheet shell. The week is in the URL (`?week=<Monday>`).
 * Every change saves at once, one at a time in the order made, and the answer (the whole week)
 * replaces what is shown, so totals always match the database. The whole week is submitted at once;
 * rejected days go back with "Resubmit rejected days (n)". At 600 px and below, one day at a time.
 */
export function Timesheet() {
  const { s, flash } = useStore();
  const [params, setParams] = useSearchParams();
  const weekParam = params.get('week') ?? undefined;
  /** An Admin entering time for someone else (CD-317): `?employee=<id>`; every call carries it. */
  const employeeParam = params.get('employee') ?? undefined;
  const { data: week, error, set } = useTimesheetWeek(weekParam, employeeParam);
  const [copying, setCopying] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);
  const [busy, setBusy] = useState(false);
  const oneDay = useOneDay();
  const [picked, setPicked] = useState<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const weekStart = week?.weekStart;
  // Another week starts on its own today or Monday.
  useEffect(() => setPicked(null), [weekStart]);

  const go = (monday: string | null) => setParams({ ...(monday ? { week: monday } : {}), ...(employeeParam ? { employee: employeeParam } : {}) });
  /** Runs saves one after another, so an older answer never replaces a newer one. */
  const run = <T,>(work: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(work, work);
    queue.current = next.catch(() => undefined);
    return next;
  };

  /**
   * Warn mode (CD-149 AC 4, TC 11): hours that take the person over their limit on a task are saved
   * only after a confirmation, then flagged. Block mode is the API's refusal, flashed like any other.
   */
  const confirmOverLimit = async (row: ApiTimesheetRow, date: string, minutes: number): Promise<boolean> => {
    if (row.kind !== 'task' || !row.limit || s.workspace.hourLimitMode === 'block' || !week) return true;
    const after = row.limit.loggedMinutes - (row.cells[date]?.minutes ?? 0) + minutes;
    if (after <= row.limit.limitMinutes || after <= row.limit.loggedMinutes) return true;
    const format = week.settings.timeFormat;
    const over = shortHours(after - row.limit.limitMinutes, format);
    const limit = shortHours(row.limit.limitMinutes, format);
    const who = employeeParam && week.employee ? { subject: week.employee.name, own: 'their' } : { subject: 'you', own: 'your' };
    return askTimesheetConfirm({ title: `This puts ${who.subject} ${over} h over ${who.own} ${limit} h limit on ${row.code}. Save anyway?`, confirmLabel: 'Save anyway' });
  };

  const onSave: SaveCell = async (row, date, minutes, note) => {
    // A week with nothing left to submit takes no hours (its cells are locked too, CD-571 review).
    if (week && weekClosed(week)) return false;
    if (!(await confirmOverLimit(row, date, minutes))) return null;
    return run(async () => {
      try {
        set(await timesheetApi.setCell(date, targetOf(row), minutes, note, employeeParam));
        return true;
      } catch (err) {
        flash(projectError(err));
        return false;
      }
    });
  };

  /** The row's × (CD-354): asks first when the row has hours; the answer is the week without it. */
  const onRemove = async (row: ApiTimesheetRow) => {
    if (!week) return;
    const label = rowLabel(row);
    if (row.minutes > 0 && !(await askTimesheetConfirm({ title: `Remove ${label} from this week?`, text: `Its ${shortHours(row.minutes, week.settings.timeFormat)} h this week are deleted too.`, confirmLabel: 'Remove', danger: true }))) return;
    await run(async () => {
      try {
        set(await timesheetApi.removeRow(week.weekStart, targetOf(row), employeeParam));
        flash(`${label} removed from the week`);
      } catch (err) {
        flash(projectError(err));
      }
    });
  };

  const onAdd = (item: ApiLoggable) =>
    run(async () => {
      if (!week) return;
      try {
        set(await timesheetApi.addRow(week.weekStart, targetOf(item), employeeParam));
      } catch (err) {
        flash(projectError(err));
      }
    });

  /** Submit week (CD-571: always the whole week, also in Day by day mode). */
  const submit = async (w: ApiTimesheetWeek) => {
    const empty = w.days.filter((d) => w.submittable.includes(d.date) && d.minutes === 0).map((d) => dayName(d.date));
    const late = w.lateIfSubmitted.length > 0;
    const label = late ? 'Submit late' : 'Submit week';
    if (empty.length && !(await askTimesheetConfirm({ title: `${listOf(empty)} ${empty.length === 1 ? 'has' : 'have'} no hours. Submit anyway?`, text: late ? LATE_NOTE : undefined, confirmLabel: label }))) return;
    // After the deadline, submitting marks the week as submitted late (spec 5.5): say so first.
    if (late && !empty.length && !(await askTimesheetConfirm({ title: `Submit week ${w.weekNumber} late?`, text: LATE_NOTE, confirmLabel: label }))) return;
    setBusy(true);
    await run(async () => {
      try {
        set(await timesheetApi.submit(w.weekStart, undefined, employeeParam));
        flash(`Week ${w.weekNumber} submitted`);
      } catch (err) {
        flash(projectError(err));
      }
    });
    setBusy(false);
  };

  /** Resubmit rejected days (CD-158, spec 5.3 T5): all of them at once; never marks the week Late. */
  const resubmit = async (w: ApiTimesheetWeek, reply: string | null): Promise<string | null> => {
    const dates = w.resubmittable;
    return run(async () => {
      try {
        set(await timesheetApi.resubmit(w.weekStart, undefined, reply, employeeParam));
        setResubmitting(false);
        flash(dates.length === 1 ? `${longDay(dates[0]!)} resubmitted` : `${dates.length} days resubmitted`);
        return null;
      } catch (err) {
        return projectError(err);
      }
    });
  };

  const recall = async (w: ApiTimesheetWeek) => {
    await run(async () => {
      try {
        set(await timesheetApi.recall(w.weekStart));
        flash('Submission recalled: the days are Draft again');
      } catch (err) {
        flash(projectError(err));
      }
    });
  };

  // An Admin on behalf came from Approvals (CD-571): the top bar reads "Approvals".
  const parent = employeeParam ? { label: 'Approvals', to: paths.approvals(week?.weekStart) } : undefined;
  if (!week) {
    return (
      <Screen title="Timesheet" parent={parent}>
        <div className="tsg-page">{error ? <Empty title="The timesheet could not be loaded" text={error} action={weekParam ? { label: 'This week', onClick: () => go(null) } : undefined} /> : <p className="tsg-help">Loading</p>}</div>
      </Screen>
    );
  }
  if (!week.employee) {
    return (
      <Screen title="Timesheet" parent={parent}>
        <div className="tsg-page">
          <Empty title="No timesheet for you here" text="You don't have an employee record in this workspace, so there are no hours to enter. An admin can add you on the Org structure page." />
        </div>
      </Screen>
    );
  }

  const future = week.weekStart > week.thisWeek;
  /** Recall is the employee's own action (an Admin on behalf can't), and only once every required day is submitted and none is approved. */
  const canRecall = week.canRecall && !employeeParam && week.status === 'submitted';
  const day = picked && week.days.some((d) => d.date === picked) ? picked : startDay(week);
  const format = week.settings.timeFormat;
  // One strip per rejected day with a comment; on a phone only the picked day's.
  const rejected = week.days.filter((d) => d.status === 'rejected' && d.comment && (!oneDay || d.date === day));
  const line = stateLine(week, !!employeeParam);
  /** Who reads the notes: the employee's manager; neutral for an Admin on behalf (CD-571 review). */
  const audience = employeeParam ? 'the manager' : 'your manager';

  const copyButton = (
    <button key="copy" type="button" className="gs-btn" data-testid="ts-copy" onClick={() => setCopying(true)} disabled={future}>
      Copy last week
    </button>
  );
  // Primary when nothing else is left to submit, secondary next to Submit week otherwise.
  const resubmitButton = week.resubmittable.length > 0 && (
    <button key="resubmit" type="button" className={'gs-btn' + (week.submittable.length ? '' : ' primary')} data-testid="ts-resubmit" disabled={busy} onClick={() => setResubmitting(true)}>
      Resubmit rejected days ({week.resubmittable.length})
    </button>
  );
  let mainButton: ReactNode = null;
  if (week.submittable.length > 0)
    mainButton = (
      <button key="submit" type="button" className="gs-btn primary" data-testid="ts-submit" disabled={busy} onClick={() => void submit(week)}>
        {busy ? 'Submitting…' : week.lateIfSubmitted.length ? 'Submit late' : 'Submit week'}
      </button>
    );
  else if (canRecall)
    // Everything is submitted (CD-336): the week's action is taking it back, not submitting it again.
    mainButton = (
      <button key="recall" type="button" className="gs-btn" data-testid="ts-recall-button" disabled={busy} onClick={() => void recall(week)}>
        Recall submission
      </button>
    );
  else if (!future && week.resubmittable.length === 0 && !SENT.has(week.status))
    mainButton = (
      <button key="submit" type="button" className="gs-btn primary" data-testid="ts-submit" disabled title="Nothing to submit in this week">
        Submit week
      </button>
    );

  const next = (
    <button type="button" className="gs-btn tsg-arrow" aria-label="Next week" data-testid="ts-next" onClick={() => go(addDays(week.weekStart, 7))}>
      {arrow('M9 6l6 6-6 6')}
    </button>
  );
  const sum = (pick: (d: ApiTimesheetWeek['days'][number]) => number) => shortHours(week.days.reduce((a, d) => a + pick(d), 0), format);
  return (
    <Screen title="Timesheet" parent={parent}>
      <div className={'tsg-page' + (oneDay ? ' one-day' : '')}>
        {employeeParam && (
          <>
            {/* Reached from the Approval week's "Enter time on behalf" (CD-317): back to the list, or to the person's week. */}
            <nav aria-label="Breadcrumb" className="cp-crumb tsg-crumb">
              <Link to={paths.approvals(week.weekStart)}>Approvals</Link>
              <span aria-hidden="true">/</span>
              <Link to={paths.approval(week.employee.id, week.weekStart)} className="cp-crumb-here">
                {week.employee.name}
              </Link>
            </nav>
            <div className="tsg-hint" data-testid="ts-on-behalf">
              You are entering time on behalf of {week.employee.name}. Every change and submission is recorded in your name, and another approver must approve the days you submit.
            </div>
          </>
        )}
        <div className="tsg-toolbar">
          <span className="tsg-wk">
            <button type="button" className="gs-btn tsg-arrow" aria-label="Previous week" data-testid="ts-prev" onClick={() => go(addDays(week.weekStart, -7))}>
              {arrow('M15 6l-6 6 6 6')}
            </button>
            {!oneDay && (
              <button type="button" className="gs-btn small" data-testid="ts-this-week" onClick={() => go(null)} disabled={week.weekStart === week.thisWeek && !weekParam}>
                This week
              </button>
            )}
            {!oneDay && next}
            {/* On a phone: ‹ "Week 42, 12 to 18 Oct" › (no year, no This week; board TS-Phone). */}
            <b className="tsg-week-label" data-testid="ts-week-label">
              {oneDay ? week.label.replace(/ \d{4}$/, '') : week.label}
            </b>
            {oneDay && next}
          </span>
          <WeekStatusTag status={week.status} label={week.statusLabel} />
          {week.late && (
            <Tag tone="red" testId="ts-late">
              Late
            </Tag>
          )}
          {week.onBehalf && (
            <Tag tone="grey" testId="ts-on-behalf-badge">
              Entered on behalf
            </Tag>
          )}
          {week.autoSubmitted && (
            <Tag tone="grey" testId="ts-auto-submitted">
              Auto-submitted
            </Tag>
          )}
          {week.submittable.length > 0 &&
            (week.deadlinePassed ? (
              <span className="tsg-due passed" data-testid="ts-deadline-passed">
                Deadline passed {sinceText(week.deadline.date, week.today)}
              </span>
            ) : (
              <span className="tsg-due">
                Submit by {dayLabel(week.deadline.date)}, {week.deadline.time}
              </span>
            ))}
          {!oneDay && (
            <>
              <span className="tsg-spacer" />
              {copyButton}
              {resubmitButton}
              {mainButton}
            </>
          )}
        </div>
        {future && (
          <p className="tsg-help" data-testid="ts-future">
            You can log time up to the current week. This week opens on {dayLabel(week.weekStart)}.
          </p>
        )}
        {oneDay && <DayChips week={week} picked={day} onPick={setPicked} />}
        {rejected.map((d) => (
          <RejectionStrip key={d.date} day={d} when={(iso) => when(iso, s.workspace?.timezone)} />
        ))}
        {oneDay ? (
          <>
            <DayView week={week} date={day} employeeId={employeeParam} onSave={onSave} onAdd={onAdd} audience={audience} />
            <div className="tsg-week-total" data-testid="ts-phone-total">
              <span>Week total</span>
              <b>
                {sum(dayTotal)} of {sum((d) => d.expectedMinutes)} h
              </b>
            </div>
            <div className="tsg-phone-actions">
              {mainButton}
              {resubmitButton}
              {copyButton}
            </div>
          </>
        ) : (
          <Grid week={week} employeeId={employeeParam} onSave={onSave} onAdd={onAdd} onRemove={onRemove} audience={audience} />
        )}
        <AbsenceFlags days={week.days} />
        {/* The keyboard hint is the desktop's; TS-Phone has none. */}
        {!oneDay && <p className="tsg-help">Type 7.5, 7,5 or 7:30. Saved when you leave the cell. Arrows and Tab move; Shift+Enter or ⋮ opens the note for {audience}.</p>}
        {line && (
          <p className="tsg-help" data-testid="ts-state-line">
            {line}
          </p>
        )}
      </div>
      {resubmitting && <ResubmitDialog to={employeeParam ? 'for approval' : 'to your manager'} onClose={() => setResubmitting(false)} onResubmit={(reply) => resubmit(week, reply)} />}
      {copying && (
        <CopyDialog
          weekStart={week.weekStart}
          employeeId={employeeParam}
          maxHours={week.settings.maxDayMinutes / 60}
          onClose={() => setCopying(false)}
          onCopied={(result) => {
            setCopying(false);
            set(result.week);
            const parts = [`Copied ${result.copiedRows} ${result.copiedRows === 1 ? 'row' : 'rows'}`];
            if (result.copiedCells) parts.push(`${result.copiedCells} ${result.copiedCells === 1 ? 'day' : 'days'} of hours`);
            let message = parts.join(' and ');
            if (result.fullDays.length) message += `. Not copied on ${listOf(result.fullDays.map(dayName))}: over ${shortHours(week.settings.maxDayMinutes, week.settings.timeFormat)} h`;
            if (result.skipped.length) message += `. ${skippedText(result.skipped)}`;
            flash(message);
          }}
        />
      )}
      <TimesheetConfirmHost />
    </Screen>
  );
}
