import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../../lib/api';
import { paths } from '../../lib/paths';
import { type ApiBalance, type ApiEntitlement, type ApiTimeOffPolicy, type ApiTimeOffProfile, entitlementParts, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { useGlassAsk } from '../meeting/useGlassAsk';
import { Dropdown, Modal } from '../settings/parts';
import { AdjustBalanceDialog } from '../timeoff/AdjustBalanceDialog';
import { useBalance } from '../timeoff/BalanceCard';
import { Tag } from '../timesheet/tags';
import { Card, dateLabel, Row, Val } from './parts';

const days = (n: number) => `${n} ${Math.abs(n) === 1 ? 'day' : 'days'}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/**
 * The Person page's Time off card (CD-163, spec 5.3, 5.4; glass since CD-589, board HRM-Person): the
 * policy and prior work experience, this year's balance as figures (CD-164), and the vacation
 * entitlement per year (this year, next year from October). Shown to the employee, their managers and
 * Admins (the API decides: a 403 hides the card); Admins change the policy and prior experience (Edit),
 * adjust the balance, add individual days with a reason and press Recalculate, each in a glass dialog.
 */
export function TimeOffSection({ id }: { id: string }) {
  const { s } = useStore();
  const { data, error, reload, set } = useProjectsRead<ApiTimeOffProfile | null>(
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
      {data && <ProfileView profile={data} onChanged={(p) => (p ? set(p) : void reload())} />}
      {data && editing && (
        <ProfileDialog
          profile={data}
          onDone={(saved) => {
            setEditing(false);
            if (saved) set(saved);
          }}
        />
      )}
    </Card>
  );
}

function ProfileView({ profile, onChanged }: { profile: ApiTimeOffProfile; onChanged: (p?: ApiTimeOffProfile) => void }) {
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
      {profile.entitlements
        .filter((e) => e.year >= profile.currentYear)
        .map((e) => (
          <EntitlementRow key={e.id} profile={profile} e={e} onChanged={onChanged} />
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

/** One year's entitlement: the total, its parts, and the Admin actions (Individual days, Recalculate). */
function EntitlementRow({ profile, e, onChanged }: { profile: ApiTimeOffProfile; e: ApiEntitlement; onChanged: (p?: ApiTimeOffProfile) => void }) {
  const { flash } = useStore();
  const [ask, dialog] = useGlassAsk();
  const [individual, setIndividual] = useState(false);
  const [busy, setBusy] = useState(false);
  const recalculate = async () => {
    setBusy(true);
    try {
      const preview = await timeOffApi.recalculate(profile.employeeId, e.year, true);
      const after = preview.after;
      const ok = await ask({
        title: `Recalculate ${e.year}?`,
        text: after
          ? `${days(e.totalDays)} now; ${days(after.totalDays)} after (${entitlementParts(after)}${after.monthsWorked !== null ? `, ${after.monthsWorked} of 12 months` : ''}) with the policy ${profile.policy.name}.${e.frozen ? ' Days of this year were already approved.' : ''}`
          : 'The employee has no start date, so there is nothing to calculate.',
        confirmLabel: 'Recalculate',
        cancelLabel: 'Back',
        icon: 'clock',
        testId: 'glass-confirm',
      });
      if (ok && after) {
        const res = await timeOffApi.recalculate(profile.employeeId, e.year, false);
        flash(res.after && res.before && res.after.totalDays === res.before.totalDays ? 'Nothing changed' : 'Recalculated');
        onChanged(res.profile ?? undefined);
      }
    } catch (err) {
      flash(projectError(err));
    }
    setBusy(false);
  };
  const parts = [entitlementParts(e), e.monthsWorked !== null && `${e.monthsWorked} of 12 months (${e.annualDays} for a full year)`, e.policy.id !== profile.policy.id && `calculated with ${e.policy.name}`].filter(Boolean).join(', ');
  return (
    <div className="emr-ent" data-testid="timeoff-year" data-year={e.year}>
      <span className="emr-ct2">
        <b>Vacation days {e.year}</b>
        <span className="emr-sub">{parts}</span>
        {e.individualDays > 0 && e.individualReason && <span className="emr-sub">Individual days: {e.individualReason}</span>}
        {e.frozen && (
          <span className="emr-tagline">
            <Tag tone="grey">Days approved</Tag>
            <span className="emr-sub">Only Recalculate changes this year now.</span>
          </span>
        )}
        {e.policyOutdated && (
          <span className="emr-sub emr-warn">
            The policy changed to {profile.policy.name}. It applies from next year; Recalculate applies it to {e.year}.
          </span>
        )}
      </span>
      <span className="emr-num" data-testid="timeoff-total">
        {e.totalDays}
      </span>
      {profile.canEdit && (
        <span className="emr-ent-actions">
          <button type="button" className="emr-plain" disabled={busy} onClick={() => setIndividual(true)} data-testid="timeoff-individual-edit">
            Individual days
          </button>
          <button type="button" className="emr-plain" disabled={busy} onClick={() => void recalculate()} data-testid="timeoff-recalculate">
            Recalculate
          </button>
        </span>
      )}
      {individual && (
        <IndividualDialog
          profile={profile}
          e={e}
          onDone={(p) => {
            setIndividual(false);
            if (p) onChanged(p);
          }}
        />
      )}
      {dialog}
    </div>
  );
}

/** Individual extra days for a year, with the reason they are given (Admins). */
function IndividualDialog({ profile, e, onDone }: { profile: ApiTimeOffProfile; e: ApiEntitlement; onDone: (saved?: ApiTimeOffProfile) => void }) {
  const { flash } = useStore();
  const [daysText, setDaysText] = useState(String(e.individualDays));
  const [reason, setReason] = useState(e.individualReason ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    const n = /^\d+$/.test(daysText.trim()) ? Number(daysText.trim()) : null;
    if (n === null || n > 60) return setProblem('Individual days are 0 to 60');
    if (n > 0 && !reason.trim()) return setProblem('A reason is needed for individual extra days');
    setBusy(true);
    setProblem(null);
    try {
      const p = await timeOffApi.updateEntitlement(profile.employeeId, e.year, { individualDays: n, individualReason: n ? reason.trim() : null });
      flash('Saved');
      onDone(p);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Individual days ${e.year}`} desc="Extra vacation days on top of the policy, with the reason they are given." onClose={() => !busy && onDone()} narrow testId="timeoff-individual">
      <div className="emr-dialog">
        <label className="gs-label">
          <span>Days</span>
          <input className="gs-input" inputMode="numeric" value={daysText} onChange={(ev) => setDaysText(ev.target.value)} aria-label="Individual extra days" data-testid="timeoff-individual-days" />
        </label>
        <label className="gs-label">
          <span>Reason</span>
          <input className="gs-input" value={reason} maxLength={300} placeholder="e.g. Collective agreement: working conditions" onChange={(ev) => setReason(ev.target.value)} aria-label="Reason" data-testid="timeoff-individual-reason" />
          <span className="tp-hint">Do not enter health information.</span>
        </label>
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
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void save()} data-testid="timeoff-individual-save">
          {busy ? 'Saving' : 'Save'}
        </button>
      </div>
    </Modal>
  );
}

