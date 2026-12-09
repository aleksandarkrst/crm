import { useState } from 'react';
import { type ApiBalance, type ApiSickLeave, type ApiTimeOffReason, type ApiTimeOffRequest, timeOffApi, type TimeOffType } from '../../lib/timeOffApi';
import { useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { myTimeOffState } from '../../store/timeOffTabs';
import { datePieces, dayLabel, days, newestFirst, workingDays } from '../../store/timeOffRows';
import type { MenuItem } from '../settings/parts';
import { readBalance } from './BalanceCard';
import { CancelLeaveDialog } from './CancelLeaveDialog';
import { downloadDecision } from './Decisions';
import { type DetailsItem, DetailsModal } from './DetailsModal';
import { periodLabel, requestTypeName, RowDots, sickPeriodLabel, sickStatus, StatusTag, type TimeOffStatus, useTimeOffNames, ValueChip } from './parts';
import { SetEndDialog } from './SetEndDialog';
import { ShortenDialog } from './ShortenDialog';
import { WithdrawDialog } from './WithdrawDialog';

/** Today on the workspace's clock (yyyy-mm-dd). */
function todayIn(timeZone: string | undefined): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

interface Usage {
  used: number;
  scheduled: number;
  pending: number;
}

/** Days per type in `year`: approved days up to today (used) and after (scheduled), and days waiting for a decision. */
function usageOf(requests: readonly ApiTimeOffRequest[], year: number, today: string): Record<TimeOffType, Usage> {
  const out = { vacation: { used: 0, scheduled: 0, pending: 0 }, paid_leave: { used: 0, scheduled: 0, pending: 0 }, unpaid_leave: { used: 0, scheduled: 0, pending: 0 }, other_absence: { used: 0, scheduled: 0, pending: 0 } };
  for (const r of requests) {
    if (r.status !== 'approved' && r.status !== 'pending') continue;
    for (const d of r.days) {
      if (d.state !== 'counted' || !d.date.startsWith(String(year))) continue;
      const u = out[r.type];
      if (r.status === 'pending') u.pending += 1;
      else if (d.date <= today) u.used += 1;
      else u.scheduled += 1;
    }
  }
  return out;
}

/** One kind of leave: the caps label, the big figure with its unit, then its lines (12.5 px). */
function Tile({ title, figure, unit, lines, testId }: { title: string; figure: number; unit: string; lines: (string | null | false)[]; testId: string }) {
  return (
    <section className="gs-glass tog-tile" data-testid={testId}>
      <span className="tog-tile-cap">{title}</span>
      <span className="tog-tile-fig">
        <b>{figure}</b>
        <span className="tog-sub">{unit}</span>
      </span>
      {lines.filter(Boolean).map((l) => (
        <span key={l as string} className="tog-sub">
          {l}
        </span>
      ))}
    </section>
  );
}

/** One row of the Requests table: a time off request or a sick leave record. */
type Row = { id: string; start: string; kind: 'request'; request: ApiTimeOffRequest } | { id: string; start: string; kind: 'sick'; sick: ApiSickLeave };

/**
 * My time off (CD-576, boards TO-My, TO-My-Empty, TO-My-Phone; CD-350 before): the Year chip and New
 * request in one row, four tiles (Vacation, Paid time off, Unpaid time off, Sick leave), then one
 * Requests table holding the year's requests and sick leave records, newest first, each with its tag
 * and a plain ⋯: Details, Download PDF, Set end date, Shorten leave, Withdraw, Cancel leave as they
 * apply. "Report sick leave" and "Confirm receipt" are gone from this page (decided 6 Dec): sick leave is
 * a type in New request, and the decision's receipt API stays unused (`DecisionLine`, `ReportSickButton`
 * are kept for the pages that still show them).
 */
export function MyTimeOff({ employeeId, year, onYear, onNew }: { employeeId: string | null | undefined; year: string | null; onYear: (y: string | null) => void; onNew: () => void }) {
  const { s, flash } = useStore();
  const names = useTimeOffNames();
  const y = year && /^\d{4}$/.test(year) ? Number(year) : undefined;
  // Wrapped, so "not read yet" (null) and "no balance" (`balance: null`, a 403 or 404) stay apart (CD-587).
  const { data: read, error } = useProjectsRead<{ balance: ApiBalance | null }>(
    !!employeeId,
    async () => ({ balance: await readBalance(employeeId ?? '', y) }),
    `timeoff:my-balance:${employeeId ?? ''}:${y ?? ''}`,
    'timeOffRev',
  );
  const data = read?.balance ?? null;
  const shownYear = y ?? data?.currentYear;
  // Kept with the year it was read for, so another year's rows never show while the picked one loads.
  const { data: yearRequests, reload: reloadRequests } = useProjectsRead<{ year: number | undefined; list: ApiTimeOffRequest[] }>(
    !!employeeId && !!shownYear,
    async () => ({ year: shownYear, list: await timeOffApi.requests.list({ employeeId: employeeId ?? undefined, year: shownYear }) }),
    `timeoff:requests:${employeeId ?? ''}:${shownYear ?? ''}`,
    'timeOffRev',
  );
  const { data: sick, reload: reloadSick } = useProjectsRead<ApiSickLeave[]>(!!employeeId, () => timeOffApi.sickLeave.list({ employeeId: employeeId ?? undefined }), `timeoff:sick:${employeeId ?? ''}`, 'timeOffRev');
  const { data: reasons } = useProjectsRead<ApiTimeOffReason[]>(!!employeeId, () => timeOffApi.reasons.list('paid_leave'), 'timeoff:reasons:paid_leave', 'timeOffRev');
  const [details, setDetails] = useState<DetailsItem | null>(null);
  const [withdrawing, setWithdrawing] = useState<ApiTimeOffRequest | null>(null);
  const [cancelling, setCancelling] = useState<ApiTimeOffRequest | null>(null);
  const [shortening, setShortening] = useState<ApiTimeOffRequest | null>(null);
  const [ending, setEnding] = useState<ApiSickLeave | null>(null);

  const state = myTimeOffState(employeeId, read, error);
  if (state === 'no-record')
    return (
      <p className="tog-help" data-testid="timeoff-no-record">
        You have no employee record in this workspace, so there is no time off.
      </p>
    );
  if (state === 'error')
    return (
      <div className="gs-glass tog-card tog-problem">
        <h2>Your time off could not be loaded</h2>
        <p>{error}</p>
      </div>
    );
  if (state === 'loading' || !employeeId || !data)
    return (
      <p className="tog-help" data-testid="timeoff-loading">
        Loading
      </p>
    );

  const years = Array.from(new Set([...data.years, data.currentYear])).sort((a, b) => b - a);
  const wantedYear = y ?? data.currentYear;
  const bar = (
    <div className="tog-bar">
      <ValueChip id="year" label="Year" value={String(wantedYear)} options={years.map((yr) => ({ value: String(yr), label: String(yr) }))} onPick={(v) => onYear(!v || Number(v) === data.currentYear ? null : v)} />
      <span className="tog-bar-spacer" />
      <button type="button" className="gs-btn primary tog-new" onClick={onNew} data-testid="request-new">
        New request
      </button>
    </div>
  );
  const requests = yearRequests?.year === wantedYear ? yearRequests.list : null;
  // Another year was picked: its tiles and rows show once they are read, not the year before's (CD-576 review).
  if (data.year !== wantedYear || !requests || !sick)
    return (
      <div className="tog-page tog-my" data-testid="my-timeoff">
        {bar}
        <p className="tog-help" data-testid="timeoff-loading">
          Loading
        </p>
      </div>
    );

  const today = todayIn(s.workspace?.timezone);
  const usage = usageOf(requests, data.year, today);
  const f = data.figures;
  // Rejected and cancelled sick leave count nowhere (CD-577's rejected state too).
  const counts = (r: ApiSickLeave) => r.status !== 'cancelled' && (r.status as string) !== 'rejected';
  const sickOfYear = sick.filter((r) => r.startDate.startsWith(String(data.year)));
  const sickThisYear = sickOfYear.filter(counts);
  const sickDays = sickThisYear.reduce((a, r) => a + r.workingDays, 0);
  // Only one that started in the year shown, whose days the tile counts (CD-576 review).
  const openSick = sickThisYear.find((r) => !r.endDate);
  const limited = (reasons ?? []).filter((r) => r.active && r.maxDays !== null).sort((a, b) => a.position - b.position);
  const unpaid = { used: usage.unpaid_leave.used + usage.other_absence.used, scheduled: usage.unpaid_leave.scheduled + usage.other_absence.scheduled, pending: usage.unpaid_leave.pending + usage.other_absence.pending };
  const reloadAll = () => {
    void reloadRequests();
    void reloadSick();
  };
  const closed = (setter: (v: null) => void) => (done?: boolean) => {
    setter(null);
    if (done) reloadAll();
  };

  const rows: Row[] = newestFirst<Row>([
    ...requests.map((r): Row => ({ id: r.id, start: r.startDate, kind: 'request', request: r })),
    ...sickOfYear.map((r): Row => ({ id: r.id, start: r.startDate, kind: 'sick', sick: r })),
  ]);

  /** The row's type name, dates, the line under the name, its status and its ⋯ items. */
  const describe = (row: Row): { name: string; dates: string; days: number; sub: string | null; status: TimeOffStatus; items: MenuItem[] } => {
    if (row.kind === 'sick') {
      const r = row.sick;
      return {
        name: names.sickLeave,
        dates: sickPeriodLabel(r),
        days: r.workingDays,
        sub: r.note,
        status: sickStatus(r.status),
        items: [
          { label: 'Details', onClick: () => setDetails({ kind: 'sick', sick: r }), testId: 'request-details' },
          ...(r.canSetEnd && !r.endDate ? [{ label: 'Set end date', onClick: () => setEnding(r), testId: 'sick-end' }] : []),
        ],
      };
    }
    const r = row.request;
    const d = r.decision;
    return {
      name: requestTypeName(r, names),
      dates: periodLabel(r),
      days: r.workingDays,
      sub: d ? `Decision ${d.number}${d.version > 1 ? `, version ${d.version}` : ''}` : r.note,
      status: r.status,
      items: [
        { label: 'Details', onClick: () => setDetails({ kind: 'request', request: r }), testId: 'request-details' },
        ...(d?.status === 'ready' ? [{ label: 'Download PDF', onClick: () => void downloadDecision(d).then((e) => e && flash(e, 6000, true)), testId: 'decision-download' }] : []),
        ...(r.canShorten ? [{ label: 'Shorten leave', onClick: () => setShortening(r), testId: 'request-shorten' }] : []),
        ...(r.canWithdraw ? [{ label: 'Withdraw', onClick: () => setWithdrawing(r), danger: true, testId: 'request-withdraw' }] : []),
        ...(r.canCancel ? [{ label: 'Cancel leave', onClick: () => setCancelling(r), danger: true, testId: 'request-cancel' }] : []),
      ],
    };
  };

  return (
    <div className="tog-page tog-my" data-testid="my-timeoff">
      {bar}

      <div className="tog-tiles" data-testid="timeoff-policies">
        <Tile
          title={names.vacation}
          figure={f.remaining}
          // Of the days still usable this year: carried-over days that expired don't count (CD-350).
          unit={`${f.remaining === 1 ? 'day' : 'days'} left of ${f.total - f.expired}`}
          testId="policy-vacation"
          lines={[`Used ${days(f.used)}`, f.scheduled > 0 && `Booked ${days(f.scheduled)}`, f.pending > 0 && `Waiting for approval ${days(f.pending)}`, f.carryRemaining > 0 && `${days(f.carryRemaining)} carried over, use by ${dayLabel(f.carryExpiresOn)}`]}
        />
        <Tile
          title="Paid time off"
          figure={usage.paid_leave.used}
          unit={`${usage.paid_leave.used === 1 ? 'day' : 'days'} used`}
          testId="policy-paid_leave"
          lines={[
            usage.paid_leave.scheduled > 0 && `Booked ${days(usage.paid_leave.scheduled)}`,
            usage.paid_leave.pending > 0 && `Waiting for approval ${days(usage.paid_leave.pending)}`,
            limited.length > 0 ? `For a reason, e.g. ${limited.slice(0, 2).map((r) => `${r.name} up to ${days(r.maxDays!)}`).join(', ')}` : 'For a reason such as a wedding or a move',
          ]}
        />
        <Tile
          title="Unpaid time off"
          figure={unpaid.used}
          unit={`${unpaid.used === 1 ? 'day' : 'days'} used`}
          testId="policy-unpaid_leave"
          lines={[unpaid.scheduled > 0 && `Booked ${days(unpaid.scheduled)}`, unpaid.pending > 0 && `Waiting for approval ${days(unpaid.pending)}`, 'Agreed with your manager']}
        />
        <Tile
          title={names.sickLeave}
          figure={sickDays}
          unit={`working ${sickDays === 1 ? 'day' : 'days'} this year`}
          testId="policy-sick_leave"
          lines={[openSick ? `On sick leave since ${dayLabel(openSick.startDate)}` : sickThisYear.length ? `${sickThisYear.length} ${sickThisYear.length === 1 ? 'record' : 'records'}` : 'None this year', 'No allowance: report it when it happens']}
        />
      </div>

      <section className="gs-glass tog-card" data-testid="timeoff-history">
        <div className="tog-card-head">
          <h2>Requests</h2>
        </div>
        {rows.length === 0 ? (
          <p className="tog-card-empty" data-testid="requests-empty">
            No requests yet.
          </p>
        ) : (
          <div className="tog-scroll">
            <table className="tog-table tog-my-table" data-testid="requests">
              <thead>
                <tr>
                  <th>Request type</th>
                  <th>Dates</th>
                  <th className="num">Working days</th>
                  <th>Status</th>
                  <th className="end">
                    <span className="tog-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const d = describe(row);
                  return (
                    <tr key={`${row.kind}:${row.id}`} data-testid="request-row" data-status={d.status} data-kind={row.kind} data-id={row.id}>
                      <td className="tog-my-type">
                        <span className="tog-cell2">
                          <b>{d.name}</b>
                          <span className="tog-sub tog-phone-only">
                            {d.dates}, {workingDays(d.days)}
                          </span>
                          {d.sub && (
                            <span className="tog-sub" title={d.sub}>
                              {d.sub}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="tog-my-dates">
                        {datePieces(d.dates).map((p, i) => (
                          <span key={i}>
                            {i > 0 && ' '}
                            <span className="tog-nowrap">{p}</span>
                          </span>
                        ))}
                      </td>
                      <td className="num tog-my-days">{d.days}</td>
                      <td className="tog-my-status">
                        <StatusTag status={d.status} />
                      </td>
                      <td className="end tog-my-menu">
                        <RowDots label={`Actions for ${d.name}, ${d.dates}`} items={d.items} testId="request-menu" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {details && <DetailsModal item={details} onClose={() => setDetails(null)} />}
      {withdrawing && <WithdrawDialog request={withdrawing} onClose={closed(setWithdrawing)} />}
      {cancelling && <CancelLeaveDialog request={cancelling} onClose={closed(setCancelling)} />}
      {shortening && <ShortenDialog request={shortening} onClose={closed(setShortening)} />}
      {ending && <SetEndDialog record={ending} onClose={closed(setEnding)} />}
    </div>
  );
}
