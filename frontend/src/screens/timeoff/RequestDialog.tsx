import { useEffect, useRef, useState } from 'react';
import { DateRangePicker } from '../../components/DateRangePicker';
import { Icon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { Chevron } from '../../components/ui';
import { type ApiRequestPreview, type ApiSickLeave, type ApiTimeOffReason, type ApiTimeOffRequest, type ReasonKind, type TimeOffType, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { fold, foldIncludes } from '../../store/search';
import { useStore } from '../../store/store';
import { dayLabel, days, readableDates, type TakenSpan, takenReason, takenSpan, workingDays } from '../../store/timeOffRows';
import { Dropdown, Modal, useEscape } from '../settings/parts';
import { requestTypeName, sickStatus, useTimeOffNames } from './parts';

const todayMonth = () => new Date().toISOString().slice(0, 7);

/** One entry of the flat Request type list: Vacation, Sick leave, a paid type, Unpaid leave, an unpaid type. */
type TypePick = 'vacation' | 'sick' | 'unpaid' | `paid:${string}` | `other:${string}`;

/** What the API calls a picked request type (sick leave has its own call). */
function asRequest(v: TypePick): { type: TimeOffType; reasonId: string | null } | null {
  if (v === 'vacation') return { type: 'vacation', reasonId: null };
  if (v === 'unpaid') return { type: 'unpaid_leave', reasonId: null };
  if (v.startsWith('paid:')) return { type: 'paid_leave', reasonId: v.slice(5) };
  if (v.startsWith('other:')) return { type: 'other_absence', reasonId: v.slice(6) };
  return null;
}

/** The workspace's active request types of one kind, in their order. */
function useReasons(kind: ReasonKind, enabled: boolean): ApiTimeOffReason[] {
  const { data } = useProjectsRead<ApiTimeOffReason[]>(enabled, () => timeOffApi.reasons.list(kind), `timeoff:reasons:${kind}`, 'timeOffRev');
  return (data ?? []).filter((r) => r.active).sort((a, b) => a.position - b.position);
}

/**
 * New request (CD-576, boards TO-New, TO-New-Types, TO-New-Paid, TO-New-Sick; CD-165 and CD-350 before):
 * one dialog for every leave. One flat Request type list (Vacation, Sick leave, the paid time off types
 * with "up to n days", Unpaid leave and the other unpaid types, by the workspace's names), then the
 * dates with the live preview (the working days, the vacation balance, who approves), or for sick leave
 * the first day with "The last day isn't known yet"; an optional note; Send request.
 *
 * With `employees` it is Approvals' "Request for an employee" (CD-577): Employee comes first, nothing
 * picked; Admins pick anyone and every type, managers their direct reports and Sick leave only.
 * `onClose(true)` after something was sent. `sickOnly` is the Person page's Report sick leave (CD-589): the one
 * type, for the person whose page it is, titled "Report sick leave".
 */
export function RequestDialog({ employeeId, employees, admin, sickOnly: onlySick, onClose }: { employeeId: string; employees?: { id: string; fullName: string }[]; admin: boolean; sickOnly?: boolean; onClose: (saved?: boolean) => void }) {
  const { s, flash } = useStore();
  const names = useTimeOffNames();
  const forSomeone = !!employees;
  /** A manager records sick leave for a direct report; that is the one type the API lets them. */
  const sickOnly = !!onlySick || (forSomeone && !admin);
  const [employee, setEmployee] = useState(forSomeone ? '' : employeeId);
  const [pick, setPick] = useState<TypePick>(sickOnly ? 'sick' : 'vacation');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [openEnded, setOpenEnded] = useState(true);
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<ApiRequestPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The date field holds something that isn't a date: no preview, and nothing to send until it's fixed. */
  const [datesBad, setDatesBad] = useState(false);
  const paid = useReasons('paid_leave', !sickOnly);
  const unpaid = useReasons('other_absence', !sickOnly);
  const sick = pick === 'sick';
  const request = asRequest(pick);
  const forOther = !!employee && employee !== s.myEmployeeId;
  // The days the person already has (Aleksandar, 8 Dec): pending and approved requests and sick leave, this year and
  // next, so the calendar shows them taken before anyone sends a request over them. The API's overlap check stays.
  const taken = useProjectsRead<TakenSpan[]>(
    !!employee,
    async () => {
      const year = new Date().getFullYear();
      const [now, next, sickLeave] = await Promise.all([
        timeOffApi.requests.list({ employeeId: employee, year }),
        timeOffApi.requests.list({ employeeId: employee, year: year + 1 }),
        timeOffApi.sickLeave.list({ employeeId: employee }),
      ]);
      const requests = [...new Map([...now, ...next].map((r): [string, ApiTimeOffRequest] => [r.id, r])).values()];
      return [
        ...requests.map((r) => takenSpan({ name: requestTypeName(r, names), sick: false }, r.status, r.startDate, r.endDate)),
        ...sickLeave.map((r: ApiSickLeave) => takenSpan({ name: names.sickLeave, sick: true }, sickStatus(r.status), r.startDate, r.endDate)),
      ].filter((x): x is TakenSpan => x !== null);
    },
    `timeoff:taken:${employee}:${names.vacation}:${names.sickLeave}:${names.unpaidLeave}`,
    'timeOffRev',
  ).data;
  const takenFor = (sickOnly: boolean) => (taken?.length ? (day: string) => takenReason(taken, day, sickOnly) : undefined);

  const options: { value: TypePick; label: string }[] = sickOnly
    ? [{ value: 'sick', label: names.sickLeave }]
    : [
        { value: 'vacation', label: names.vacation },
        { value: 'sick', label: names.sickLeave },
        ...paid.map((r) => ({ value: `paid:${r.id}` as TypePick, label: r.maxDays !== null ? `${r.name}, up to ${days(r.maxDays)}` : r.name })),
        { value: 'unpaid', label: names.unpaidLeave },
        ...unpaid.map((r) => ({ value: `other:${r.id}` as TypePick, label: r.name })),
      ];
  const typeName = options.find((o) => o.value === pick)?.label.replace(/, up to .*$/, '') ?? '';

  // The live preview, a moment after the last change (requests only: sick leave has none).
  useEffect(() => {
    if (!request || !employee || !startDate || !endDate || endDate < startDate || datesBad) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      timeOffApi.requests
        .preview({ employeeId: employee, type: request.type, reasonId: request.reasonId, startDate, endDate })
        .then((p) => live && (setPreview(p), setPreviewError(null)))
        .catch((err) => live && (setPreview(null), setPreviewError(projectError(err))));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // `request` is rebuilt from `pick` on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee, pick, startDate, endDate, datesBad]);

  const choose = (v: TypePick) => {
    setPick(v);
    setProblem(null);
    // Between a request and sick leave the date field starts empty (review of #295): dates picked or typed for one
    // never carry over, unseen, to the other. Sick leave starts with "The last day isn't known yet" ticked.
    if ((v === 'sick') !== sick) {
      setStartDate('');
      setEndDate('');
      setDatesBad(false);
      if (v === 'sick') setOpenEnded(true);
    }
  };
  // One date field per mode (a request's range, sick leave's first day, sick leave's range): a mode change mounts a
  // fresh field, so nothing typed into the last one (or its error) stays behind.
  const dateMode = sick ? (openEnded ? 'sick-day' : 'sick-range') : 'range';

  const hasDates = !!startDate && (sick ? openEnded || !!endDate : !!endDate);
  const waiting = !!request && hasDates && !!employee && !preview && !previewError;
  const blocked = datesBad || (!!request && (!!preview?.refusal || !!preview?.shortfall || waiting));

  const submit = async () => {
    if (forSomeone && !employee) return setProblem('Pick the employee');
    if (!hasDates) return setProblem(sick ? 'Pick the first sick day' : 'Pick the dates');
    setBusy(true);
    setProblem(null);
    try {
      if (request) {
        const saved = await timeOffApi.requests.create({ ...(forOther || forSomeone ? { employeeId: employee } : {}), type: request.type, reasonId: request.reasonId, startDate, endDate, note: note.trim() || null });
        flash(saved.status === 'approved' ? `Approved: ${workingDays(saved.workingDays)} of ${typeName.toLowerCase()}` : `Request sent: ${workingDays(saved.workingDays)}`);
      } else {
        await timeOffApi.sickLeave.create({ ...(forOther ? { employeeId: employee } : {}), startDate, endDate: openEnded ? null : endDate, ...(note.trim() ? { note: note.trim() } : {}) });
        flash('Sick leave reported');
      }
      onClose(true);
    } catch (err) {
      setProblem(readableDates(projectError(err)));
      setBusy(false);
    }
  };

  return (
    <Modal title={onlySick ? `Report ${names.sickLeave.toLocaleLowerCase()}` : 'New request'} desc={sick ? undefined : 'Whole working days. Weekends and public holidays are not counted.'} onClose={() => !busy && onClose()} testId="request-dialog">
      <div className="tog-form">
        {employees && (
          <div className="gs-label">
            <span>
              Employee<span className="gs-req">*</span>
            </span>
            <EmployeePick value={employee} people={employees} onPick={setEmployee} />
          </div>
        )}
        {/* The Person page's Report sick leave has only the one type: its title says it (CD-589). */}
        {!onlySick && (
          <div className="gs-label">
            <span>Request type</span>
            <Dropdown label="Request type" value={pick} width="100%" testId="request-type" options={options} onChange={choose} />
          </div>
        )}
        {sick ? (
          <div className="gs-label">
            <span>{openEnded ? 'First sick day' : 'Sick days'}</span>
            <DateRangePicker
              key={dateMode}
              glass
              typeable
              single={openEnded}
              label={openEnded ? 'First sick day' : 'Sick days'}
              value={startDate ? { from: startDate, to: openEnded || !endDate ? startDate : endDate } : null}
              month={(startDate || todayMonth()).slice(0, 7)}
              placeholder={openEnded ? 'dd.mm.yyyy' : 'Pick the first and last day'}
              onChange={(range) => {
                setStartDate(range.from);
                setEndDate(openEnded ? '' : range.to);
              }}
              onClear={() => {
                setStartDate('');
                setEndDate('');
              }}
              onBad={setDatesBad}
              disabledDates={takenFor(true)}
              disabledMessage="Some of these days are already requested"
              testId="sick-dates"
            />
            <label className="tog-check">
              <input
                type="checkbox"
                checked={openEnded}
                onChange={(e) => {
                  setOpenEnded(e.target.checked);
                  setEndDate(e.target.checked ? '' : startDate);
                }}
                data-testid="sick-open-ended"
              />
              The last day isn't known yet
            </label>
            <span className="gs-sub">Approved time off on these days is interrupted and the days go back to the balance. The manager and the Admins are told.</span>
          </div>
        ) : (
          <div className="gs-label">
            <span>Dates</span>
            {/* One field for the first and last day (CD-350): typed as "09.11.2026 – 13.11.2026", or two clicks; one day clicked twice is a single day. */}
            <DateRangePicker
              key={dateMode}
              glass
              typeable
              label="Dates"
              value={startDate && endDate ? { from: startDate, to: endDate } : null}
              month={(startDate || todayMonth()).slice(0, 7)}
              placeholder="Pick the first and last day"
              onChange={(range) => {
                setStartDate(range.from);
                setEndDate(range.to);
                setProblem(null);
              }}
              onClear={() => {
                setStartDate('');
                setEndDate('');
              }}
              onBad={setDatesBad}
              disabledDates={takenFor(false)}
              disabledMessage="Some of these days are already requested"
              testId="request-dates"
            />
          </div>
        )}
        {request && <Preview preview={preview} error={previewError} vacation={request.type === 'vacation'} forOther={forOther} vacationName={names.vacation} />}
        <label className="gs-label">
          <span>Note to the approver</span>
          <textarea className="gs-input" rows={2} maxLength={500} value={note} placeholder="Optional" onChange={(e) => setNote(e.target.value)} data-testid="request-note" />
        </label>
        {problem && (
          <span className="gs-error" role="alert" data-testid="request-problem">
            {problem}
          </span>
        )}
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={() => onClose()}>
          Back
        </button>
        <button type="button" className="gs-btn primary" disabled={busy || blocked} onClick={() => void submit()} data-testid="request-submit">
          {busy ? 'Sending…' : onlySick ? 'Report' : preview?.autoApproved ? 'Take time off' : 'Send request'}
        </button>
      </div>
    </Modal>
  );
}

/** The Employee field of "Request for an employee" (CD-577): a glass select with a search, nothing picked when it opens. */
function EmployeePick({ value, people, onPick }: { value: string; people: { id: string; fullName: string }[]; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  const query = fold(q.trim());
  // By full name, A to Z in Serbian order (Đ after D, Š after S), as the person is written (CD-577 review).
  const sorted = [...people].sort((a, b) => a.fullName.localeCompare(b.fullName, 'sr'));
  const shown = query ? sorted.filter((p) => foldIncludes(p.fullName, query)) : sorted;
  const current = people.find((p) => p.id === value);
  const close = () => {
    setOpen(false);
    setQ('');
  };
  // While the list is open it is the top of the glass Escape stack: Escape closes it, not the dialog.
  useEscape(open, () => {
    close();
    ref.current?.focus();
  });
  return (
    <div className="gs-dd" style={{ width: '100%' }}>
      <button ref={ref} type="button" className="gs-ddb" style={{ width: '100%' }} data-testid="request-employee" data-value={value} aria-haspopup="dialog" aria-expanded={open} aria-label={`Employee: ${current?.fullName ?? 'not set'}`} onClick={() => (open ? close() : setOpen(true))}>
        <span className={'v' + (current ? '' : ' gs-placeholder')}>{current?.fullName ?? 'Pick the employee'}</span>
        <Chevron />
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop tog-person-pop" label="Pick the employee" testId="request-employee-pop">
          {/* As wide as the field (the list is 320 px otherwise); 12 px is the list's padding. */}
          <div className="tog-person-list" style={{ width: Math.max(220, (ref.current?.offsetWidth ?? 332) - 12) }}>
            <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" data-testid="request-employee-search" autoFocus />
            <div className="nd-list">
              {shown.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={'gs-opt' + (p.id === value ? ' on' : '')}
                  data-testid="request-employee-option"
                  data-value={p.id}
                  aria-current={p.id === value}
                  onClick={() => {
                    onPick(p.id);
                    close();
                  }}
                >
                  <span>{p.fullName}</span>
                  <span className="ok">
                    <Icon name="check" size={12} />
                  </span>
                </button>
              ))}
              {!shown.length && <span className="nd-none">{query ? `Nobody matches “${q.trim()}”.` : 'Nobody to pick.'}</span>}
            </div>
          </div>
        </Popover>
      )}
    </div>
  );
}

/**
 * The preview box (soft teal): "4 working days (excludes 11 Nov Armistice Day)", the vacation days
 * available now and after, a refusal or shortfall in red, the API's warnings, and who approves.
 */
function Preview({ preview, error, vacation, forOther, vacationName }: { preview: ApiRequestPreview | null; error: string | null; vacation: boolean; forOther: boolean; vacationName: string }) {
  if (error)
    return (
      <div className="tog-preview" data-testid="request-preview">
        <span className="gs-error" data-testid="request-refusal">
          {readableDates(error)}
        </span>
      </div>
    );
  if (!preview)
    return (
      <div className="tog-preview">
        <span className="tog-sub">Pick the dates to see the working days.</span>
      </div>
    );
  const excluded = preview.excluded.length ? ` (excludes ${preview.excluded.map((x) => `${dayLabel(x.date).replace(/ \d{4}$/, '')} ${x.name.replace(/\s*\(.*\)$/, '')}`).join(', ')})` : '';
  const whose = forOther ? 'The request' : 'Your request';
  const approver = preview.autoApproved
    ? forOther
      ? 'Approved automatically: they are the CEO'
      : "Approved automatically: you're the CEO"
    : preview.approver
      ? preview.approver.kind === 'self'
        ? forOther
          ? 'They approve it themselves (no other Admin)'
          : 'You approve it yourself (no other Admin)'
        : preview.approver.kind === 'admins' || !preview.approver.approvers.length
          ? `${whose} goes to the Admins`
          : `${whose} goes to ${preview.approver.approvers.map((a) => a.fullName).join(', ')}`
      : null;
  return (
    <div className="tog-preview" data-testid="request-preview">
      <b>
        {workingDays(preview.workingDays)}
        {excluded}
      </b>
      {preview.balance && (
        <span className="tog-sub" data-testid="request-balance">
          {vacationName} days available: {preview.balance.before.available} now, {preview.balance.after.available} after this request
          {preview.balance.pools.length > 1 ? ` (${preview.balance.pools.map((p) => `${p.days} from ${p.poolYear}`).join(', ')})` : ''}
        </span>
      )}
      {preview.refusal && (
        <span className="gs-error" data-testid="request-refusal">
          {readableDates(preview.refusal.message)}
        </span>
      )}
      {preview.shortfall && !preview.refusal && (
        <span className="gs-error" data-testid="request-shortfall">
          {forOther ? 'They have' : 'You have'} {days(preview.shortfall.available)} available; this request needs {preview.shortfall.needed}.
        </span>
      )}
      {preview.warnings.map((w) => (
        <span key={w} className="tog-sub tog-warn">
          {readableDates(w)}
        </span>
      ))}
      {vacation && !preview.refusal && !preview.shortfall && !preview.autoApproved && <span className="tog-sub">{forOther ? 'The decision is issued when the manager approves.' : 'The decision is issued when your manager approves.'}</span>}
      {approver && <span className="tog-sub">{approver}</span>}
    </div>
  );
}