/** Admins: the policy (from next year) and the prior work experience (years and months). */
function ProfileDialog({ profile, onDone }: { profile: ApiTimeOffProfile; onDone: (saved?: ApiTimeOffProfile) => void }) {
  const { data: policies } = useProjectsRead<ApiTimeOffPolicy[]>(true, () => timeOffApi.policies.list(), 'timeoff:policies', 'timeOffRev');
  const { flash } = useStore();
  const [policyId, setPolicyId] = useState(profile.policy.id);
  const [years, setYears] = useState(String(Math.floor(profile.priorExperienceMonths / 12)));
  const [months, setMonths] = useState(String(profile.priorExperienceMonths % 12));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    const y = /^\d+$/.test(years.trim()) ? Number(years.trim()) : null;
    const m = /^\d+$/.test(months.trim()) ? Number(months.trim()) : null;
    if (y === null || m === null || m > 11 || y * 12 + m > 600) return setProblem('Prior experience is years and months (0 to 11), up to 50 years');
    const patch: { policyId?: string; priorExperienceMonths?: number } = {};
    if (policyId !== profile.policy.id) patch.policyId = policyId;
    if (y * 12 + m !== profile.priorExperienceMonths) patch.priorExperienceMonths = y * 12 + m;
    if (!Object.keys(patch).length) return onDone();
    setBusy(true);
    setProblem(null);
    try {
      const p = await timeOffApi.updateProfile(profile.employeeId, patch);
      flash('Saved');
      onDone(p);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  const options = (policies ?? [{ id: profile.policy.id, name: profile.policy.name } as ApiTimeOffPolicy]).map((p) => ({ value: p.id, label: p.isDefault ? `${p.name} (default)` : p.name }));
  return (
    <Modal title="Time off" desc="The vacation policy and the work experience before joining the company." onClose={() => !busy && onDone()} testId="timeoff-profile-dialog">
      <div className="emr-dialog">
        <div className="gs-label">
          <span>Vacation policy</span>
          <Dropdown label="Vacation policy" value={policyId} options={options} width="100%" onChange={setPolicyId} testId="timeoff-policy-select" />
          {policyId !== profile.policy.id && <span className="tp-hint">A new policy takes effect from next year. Recalculate on a year applies it there too.</span>}
        </div>
        <div className="gs-label">
          <span>Prior work experience</span>
          <span className="emr-prior">
            <input className="gs-input s" inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} aria-label="Years" data-testid="timeoff-prior-years" />
            <span>years</span>
            <input className="gs-input s" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} aria-label="Months" data-testid="timeoff-prior-months" />
            <span>months</span>
          </span>
          <span className="tp-hint">For the policy's experience rows. Counted with the time since the start date{profile.startDate ? ` (${dateLabel(profile.startDate)})` : ''}.</span>
        </div>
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
