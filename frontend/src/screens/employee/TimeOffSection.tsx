import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../../lib/api';
import { paths } from '../../lib/paths';
import { type ApiBalance, type ApiEntitlement, type ApiTimeOffPolicy, type ApiTimeOffProfile, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { editValues, isEmptyPlan, planEdit, saveEdit, type YearValues } from '../../store/timeOffEdit';
import { Dropdown, Modal } from '../settings/parts';
import { AdjustBalanceDialog } from '../timeoff/AdjustBalanceDialog';
import { useBalance } from '../timeoff/BalanceCard';
import { Card, dateLabel, Row, Val } from './parts';

const days = (n: number) => `${n} ${Math.abs(n) === 1 ? 'day' : 'days'}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/**
 * The Person page's Time off card (CD-163, spec 5.3, 5.4; glass since CD-589, board HRM-Person): the
 * policy and prior work experience, and this year's balance as figures (CD-164). Shown to the employee,
 * their managers and Admins (the API decides: a 403 hides the card). Admins change the policy, the prior
 * experience and the individual days of this year or next year in Edit, and adjust the balance, each in a
 * glass dialog. No "Vacation days <year>" rows (Aleksandar, 15 Dec: the balance figures already show the
 * year); Recalculate is on Time off → Balances, for the selected people and year.
 */
export function TimeOffSection({ id }: { id: string }) {
  const { s } = useStore();
  const { data, error, set } = useProjectsRead<ApiTimeOffProfile | null>(
    true,
    () => timeOffApi.profile(id).catch((err) => (err instanceof ApiError && (err.status === 403 || err.status === 404) ? null : Promise.reject(err))),
    `timeoff:profile:${id}`,
    'timeOffRev',
  );
  const [editing, setEditing] = useState(false);
  if (data === null && !error) return null;
  // Your own history is on My time off; someone else's on Time off's Balances.
  const history = id === s.myEmployeeId ? paths.timeOff() : paths.timeOffBalances();
  return (
    <Card
      title="Time off"
      testId="employee-timeoff"
      aside={
        <span className="emr-aside">
          {data?.canEdit && (
            <button type="button" className="emr-plain" onClick={() => setEditing(true)} data-testid="timeoff-edit">
              Edit
            </button>
          )}
          <Link className="emr-link" to={history}>
            Balance history and other years
          </Link>
        </span>
      }
    >
      {error && (
        <p className="emr-cnote" role="alert">
          Time off could not be loaded. {error}
        </p>
      )}
      {data && <ProfileView profile={data} />}
      {data && editing && (
        <ProfileDialog
          profile={data}
          onSaved={set}
          onDone={(saved) => {
            setEditing(false);
            if (saved) set(saved);
          }}
        />
      )}
    </Card>
  );
}

/** This year's and (from October) next year's entitlements: the years Edit can give individual days for. */
const upcoming = (profile: ApiTimeOffProfile) => profile.entitlements.filter((e) => e.year >= profile.currentYear);

function ProfileView({ profile }: { profile: ApiTimeOffProfile }) {
  return (
    <>
      <div className="emr-kvs">
        <Row label="Vacation policy" testId="timeoff-policy">
          {profile.policy.name}
          {!profile.hasProfile && <span className="emr-empty"> (the default)</span>}
        </Row>
        <Row label="Prior work experience" testId="timeoff-prior">
          <Val v={profile.priorExperienceMonths ? profile.priorExperienceLabel : null} hint="None recorded" />
        </Row>
      </div>
      {!profile.startDate && (
        <p className="emr-cnote emr-warn" data-testid="timeoff-no-start">
          Start date missing. The vacation entitlement is calculated once the employment start date is set in Work.
        </p>
      )}
      {profile.startDate && <BalanceBlock employeeId={profile.employeeId} />}
      {upcoming(profile).map((e) => (
        <YearNotes key={e.id} profile={profile} e={e} />
      ))}
      <p className="emr-cnote emr-cnote-line">Visible to the employee, their managers and Admins. Admins change the policy, prior experience and individual days.</p>
    </>
  );
}

/** One figure tile. */
function Fig({ label, value, hint, testId }: { label: string; value: ReactNode; hint?: string | false; testId?: string }) {
  return (
    <span className="emr-fig" data-testid={testId}>
      <span>{label}</span>
      <b>{value}</b>
      {hint && <i>{hint}</i>}
    </span>
  );
}

/** This year's balance (CD-164): the figures, the two-week part and the carry-over rule, and Adjust balance for Admins. */
function BalanceBlock({ employeeId }: { employeeId: string }) {
  const { data, reload } = useBalance(employeeId);
  const [adjusting, setAdjusting] = useState(false);
  if (!data) return null;
  return (
    <div data-testid="balance-card" data-year={data.year}>
      <div className="emr-subrow">
        <p className="emr-subh">Vacation balance {data.year}</p>
        {data.canAdjust && (
          <button type="button" className="emr-plain" onClick={() => setAdjusting(true)} data-testid="balance-adjust">
            Adjust balance
          </button>
        )}
      </div>
      {!data.hasStartDate && <p className="emr-cnote emr-warn">Start date missing: there is no entitlement until the employment start date is set.</p>}
      <BalanceFigures balance={data} />
      {adjusting && (
        <AdjustBalanceDialog
          employee={{ id: data.employeeId, fullName: data.fullName }}
          year={data.year}
          currentYear={data.currentYear}
          onClose={(saved) => {
            setAdjusting(false);
            if (saved) void reload();
          }}
        />
      )}
    </div>
  );
}

function BalanceFigures({ balance }: { balance: ApiBalance }) {
  const f = balance.figures;
  const expiresOn = dateLabel(f.carryExpiresOn);
  const p = balance.policy;
  return (
    <>
      <div className="emr-figs">
        <Fig label="Remaining" value={f.remaining} testId="balance-remaining" hint={f.carryRemaining > 0 && `${f.carryRemaining} carried over, expire ${expiresOn}`} />
        <Fig label="Available to request" value={f.available} hint={f.pending > 0 && `${days(f.pending)} pending`} testId="balance-available" />
        <Fig label="Used" value={f.used} />
        <Fig label="Scheduled" value={f.scheduled} />
        <Fig label="Entitlement" value={f.entitlement} />
        <Fig label="Carried over" value={f.carriedOver} hint={f.carriedOver > 0 && `Expires ${expiresOn}`} />
        <Fig label="Adjustments" value={signed(f.adjustments)} />
        <Fig label="Total" value={f.total} />
        {f.expired > 0 && <Fig label="Expired" value={f.expired} hint={`Not used by ${expiresOn}`} testId="balance-expired" />}
      </div>
      <p className="emr-cnote" data-testid="balance-two-week">
        Two-week part: {f.twoWeekPart ? 'taken' : 'not yet'}. {p.carryOver ? `Carry-over until 30 June${p.carryOverCap !== null ? `, up to ${days(p.carryOverCap)}` : ''}.` : 'No carry-over.'}
      </p>
    </>
  );
}

/**
 * What a year's row used to say that the figures don't (CD-589): the individual days and their reason,
 * and a policy change that Recalculate on Balances would apply. Nothing when there is nothing to say.
 */
function YearNotes({ profile, e }: { profile: ApiTimeOffProfile; e: ApiEntitlement }) {
  const notes = [
    e.individualDays > 0 && `${e.year}: ${e.individualDays} individual ${e.individualDays === 1 ? 'day' : 'days'}${e.individualReason ? ` (${e.individualReason})` : ''}.`,
    e.policyOutdated && `The policy changed to ${profile.policy.name}. It applies from next year; Recalculate on Time off, Balances applies it to ${e.year}.`,
  ].filter(Boolean);
  if (!notes.length) return null;
  return (
    <p className="emr-cnote" data-testid="timeoff-year-note" data-year={e.year}>
      {notes.join(' ')}
    </p>
  );
}

/**
 * Admins (Edit): the policy (from next year), the prior work experience (years and months) and the
 * individual extra days of this year or next year, with the reason they are given (CD-589: they were on
 * the year rows, which are gone). One Save sends what changed.
 */
function ProfileDialog({ profile, onDone, onSaved }: { profile: ApiTimeOffProfile; onDone: (saved?: ApiTimeOffProfile) => void; onSaved: (p: ApiTimeOffProfile) => void }) {
  const { data: policies } = useProjectsRead<ApiTimeOffPolicy[]>(true, () => timeOffApi.policies.list(), 'timeoff:policies', 'timeOffRev');
  const { flash } = useStore();
  // The values the dialog opened with: Save sends only what differs from them, so a live re-read of
  // the profile (another Admin's change) is neither written back nor able to drop a year (CD-589).
  const [opened] = useState(() => editValues(profile));
  const [now, setNow] = useState(opened);
  const years = Object.keys(opened.years);
  // The year whose individual days show, picked when there are two.
  const [year, setYear] = useState(years[0] ?? String(profile.currentYear));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = now.years[year];
  const setShown = (patch: Partial<YearValues>) => setNow((v) => (v.years[year] ? { ...v, years: { ...v.years, [year]: { ...v.years[year], ...patch } } } : v));
  const save = async () => {
    const plan = planEdit(opened, now);
    if ('problem' in plan) {
      if (plan.year) setYear(plan.year);
      return setProblem(plan.problem);
    }
    if (isEmptyPlan(plan)) return onDone();
    setBusy(true);
    setProblem(null);
    const { saved, error } = await saveEdit(timeOffApi, profile.employeeId, plan);
    if (!error) {
      flash('Saved');
      return onDone(saved);
    }
    // Part of it may have saved already (the profile before a year failed): the card shows that.
    if (saved) onSaved(saved);
    setProblem(projectError(error));
    setBusy(false);
  };
  const options = (policies ?? [{ id: profile.policy.id, name: profile.policy.name } as ApiTimeOffPolicy]).map((p) => ({ value: p.id, label: p.isDefault ? `${p.name} (default)` : p.name }));
  return (
    <Modal title="Time off" desc="The vacation policy, the work experience before joining the company and individual extra days." onClose={() => !busy && onDone()} testId="timeoff-profile-dialog">
      <div className="emr-dialog">
        <div className="gs-label">
          <span>Vacation policy</span>
          <Dropdown label="Vacation policy" value={now.policyId} options={options} width="100%" onChange={(policyId) => setNow((v) => ({ ...v, policyId }))} testId="timeoff-policy-select" />
          {now.policyId !== opened.policyId && <span className="tp-hint">A new policy takes effect from next year. Recalculate on Time off, Balances applies it to this year.</span>}
        </div>
        <div className="gs-label">
          <span>Prior work experience</span>
          <span className="emr-prior">
            <input className="gs-input s" inputMode="numeric" value={now.priorYears} onChange={(e) => setNow({ ...now, priorYears: e.target.value })} aria-label="Years" data-testid="timeoff-prior-years" />
            <span>years</span>
            <input className="gs-input s" inputMode="numeric" value={now.priorMonths} onChange={(e) => setNow({ ...now, priorMonths: e.target.value })} aria-label="Months" data-testid="timeoff-prior-months" />
            <span>months</span>
          </span>
          <span className="tp-hint">For the policy's experience rows. Counted with the time since the start date{profile.startDate ? ` (${dateLabel(profile.startDate)})` : ''}.</span>
        </div>
        {shown && (
          <div className="gs-label">
            <span>Individual days</span>
            <span className="emr-prior">
              {years.length > 1 ? (
                <Dropdown label="Year" value={year} options={years.map((y) => ({ value: y, label: y }))} width={96} onChange={setYear} testId="timeoff-individual-year" />
              ) : (
                <span>{year}</span>
              )}
              <input className="gs-input s" inputMode="numeric" value={shown.days} onChange={(e) => setShown({ days: e.target.value })} aria-label={`Individual extra days ${year}`} data-testid="timeoff-individual-days" />
              <span>days</span>
            </span>
            <input className="gs-input" value={shown.reason} maxLength={300} placeholder="Reason, e.g. Collective agreement: working conditions" onChange={(e) => setShown({ reason: e.target.value })} aria-label={`Reason for the individual days ${year}`} data-testid="timeoff-individual-reason" />
            <span className="tp-hint">Extra vacation days on top of the policy. Do not enter health information.</span>
          </div>
        )}
        {problem && (
          <span className="gs-error" role="alert">
            {problem}
          </span>
        )}
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={() => onDone()}>
          Back
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void save()} data-testid="timeoff-save">
          {busy ? 'Saving' : 'Save'}
        </button>
      </div>
    </Modal>
  );
}
