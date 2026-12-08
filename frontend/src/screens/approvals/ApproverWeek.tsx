import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { Screen } from '../../components/Layout';
import { paths } from '../../lib/paths';
import { addDays, type ApiTimesheetDay, type ApiTimesheetRow, type ApiTimesheetWeek, approvalsApi, dayLabel, dayName, shortHours } from '../../lib/timesheetApi';
import { approvalLine, changedCells, overLimitCells, resubmittedBy, statusText, stripLines } from '../../store/approverWeek';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { useApproverWeek, useWeekHistory } from '../../store/timesheet';
import { askTimesheetConfirm, TimesheetConfirmHost } from '../timesheet/confirm';
import { type CellMark, DayChips, dayExpected, dayTotal, Grid, longDay, NotePopover, readOnlySubLine, rowLabel, TimeCell, useOneDay } from '../timesheet/Grid';
import { Tag, WEEK_TONE } from '../timesheet/tags';
import { when } from './parts';
import { RejectDialog } from './RejectDialog';
import { UnlockDialog } from './UnlockDialog';
// The Reject dialog's day choices are in approvals.css (shared with the list, CD-572); the pages load in separate chunks.
import '../../styles/approvals.css';
import '../../styles/approval-week.css';

const arrow = (d: string) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const dotsIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="12" cy="19" r="1.8" />
  </svg>
);
const EMPTY_CELL = { minutes: 0, note: null, entries: 0 };
/** A row's code in hover texts: "T-11", or the project's name for its own row. */
const codeOf = (row: ApiTimesheetRow) => (row.kind === 'project' ? (row.path.split(' › ').pop() ?? row.name) : row.code);

/** A glass card for an empty or failed page. */
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="gs-glass tsg-card tsg-empty" data-testid="empty-state">
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

/**
 * One person's week for their approver (CD-157; redesigned in CD-573, boards AW-Week, AW-Day,
 * AW-Phone): the breadcrumb, the toolbar (‹ › the week, its tags, the actions by approval mode), one
 * hint line about the caller's rights, the strip of rejections and resubmissions, the Timesheet's grid
 * read-only (each day's status once, as its header tag; blue ring on cells changed on resubmit, red
 * ring over the hour limit, ⋮ for a note), then the legend, the approval line and the day flags. At
 * 600 px and below one day at a time. No History: the history API only feeds the blue rings.
 */
export function ApproverWeek() {
  const { id } = useParams<{ id: string }>();
  const { s, session, flash } = useStore();
  /** Admins (the workspace owner and admins) may unlock approved days (CD-159, spec 9.2). */
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const [params, setParams] = useSearchParams();
  const weekParam = params.get('week') ?? undefined;
  const { data, error, set, refused } = useApproverWeek(id, weekParam);
  const { data: history } = useWeekHistory(id, weekParam);
  const oneDay = useOneDay();
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  /** On a phone: the row whose ringed cell was tapped, to say why under it. */
  const [tapped, setTapped] = useState<string | null>(null);
  const [note, setNote] = useState<{ key: string; date: string; anchor: HTMLElement } | null>(null);
  const go = (monday: string) => {
    setPicked(null);
    setTapped(null);
    setParams({ week: monday });
  };
  const timeZone = s.workspace?.timezone;
  const at = (iso: string) => when(iso, timeZone);

  const approve = async (w: ApiTimesheetWeek, waiting: string[]) => {
    const dayMode = w.settings.approvalMode === 'day';
    // The days this approves (the waiting ones, in either mode), their hours counted as the Total row counts them (dayTotal).
    const counted = w.days.filter((d) => waiting.includes(d.date));
    const minutes = counted.reduce((a, d) => a + dayTotal(d), 0);
    const ok = await askTimesheetConfirm({
      title: dayMode ? `Approve all ${waiting.length} waiting ${waiting.length === 1 ? 'day' : 'days'}?` : `Approve week ${w.weekNumber}?`,
      text: `${counted.length} ${counted.length === 1 ? 'day' : 'days'}, ${shortHours(minutes, w.settings.timeFormat)} h entered`,
      confirmLabel: 'Approve',
    });
    if (!ok) return;
    setBusy(true);
    try {
      set(await approvalsApi.approve(w.employee!.id, w.weekStart, dayMode ? waiting : undefined));
      flash(dayMode ? `${waiting.length} ${waiting.length === 1 ? 'day' : 'days'} approved` : `Week ${w.weekNumber} approved`);
    } catch (err) {
      flash(projectError(err), 6000, true);
    }
    setBusy(false);
  };

  const reject = async (w: ApiTimesheetWeek, comment: string, dates?: string[]): Promise<string | null> => {
    try {
      set(await approvalsApi.return(w.employee!.id, w.weekStart, comment, dates));
      setRejecting(false);
      flash(dates ? `${dates.map(dayName).join(', ')} rejected` : `Week ${w.weekNumber} rejected`);
      return null;
    } catch (err) {
      return projectError(err);
    }
  };

  const unlock = async (w: ApiTimesheetWeek, date: string, reason: string): Promise<string | null> => {
    try {
      set(await approvalsApi.unlock(w.employee!.id, w.weekStart, reason, [date]));
      setUnlocking(null);
      flash(`${dayLabel(date)} unlocked: back with ${w.employee!.name.split(' ')[0]} as Rejected`);
      return null;
    } catch (err) {
      return projectError(err);
    }
  };

  // Someone who approves nobody (not a manager, Admin or owner) has no Approvals (CD-521): their own Timesheet instead.
  if (refused && !admin && !s.visitScope.seesTeam) return <Navigate to={paths.timesheet()} replace />;
  if (!data || !data.week.employee) {
    return (
      <Screen title="Approvals">
        <div className="tsg-page">{error ? <Empty title="This week could not be loaded" text={error} /> : <p className="tsg-help">Loading</p>}</div>
      </Screen>
    );
  }
  const { week: w, right, enteredByMe } = data;
  const employee = w.employee!;
  const firstName = employee.name.split(' ')[0]!;
  const format = w.settings.timeFormat;
  const dayMode = w.settings.approvalMode === 'day';
  const waiting = w.days.filter((d) => d.status === 'submitted');
  const waitingDates = waiting.map((d) => d.date);
  const blocked = w.days.some((d) => d.required && (d.status === 'draft' || d.status === 'rejected'));
  // Days the caller entered on the employee's behalf (CD-317) need another approver.
  const blockedByMe = waitingDates.some((d) => enteredByMe.includes(d));
  const canApprove = !!right && waiting.length > 0 && (dayMode || !blocked) && !blockedByMe;
  const canUnlock = admin && !!right;
  /** Days that need an entry or have hours: the phone's chips; none at all is "No entry needed". */
  const shown = w.days.filter((d) => d.required || dayTotal(d) > 0);

  // The rings (CD-573): changed since the day went back to the employee, and over the person's hour limit.
  const changed = changedCells(w, history);
  const over = overLimitCells(w);
  const marks = (row: ApiTimesheetRow, day: ApiTimesheetDay): CellMark | undefined => {
    const key = `${row.key}:${day.date}`;
    const cell = row.cells[day.date];
    const chg = changed.get(key);
    const isOver = over.has(key);
    if (!chg && !isOver && !cell?.minutes) return undefined;
    const lines = [
      chg ? `Changed on resubmit: was ${shortHours(chg.was, format)} h, now ${shortHours(chg.now, format)} h.` : '',
      isOver && row.limit ? `Over the ${shortHours(row.limit.limitMinutes, format)} h limit on ${codeOf(row)}.` : '',
      cell && cell.entries > 1 ? `${cell.entries} entries` : cell?.minutes ? statusText(day.status, firstName) : '',
    ];
    return { changed: !!chg, over: isOver, title: lines.filter(Boolean).join(' ') };
  };

  const hint = [
    right === 'override' ? 'Their manager approves this timesheet; your decision is recorded as an Admin override.' : null,
    !right ? 'You can see this week but not approve it.' : null,
  ].filter(Boolean);
  const day = picked && shown.some((d) => d.date === picked) ? picked : (waiting[0]?.date ?? shown[0]?.date ?? w.days[0]!.date);
  const strip = stripLines(oneDay ? w.days.filter((d) => d.date === day) : w.days, firstName, { label: dayLabel, long: longDay, when: at }, oneDay, (date) => resubmittedBy(history, date));
  /** The Approved tag's hover text (CD-573): "Approved by Dragan Popović on Mon 12 Oct, 09:30, at approval 8 of 8 h". */
  const tagTitle = (d: ApiTimesheetDay) =>
    d.status === 'approved' && d.approvedAt
      ? `Approved${d.approvedBy ? ` by ${d.approvedBy}` : ''} on ${at(d.approvedAt)}${d.approvedMinutes !== null && d.approvedExpectedMinutes !== null ? `, at approval ${shortHours(d.approvedMinutes + (d.holiday?.minutes ?? 0), format)} of ${shortHours(d.approvedExpectedMinutes + (d.holiday?.minutes ?? 0), format)} h` : ''}`
      : undefined;
  const approved = approvalLine(w.days, { label: dayLabel, when: at });

  // The other day headers keep the link's height, so the dates stay on one line.
  const anyUnlock = canUnlock && w.days.some((d) => d.status === 'approved');
  const unlockLink = (d: ApiTimesheetDay, phone = false) =>
    canUnlock && d.status === 'approved' ? (
      <button type="button" className="aw-unlock" data-testid="ap-unlock-day" data-date={d.date} onClick={() => setUnlocking(d.date)}>
        Unlock
      </button>
    ) : anyUnlock && !phone ? (
      <span className="aw-unlock-gap" aria-hidden="true" />
    ) : null;

  const approveButton = right && waiting.length > 0 && (
    <button
      key="approve"
      type="button"
      className="gs-btn primary"
      disabled={busy || !canApprove}
      title={canApprove ? undefined : blockedByMe ? 'Another approver must approve the days you entered' : 'Approve the week once every required day is submitted'}
      data-testid="ap-approve-week"
      onClick={() => void approve(w, waitingDates)}
    >
      {dayMode ? `Approve all waiting days (${waiting.length})` : 'Approve week'}
    </button>
  );
  const rejectButton = right && waiting.length > 0 && (
    <button key="reject" type="button" className="gs-btn" disabled={busy} data-testid="ap-reject-week" onClick={() => setRejecting(true)}>
      {dayMode ? 'Reject days' : 'Reject week'}
    </button>
  );
  // "Enter time on behalf" (CD-317, Admins): hidden 8 Dec (Aleksandar), comes back later. The API and
  // /timesheet?employee= stay; weeks already entered on behalf keep their tag and the disabled Approve.
  // const onBehalfButton = canUnlock && (
  //   <Link key="behalf" className="gs-btn aw-link-btn" to={paths.timesheet(w.weekStart, employee.id)} data-testid="ap-enter-on-behalf">
  //     Enter time on behalf
  //   </Link>
  // );
  const next = (
    <button type="button" className="gs-btn tsg-arrow" aria-label="Next week" data-testid="ap-next" onClick={() => go(addDays(w.weekStart, 7))} disabled={w.weekStart >= w.thisWeek}>
      {arrow('M9 6l6 6-6 6')}
    </button>
  );

  const phoneDay = w.days.find((d) => d.date === day)!;
  // The legend's keys present on screen: the whole week on a desktop, the picked day on a phone.
  const legendDays = oneDay ? [day] : w.days.map((d) => d.date);
  const legend = {
    changed: [...changed.keys()].some((k) => legendDays.some((d) => k.endsWith(`:${d}`))),
    over: [...over].some((k) => legendDays.some((d) => k.endsWith(`:${d}`))),
    note: w.rows.some((r) => legendDays.some((d) => r.cells[d]?.note && r.cells[d]!.entries <= 1)),
  };
  const phoneRows = w.rows.filter((r) => (r.cells[day]?.minutes ?? 0) > 0 || r.cells[day]?.note);
  const noteRow = note ? w.rows.find((r) => r.key === note.key) : undefined;
  const noteDay = note ? w.days.find((d) => d.date === note.date) : undefined;

  return (
    <Screen title="Approvals">
      <div className={'tsg-page aw-page' + (oneDay ? ' one-day' : '')}>
        <nav aria-label="Breadcrumb" className="cp-crumb tsg-crumb">
          <Link to={paths.approvals(w.weekStart)}>Approvals</Link>
          <span aria-hidden="true">/</span>
          <span className="cp-crumb-here aw-crumb-here">{employee.name}</span>
        </nav>
        <div className="tsg-toolbar">
          <span className="tsg-wk">
            <button type="button" className="gs-btn tsg-arrow" aria-label="Previous week" data-testid="ap-prev" onClick={() => go(addDays(w.weekStart, -7))}>
              {arrow('M15 6l-6 6 6 6')}
            </button>
            {!oneDay && next}
            <b className="tsg-week-label" data-testid="ap-week-label">
              {oneDay ? w.label.replace(/ \d{4}$/, '') : w.label}
            </b>
            {oneDay && next}
          </span>
          <Tag tone={WEEK_TONE[w.status]} testId="ap-week-status">
            {w.statusLabel}
          </Tag>
          {w.late && (
            <Tag tone="red" testId="ap-late">
              Late
            </Tag>
          )}
          {w.autoSubmitted && <Tag tone="grey">Auto-submitted</Tag>}
          {w.onBehalf && (
            <Tag tone="grey" testId="ap-on-behalf">
              Entered on behalf
            </Tag>
          )}
          {!oneDay && (
            <>
              {(rejectButton || approveButton) && (
                <span className="aw-actions">
                  {/* {onBehalfButton} hidden 8 Dec (Aleksandar), comes back later */}
                  {rejectButton}
                  {approveButton}
                </span>
              )}
            </>
          )}
        </div>
        {(hint.length > 0 || enteredByMe.length > 0) && (
          <div className="tsg-hint" data-testid="ap-hint">
            {hint.join(' ')}
            {enteredByMe.length > 0 && (
              <span data-testid="ap-entered-by-me">
                {hint.length ? ' ' : ''}You entered {enteredByMe.length === 1 ? 'a day' : `${enteredByMe.length} days`} of this week on behalf of {firstName}; another approver must approve {enteredByMe.length === 1 ? 'it' : 'them'}.
              </span>
            )}
          </div>
        )}
        {shown.length === 0 ? (
          <Empty title="No entry needed" text="No working day in this week falls inside the employment, and no hours were entered." />
        ) : (
          <>
            {oneDay && <DayChips week={{ days: shown, settings: w.settings }} picked={day} onPick={(date) => {
                  setPicked(date);
                  setTapped(null);
                }} readOnly />}
            {strip.length > 0 && (
              <div className="tsg-strip aw-strip" data-testid="ap-strip">
                {strip.map((l) => (
                  <span key={l.dates.join()} data-testid="ap-strip-line" data-dates={l.dates.join(' ')}>
                    <b>{l.head}:</b> <span className="tsg-strip-comment">{l.comment}</span>
                    {l.after && ` ${l.after}`}
                  </span>
                ))}
              </div>
            )}
            {oneDay ? (
              <section className="gs-glass tsg-card tsg-day-card" aria-label={longDay(day)} data-testid="ap-day-card">
                <div className="tsg-day-head">
                  <h2>{longDay(day)}</h2>
                  {/* As the Total row counts: a holiday's hours on both sides (dayTotal, dayExpected). */}
                  <span data-testid="ap-day-hours" title={dayExpected(phoneDay) ? `${shortHours(dayTotal(phoneDay), format)} of ${shortHours(dayExpected(phoneDay), format)} h expected` : undefined}>
                    {shortHours(dayTotal(phoneDay), format)}
                    {dayExpected(phoneDay) ? ` of ${shortHours(dayExpected(phoneDay), format)}` : ''} h
                  </span>
                  {unlockLink(phoneDay, true)}
                </div>
                <div data-testid="ap-grid">
                  {phoneRows.map((row) => {
                    const mark = marks(row, phoneDay);
                    const ringed = !!(mark?.changed || mark?.over);
                    const toggle = () => setTapped((t) => (t === row.key ? null : row.key));
                    return (
                      <div className="tsg-day-row" key={row.key} data-testid="ts-row" data-row={row.id}>
                        <span className="tsg-lab">
                          <b>{rowLabel(row)}</b>
                          <span className="tsg-sub">{readOnlySubLine(row, format)}</span>
                          {ringed && tapped === row.key && (
                            <span className="tsg-sub aw-why" data-testid="ap-cell-why">
                              {mark!.title}
                            </span>
                          )}
                        </span>
                        <span
                          className={'aw-cell' + (ringed ? ' tap' : '')}
                          role={ringed ? 'button' : undefined}
                          tabIndex={ringed ? 0 : undefined}
                          aria-expanded={ringed ? tapped === row.key : undefined}
                          data-testid={ringed ? 'ap-cell-tap' : undefined}
                          onClick={ringed ? (e) => !(e.target as HTMLElement).closest('.tsg-dots') && toggle() : undefined}
                          onKeyDown={ringed ? (e) => (e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement).closest('.tsg-dots') && (e.preventDefault(), toggle()) : undefined}
                        >
                          <TimeCell key={day} row={row} day={phoneDay} cell={row.cells[day] ?? EMPTY_CELL} format={format} r={0} c={0} readOnly mark={mark} onNote={(anchor) => setNote({ key: row.key, date: day, anchor })} />
                        </span>
                      </div>
                    );
                  })}
                  {phoneDay.absence && <AutoRow label={phoneDay.absence.label} sub="From Time off" value={shortHours(phoneDay.absence.minutes, format)} />}
                  {phoneDay.holiday && <AutoRow label={`Public holiday, ${phoneDay.holiday.name}`} sub="From the holiday calendar" value={shortHours(phoneDay.holiday.minutes, format)} />}
                  {phoneDay.pendingAbsence && <AutoRow label={phoneDay.pendingAbsence} sub="No hours until it is approved" value="pending" />}
                  {!phoneRows.length && !phoneDay.absence && !phoneDay.holiday && <p className="tsg-help aw-none">No hours entered.</p>}
                </div>
                {note && noteRow && noteDay && (
                  <NotePopover key={`${note.key}:${note.date}`} row={noteRow} day={noteDay} cell={noteRow.cells[note.date] ?? EMPTY_CELL} format={format} anchor={note.anchor} readOnly onClose={() => setNote(null)} />
                )}
              </section>
            ) : (
              <div className="aw-grid" data-testid="ap-grid">
                <Grid week={w} readOnly marks={marks} dayExtra={(d) => unlockLink(d)} tagTitle={tagTitle} />
              </div>
            )}
            {/* Only the keys this week shows (Marko's pre-review), none at all when nothing is marked. */}
            {(legend.changed || legend.over || legend.note) && (
              <p className="tsg-help aw-legend" data-testid="ap-legend">
                {legend.changed && (
                  <span data-key="changed">
                    <i className="aw-key chg" aria-hidden="true" />
                    {oneDay ? 'Changed on resubmit, tap for the old hours' : 'Changed on resubmit, hover for the old hours'}
                  </span>
                )}
                {legend.over && (
                  <span data-key="over">
                    <i className="aw-key over" aria-hidden="true" />
                    Over the person's hour limit
                  </span>
                )}
                {legend.note && (
                  <span data-key="note">
                    <i className="aw-key dots" aria-hidden="true">
                      {dotsIcon}
                    </i>
                    {oneDay ? 'Has a note, tap ⋮ to read it' : 'Has a note, hover or click to read it'}
                  </span>
                )}
              </p>
            )}
            {approved && (
              <p className="tsg-help" data-testid="ap-approved-line">
                {approved}
                {canUnlock ? ` Admins can unlock a day: it goes back to ${firstName} as Rejected.` : ''}
              </p>
            )}
            {w.days.some((d) => d.flags.length) && (
              <div className="tsg-flags">
                {w.days
                  .filter((d) => d.flags.length)
                  .map((d) => (
                    <span key={d.date} data-testid="ap-absence-flag" data-date={d.date}>
                      {dayLabel(d.date)}: {d.flags.join(', ')}
                    </span>
                  ))}
              </div>
            )}
            {oneDay && (approveButton || rejectButton) && (
              <div className="tsg-phone-actions">
                {approveButton}
                {rejectButton}
                {/* {onBehalfButton} hidden 8 Dec (Aleksandar), comes back later */}
              </div>
            )}
          </>
        )}
      </div>
      {unlocking && <UnlockDialog date={unlocking} firstName={firstName} onClose={() => setUnlocking(null)} onUnlock={(reason) => unlock(w, unlocking, reason)} />}
      {rejecting && (
        <RejectDialog
          weekNumber={w.weekNumber}
          waiting={waiting.map((d) => ({ date: d.date, minutes: dayTotal(d) }))}
          dayMode={dayMode}
          firstName={firstName}
          format={format}
          onClose={() => setRejecting(false)}
          onReject={(comment, dates) => reject(w, comment, dates)}
        />
      )}
      <TimesheetConfirmHost />
    </Screen>
  );
}

/** A time off, holiday or pending row on the phone's day card: locked, no note. */
function AutoRow({ label, sub, value }: { label: string; sub: string; value: string }) {
  return (
    <div className="tsg-day-row">
      <span className="tsg-lab">
        <b>{label}</b>
        <span className="tsg-sub">{sub}</span>
      </span>
      <span className="tsg-cw">
        <span className="tsg-c locked">{value}</span>
      </span>
    </div>
  );
}

