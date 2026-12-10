import { type ReactNode, useState } from 'react';
import { type ApiExperienceRule, type ApiPolicyInput, type ApiTimeOffPolicy, type ApiTimeOffReason, type ReasonKind, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { askGlassConfirm, Card, Dropdown, Modal, RemoveX, Row, RowMenu, Section, Switch, Table, TextField, Unit } from './parts';
import { builtInNames, defaultSickType, KIND_LABEL, type NamedSettings, nameProblem, policyLine, readDaysPerOccasion, type RequestKind, type RequestTypeRow, requestTypeRows, type SickType } from './requestTypes';

/** The Labor Law's minimum (spec 3.3, A1) and the most a policy can give. */
const MIN_BASE_DAYS = 20;
const MAX_BASE_DAYS = 60;

/** The open dialog: a type's own one, or a vacation policy opened from Edit Vacation (no dialog over a dialog). */
type Dialog = { k: 'new' } | { k: 'reason'; reason: ApiTimeOffReason } | { k: 'vacation' } | { k: 'policy'; policy?: ApiTimeOffPolicy } | { k: 'sick' } | { k: 'unpaid' };

/** A required field's label: its name and the red asterisk. */
const Req = ({ children }: { children: ReactNode }) => (
  <span>
    {children}
    <span className="gs-req" aria-hidden="true">
      *
    </span>
  </span>
);

/** A type's kind, shown and never changed after it was created: a read-only field with no chevron, so it doesn't look like a menu. */
function KindShown({ kind }: { kind: RequestKind }) {
  return (
    <label className="gs-label">
      Request type
      <input className="gs-input" value={KIND_LABEL[kind]} disabled readOnly data-testid="request-type-kind" />
      <span className="gs-sub">Set when the policy was created</span>
    </label>
  );
}

function NameField({ value, onChange, error, placeholder }: { value: string; onChange: (v: string) => void; error?: string; placeholder?: string }) {
  return (
    <label className="gs-label">
      <Req>Name</Req>
      <input className="gs-input" value={value} maxLength={100} placeholder={placeholder} aria-required="true" aria-invalid={!!error} onChange={(e) => onChange(e.target.value)} data-testid="request-type-name" />
      {error && (
        <span className="gs-error" role="alert" data-testid="request-type-name-error">
          {error}
        </span>
      )}
    </label>
  );
}

function Actions({ busy, label, onSave, onCancel }: { busy: boolean; label: string; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="gs-sheet-actions">
      <button type="button" className="gs-btn" onClick={onCancel} disabled={busy}>
        Cancel
      </button>
      <button type="button" className="gs-btn primary" onClick={onSave} disabled={busy} data-testid="request-type-save">
        {busy ? 'Saving' : label}
      </button>
    </div>
  );
}

/**
 * Time off → Time off policies (CD-582; "Time off requests" until Aleksandar's check, 8 Dec): one table of every type people can request, in New
 * request's order, with a ⋯ on every row, and the paid time off yearly limit under it.
 */
export function RequestTypesSection({ settings, setSettings }: { settings: NamedSettings | null; setSettings: (s: NamedSettings) => void }) {
  const { flash } = useStore();
  const reasons = useProjectsRead<ApiTimeOffReason[]>(true, () => timeOffApi.reasons.list(), 'timeoff:reasons', 'timeOffRev');
  const sickTypes = useProjectsRead<SickType[]>(true, () => timeOffApi.sickLeave.types(), 'timeoff:sick-types', 'timeOffRev');
  const policies = useProjectsRead<ApiTimeOffPolicy[]>(true, () => timeOffApi.policies.list(), 'timeoff:policies', 'timeOffRev');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Edit Vacation's name while a policy dialog is open over its place (it comes back with it).
  const [vacationDraft, setVacationDraft] = useState<string | null>(null);
  const sick = defaultSickType(sickTypes.data);
  const names = builtInNames(settings, sick);
  // The rows (and so their Edit dialogs) wait for the workspace's names: an Edit opened on the defaults could write them back over a renamed type.
  const rows = reasons.data && settings && sickTypes.data ? requestTypeRows(reasons.data, names) : null;
  const limit = settings?.paidLeaveYearlyLimit ?? 0;

  const update = async (r: ApiTimeOffReason, patch: Parameters<typeof timeOffApi.reasons.update>[1], done: string) => {
    try {
      await timeOffApi.reasons.update(r.id, patch);
      flash(done);
      await reasons.reload();
    } catch (err) {
      flash(projectError(err), 4000, true);
    }
  };
  const remove = async (r: ApiTimeOffReason) => {
    if (!(await askGlassConfirm({ title: `Delete ${r.name}?`, text: "Nobody has requested it. It can't be undone.", confirmLabel: 'Delete policy' }))) return;
    try {
      await timeOffApi.reasons.remove(r.id);
      flash(`${r.name} deleted`);
      await reasons.reload();
    } catch (err) {
      flash(projectError(err), 4000, true);
    }
  };
  const deletePolicy = async (p: ApiTimeOffPolicy) => {
    setDialog(null);
    if (await askGlassConfirm({ title: `Delete ${p.name}?`, text: 'Nobody is on this policy. Its history stays in the audit log.', confirmLabel: 'Delete policy' })) {
      try {
        await timeOffApi.policies.remove(p.id);
        flash(`${p.name} deleted`);
        await policies.reload();
      } catch (err) {
        flash(projectError(err), 4000, true);
      }
    }
    setDialog({ k: 'vacation' });
  };
  const saveNames = async (patch: Partial<NamedSettings>) => setSettings((await timeOffApi.updateSettings(patch)) as NamedSettings);
  const menu = (row: RequestTypeRow) => {
    const edit = { label: 'Edit', testId: 'request-type-edit', onClick: () => setDialog(row.reason ? { k: 'reason', reason: row.reason } : { k: row.kind === 'vacation' ? 'vacation' : row.kind === 'sick' ? 'sick' : 'unpaid' }) };
    const r = row.reason;
    // The built-ins are never turned off or deleted (CD-582 round 2): requests, balances and the sick leave rules use them.
    if (!r) return [edit];
    return [
      edit,
      { label: r.active ? 'Deactivate' : 'Activate', testId: 'request-type-toggle', onClick: () => void update(r, { active: !r.active }, r.active ? `${r.name} deactivated` : `${r.name} activated`) },
      // A used type can't be deleted (the API refuses it): it is deactivated instead.
      ...(r.used ? [] : [{ label: 'Delete', danger: true, testId: 'request-type-delete', onClick: () => void remove(r) }]),
    ];
  };

  return (
    <Section
      title="Time off policies"
      desc="Every type people can request. New request lists the active ones."
      action={
        <button type="button" className="gs-btn" data-testid="request-type-new" onClick={() => setDialog({ k: 'new' })}>
          New policy
        </button>
      }
      testId="timeoff-requests"
    >
      {reasons.error && <span className="gs-error">{reasons.error}</span>}
      <Table cols={[{ label: 'Name' }, { label: 'Request type' }, { label: 'Days' }, { label: 'Yearly limit' }, { label: '', align: 'end' }]} minWidth={620} testId="request-types">
        {rows?.map((row) => (
          <tr key={row.key} data-testid="request-type-row" data-kind={row.kind} data-name={row.name} data-active={row.active} style={row.active ? undefined : { color: 'var(--gs-muted)' }}>
            <td>
              <b style={{ fontWeight: 500 }}>{row.name}</b>
            </td>
            <td style={{ whiteSpace: 'nowrap' }}>{KIND_LABEL[row.kind]}</td>
            <td>{row.days}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{row.limit}</td>
            <td className="end">
              <RowMenu label={`Actions for ${row.name}`} items={menu(row)} testId="request-type-menu" />
            </td>
          </tr>
        ))}
      </Table>
      {settings && (
        <Card>
          <Row label="Paid time off yearly limit" desc="Shared by the paid types that count toward it. A warning to the employee and the approver, never a block.">
            <TextField
              label="Paid time off yearly limit"
              testId="paid-yearly-limit"
              width={70}
              inputMode="numeric"
              value={String(settings.paidLeaveYearlyLimit)}
              validate={(v) => (/^\d+$/.test(v.trim()) && Number(v) <= 60 ? '' : 'The yearly limit is 0 to 60 days.')}
              onSave={(v) =>
                void timeOffApi.updateSettings({ paidLeaveYearlyLimit: Number(v) }).then(
                  (next) => {
                    setSettings(next);
                    flash('Changes saved');
                  },
                  () => flash('Could not save. Try again.', 4000, true),
                )
              }
            />
            <Unit>days</Unit>
          </Row>
        </Card>
      )}
      {(dialog?.k === 'new' || dialog?.k === 'reason') && (
        <TypeModal
          reason={dialog.k === 'reason' ? dialog.reason : undefined}
          limit={limit}
          onClose={(changed) => {
            setDialog(null);
            if (changed) void reasons.reload();
          }}
        />
      )}
      {dialog?.k === 'vacation' && (
        <EditVacationModal
          name={vacationDraft ?? names.vacation}
          saved={names.vacation}
          policies={policies.data}
          onName={setVacationDraft}
          onSaveName={(vacationName) => saveNames({ vacationName })}
          onPolicy={(policy) => setDialog({ k: 'policy', policy })}
          onClose={() => {
            setVacationDraft(null);
            setDialog(null);
          }}
        />
      )}
      {dialog?.k === 'policy' && (
        <PolicyModal
          policy={dialog.policy}
          onClose={(changed) => {
            setDialog({ k: 'vacation' });
            if (changed) void policies.reload();
          }}
          onDelete={(p) => void deletePolicy(p)}
        />
      )}
      {dialog?.k === 'sick' && (
        <EditSickModal
          type={sick}
          name={names.sick}
          onClose={(changed) => {
            setDialog(null);
            if (changed) void sickTypes.reload();
          }}
        />
      )}
      {dialog?.k === 'unpaid' && <EditUnpaidModal name={names.unpaid} onSaveName={(unpaidLeaveName) => saveNames({ unpaidLeaveName })} onClose={() => setDialog(null)} />}
    </Section>
  );
}

/*
 * The sick leave types list (CD-169) is hidden, not deleted (CD-582): there is one Sick leave type,
 * edited from its row, and no category anywhere. The types stay in the data and the API.
 *
 * <Block title="Sick leave" desc="Admins pick the type when they confirm a record. The payer note is information for payroll; nothing is calculated from it." testId="sick-types">
 *   <Table cols={[{ label: 'Type' }, { label: 'Paid by' }]} minWidth={420}>
 *     {(sick ?? []).map((t) => (
 *       <tr key={t.id} data-testid="sick-type-row">
 *         <td><b style={{ fontWeight: 500, color: t.active ? undefined : 'var(--gs-muted)' }}>{t.name}{t.active ? '' : ' (inactive)'}</b></td>
 *         <td className="gs-sub" style={{ fontSize: 13.5 }}>{t.payerNote || '-'}</td>
 *       </tr>
 *     ))}
 *   </Table>
 * </Block>
 */

const KIND_OPTIONS: { value: ReasonKind; label: string }[] = [
  { value: 'paid_leave', label: KIND_LABEL.paid },
  { value: 'other_absence', label: KIND_LABEL.unpaid },
];

/**
 * New policy, and Edit for a paid or unpaid type (board TO-Set-NewType): Name, Request type (paid or
 * unpaid; fixed once created), and for a paid type its days per occasion and the yearly limit switch.
 * A paid type is a paid leave reason, an unpaid one an other absence reason (`/timeoff/reasons`).
 */
function TypeModal({ reason, limit, onClose }: { reason?: ApiTimeOffReason; limit: number; onClose: (changed: boolean) => void }) {
  const { flash } = useStore();
  const [name, setName] = useState(reason?.name ?? '');
  const [kind, setKind] = useState<ReasonKind | ''>(reason?.kind ?? '');
  const [days, setDays] = useState(reason?.maxDays == null ? '' : String(reason.maxDays));
  const [counts, setCounts] = useState(reason?.countsTowardLimit ?? false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const paid = kind === 'paid_leave';
  const readDays = readDaysPerOccasion(days);
  const nameError = (tried ? nameProblem(name) : '') || apiError || undefined;
  const kindError = tried && !kind ? 'Pick a request type' : undefined;
  const daysError = tried && paid && 'problem' in readDays ? readDays.problem : undefined;
  const save = async () => {
    setTried(true);
    if (nameProblem(name) || !kind || (paid && 'problem' in readDays)) return;
    const maxDays = paid && 'days' in readDays ? readDays.days : null;
    setBusy(true);
    try {
      if (reason) {
        await timeOffApi.reasons.update(reason.id, paid ? { name: name.trim(), maxDays, countsTowardLimit: counts } : { name: name.trim() });
        flash('Policy saved');
      } else {
        // A paid type is paid by the employer (as the preset ones are); an unpaid one isn't.
        await timeOffApi.reasons.create({ kind, name: name.trim(), maxDays, countsTowardLimit: paid && counts, paidByEmployer: paid });
        flash('Policy added');
      }
      onClose(true);
    } catch (err) {
      // A name already used in that kind, as the API says it.
      setApiError(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={reason ? `Edit ${reason.name}` : 'New policy'} onClose={() => onClose(false)} wide testId="request-type-dialog">
      <NameField
        value={name}
        placeholder="e.g. Moving house"
        error={nameError}
        onChange={(v) => {
          setName(v);
          setApiError(null);
        }}
      />
      {reason ? (
        <KindShown kind={reason.kind === 'paid_leave' ? 'paid' : 'unpaid'} />
      ) : (
        <div className="gs-label">
          <Req>Request type</Req>
          <Dropdown label="Request type" value={kind} options={KIND_OPTIONS} onChange={(v) => setKind(v)} width="100%" placeholder="Pick a request type" testId="request-type-kind" />
          {kindError && (
            <span className="gs-error" role="alert">
              {kindError}
            </span>
          )}
        </div>
      )}
      {paid && (
        <>
          <label className="gs-label">
            Days per occasion
            <input className="gs-input" inputMode="numeric" maxLength={2} style={{ maxWidth: 160 }} value={days} placeholder="No limit" aria-invalid={!!daysError} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} data-testid="request-type-days" />
            {daysError ? (
              // The sheet's help line height (20 px), so the dialog doesn't move when the error takes its place.
              <span className="gs-error" role="alert" style={{ lineHeight: '20px' }} data-testid="request-type-days-error">
                {daysError}
              </span>
            ) : (
              <span className="gs-sub">
                1 to 60 days, or empty for no limit
              </span>
            )}
          </label>
          <div className="gs-label">
            Yearly limit
            <span style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--gs-ink)', fontWeight: 400 }}>
              <Switch on={counts} label="Counts toward the yearly limit" onChange={setCounts} testId="request-type-counts" />
              Counts toward the shared yearly limit of {limit} {limit === 1 ? 'day' : 'days'}
            </span>
          </div>
        </>
      )}
      <Actions busy={busy} label={reason ? 'Save' : 'Add'} onSave={() => void save()} onCancel={() => onClose(false)} />
    </Modal>
  );
}

/**
 * Edit Vacation (board TO-Set-EditVacation): its name, its fixed kind and the vacation policies.
 * Edit and Add policy close it and open the policy's dialog, which comes back here. Done saves the
 * name when it changed.
 */
function EditVacationModal({
  name,
  saved,
  policies,
  onName,
  onSaveName,
  onPolicy,
  onClose,
}: {
  name: string;
  saved: string;
  policies: ApiTimeOffPolicy[] | null;
  onName: (name: string) => void;
  onSaveName: (name: string) => Promise<void>;
  onPolicy: (policy?: ApiTimeOffPolicy) => void;
  onClose: () => void;
}) {
  const { flash } = useStore();
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const done = async () => {
    setTried(true);
    if (nameProblem(name)) return;
    if (name.trim() === saved) return onClose();
    setBusy(true);
    try {
      await onSaveName(name.trim());
      flash('Policy saved');
      onClose();
    } catch (err) {
      setApiError(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Edit ${saved}`} onClose={onClose} wide testId="vacation-dialog">
      <NameField
        value={name}
        error={(tried ? nameProblem(name) : '') || apiError || undefined}
        onChange={(v) => {
          onName(v);
          setApiError(null);
        }}
      />
      <KindShown kind="vacation" />
      <div className="gs-label">
        Policies
        <span className="gs-sub">Assigned to people on their employee card; new employees get the default.</span>
        <div className="gs-card gs-glass" style={{ marginTop: 4 }} data-testid="timeoff-policies">
          {policies?.map((p) => (
            <div key={`${p.id}:${p.updatedAt}`} className="gs-row" data-testid="policy-row" data-name={p.name} style={{ minHeight: 52 }}>
              <div className="gs-row-text">
                <b>
                  {p.name}
                  {p.isDefault && (
                    <span className="gs-sub" style={{ fontWeight: 400, marginLeft: 6 }}>
                      Default
                    </span>
                  )}
                </b>
                <span className="gs-sub" data-testid="policy-line">
                  {policyLine(p)}
                </span>
                <span hidden data-testid="policy-employees">
                  {p.employees}
                </span>
              </div>
              <div className="gs-row-control">
                <button type="button" className="gs-btn small" data-testid="policy-edit" onClick={() => onPolicy(p)}>
                  Edit
                </button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="gs-btn small" style={{ alignSelf: 'flex-start', marginTop: 4 }} data-testid="policy-new" onClick={() => onPolicy()}>
          Add policy
        </button>
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn primary" onClick={() => void done()} disabled={busy} data-testid="request-type-save">
          {busy ? 'Saving' : 'Done'}
        </button>
      </div>
    </Modal>
  );
}

/** Edit Sick leave: the workspace's one "Sick leave" type, its name and who pays (its payer note). */
function EditSickModal({ type, name: current, onClose }: { type: SickType | null; name: string; onClose: (changed: boolean) => void }) {
  const { flash } = useStore();
  const [name, setName] = useState(current);
  const [payer, setPayer] = useState(type?.payerNote ?? '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const save = async () => {
    setTried(true);
    if (nameProblem(name)) return;
    // Every workspace gets its "Sick leave" type from the backend's migration (CD-577); one made before it has none yet.
    if (!type) return setApiError("This workspace has no Sick leave type yet.");
    setBusy(true);
    try {
      await timeOffApi.sickLeave.updateType(type.id, { name: name.trim(), payerNote: payer.trim() || null });
      flash('Policy saved');
      onClose(true);
    } catch (err) {
      setApiError(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Edit ${current}`} onClose={() => onClose(false)} wide testId="sick-dialog">
      <NameField
        value={name}
        error={(tried ? nameProblem(name) : '') || apiError || undefined}
        onChange={(v) => {
          setName(v);
          setApiError(null);
        }}
      />
      <KindShown kind="sick" />
      <label className="gs-label">
        Who pays
        <input className="gs-input" value={payer} maxLength={300} placeholder="e.g. Employer pays 100%" onChange={(e) => setPayer(e.target.value)} data-testid="sick-payer" />
        <span className="gs-sub">Information for payroll; nothing is calculated from it.</span>
      </label>
      <Actions busy={busy} label="Save" onSave={() => void save()} onCancel={() => onClose(false)} />
    </Modal>
  );
}

/** Edit Unpaid leave: the built-in unpaid type's name (a workspace setting); its kind is fixed. */
function EditUnpaidModal({ name: current, onSaveName, onClose }: { name: string; onSaveName: (name: string) => Promise<void>; onClose: () => void }) {
  const { flash } = useStore();
  const [name, setName] = useState(current);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const save = async () => {
    setTried(true);
    if (nameProblem(name)) return;
    if (name.trim() === current) return onClose();
    setBusy(true);
    try {
      await onSaveName(name.trim());
      flash('Policy saved');
      onClose();
    } catch (err) {
      setApiError(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Edit ${current}`} onClose={onClose} wide testId="unpaid-dialog">
      <NameField
        value={name}
        error={(tried ? nameProblem(name) : '') || apiError || undefined}
        onChange={(v) => {
          setName(v);
          setApiError(null);
        }}
      />
      <KindShown kind="unpaid" />
      <Actions busy={busy} label="Save" onSave={() => void save()} onCancel={onClose} />
    </Modal>
  );
}

// ---------------------------------------------------------------- vacation policies

interface PolicyDraft {
  name: string;
  baseDays: string;
  maxDays: string;
  carryOver: boolean;
  carryOverCap: string;
  note: string;
  rules: { fromYears: string; extraDays: string }[];
}

const draftOf = (p?: ApiTimeOffPolicy): PolicyDraft => ({
  name: p?.name ?? '',
  baseDays: String(p?.baseDays ?? MIN_BASE_DAYS),
  maxDays: p?.maxDays == null ? '' : String(p.maxDays),
  carryOver: p?.carryOver ?? true,
  carryOverCap: p?.carryOverCap == null ? '' : String(p.carryOverCap),
  note: p?.note ?? '',
  rules: (p?.experienceRules ?? []).map((r) => ({ fromYears: String(r.fromYears), extraDays: String(r.extraDays) })),
});

const int = (s: string): number | null => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

/** The draft as the API takes it, or why it can't be saved (`name` is the name's own message). */
function inputOf(d: PolicyDraft): ApiPolicyInput | { name?: string; other?: string } {
  const name = d.name.trim();
  if (!name) return { name: 'Give the policy a name, like Management.' };
  const baseDays = int(d.baseDays);
  if (baseDays === null || baseDays < MIN_BASE_DAYS || baseDays > MAX_BASE_DAYS) return { other: `Vacation days per year are between ${MIN_BASE_DAYS} (the Labor Law's minimum) and ${MAX_BASE_DAYS}.` };
  const maxDays = d.maxDays.trim() === '' ? null : int(d.maxDays);
  if (d.maxDays.trim() !== '' && (maxDays === null || maxDays < baseDays || maxDays > 100)) return { other: 'The maximum is at least the days per year and at most 100.' };
  const carryOverCap = d.carryOverCap.trim() === '' ? null : int(d.carryOverCap);
  if (d.carryOverCap.trim() !== '' && (carryOverCap === null || carryOverCap > 60)) return { other: 'Carry over at most 0 to 60 days.' };
  const experienceRules: ApiExperienceRule[] = [];
  for (const r of d.rules) {
    const fromYears = int(r.fromYears);
    const extraDays = int(r.extraDays);
    if (fromYears === null || fromYears < 1 || fromYears > 50) return { other: 'Extra days start from 1 to 50 years of service.' };
    if (extraDays === null || extraDays < 1 || extraDays > 20) return { other: 'A row adds 1 to 20 days.' };
    if (experienceRules.some((x) => x.fromYears === fromYears)) return { other: `Two rows start at ${fromYears} years.` };
    experienceRules.push({ fromYears, extraDays });
  }
  return { name, baseDays, maxDays, carryOver: d.carryOver, carryOverCap: d.carryOver ? carryOverCap : null, note: d.note.trim() || null, experienceRules };
}
const isInput = (x: ReturnType<typeof inputOf>): x is ApiPolicyInput => 'baseDays' in x;

/**
 * A vacation policy (board TO-Set-VacationPolicy), opened from Edit Vacation: new or edit; Make
 * default and Delete (nobody on it) for an existing one. Closing it goes back to Edit Vacation; Delete
 * closes it first and asks, so the confirmation is never over another sheet.
 */
function PolicyModal({ policy, onClose, onDelete }: { policy?: ApiTimeOffPolicy; onClose: (changed: boolean) => void; onDelete: (policy: ApiTimeOffPolicy) => void }) {
  const { flash } = useStore();
  const [d, setD] = useState<PolicyDraft>(() => draftOf(policy));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const checked = inputOf(d);
  const nameError = tried && !isInput(checked) ? checked.name : undefined;
  // A change answers the last problem (CD-489): it goes until the next Save says otherwise.
  const set = (patch: Partial<PolicyDraft>) => {
    setD((x) => ({ ...x, ...patch }));
    setProblem(null);
  };
  const setRule = (i: number, patch: Partial<PolicyDraft['rules'][number]>) => set({ rules: d.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      flash(await action());
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  const save = () => {
    setTried(true);
    if (!isInput(checked)) return setProblem(checked.other ?? null);
    void run(async () => {
      if (!policy) {
        await timeOffApi.policies.create(checked);
        return 'Vacation policy added';
      }
      const res = await timeOffApi.policies.update(policy.id, checked);
      return res.recalculated ? `Changes saved. The vacation days of ${res.recalculated} ${res.recalculated === 1 ? 'employee' : 'employees'} changed.` : 'Changes saved';
    });
  };
  const field = (label: string, key: 'baseDays' | 'maxDays' | 'carryOverCap', placeholder?: string) => (
    <label className="gs-label" style={{ flex: '1 1 180px' }}>
      {label}
      <input className="gs-input" inputMode="numeric" value={d[key]} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} data-testid={`policy-${key === 'baseDays' ? 'base-days' : key === 'maxDays' ? 'max-days' : 'carry-cap'}`} />
    </label>
  );
  return (
    <Modal title={policy ? `Edit ${policy.name}` : 'New vacation policy'} desc={`Working days per calendar year. The Labor Law's minimum is ${MIN_BASE_DAYS}.`} onClose={() => onClose(false)} wide testId="policy-editor">
      <label className="gs-label">
        <Req>Name</Req>
        <input
          className="gs-input"
          value={d.name}
          maxLength={100}
          placeholder="e.g. Management"
          aria-required="true"
          aria-invalid={!!nameError}
          onChange={(e) => {
            set({ name: e.target.value });
            if (e.target.value.trim()) setTried(false);
          }}
          data-testid="policy-name"
        />
        {nameError && (
          <span className="gs-error" role="alert">
            {nameError}
          </span>
        )}
      </label>
      <span style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {field('Vacation days per year', 'baseDays')}
        {field('At most, with extra days', 'maxDays', 'No cap')}
      </span>
      <div className="gs-label">
        Extra days by years of service
        <span className="gs-sub">Rows don't add up: the highest row the employee reaches applies.</span>
        {d.rules.map((r, i) => (
          <span key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', whiteSpace: 'nowrap', color: 'var(--gs-ink)', fontWeight: 400 }} data-testid="policy-rule">
            From
            <input className="gs-input s" style={{ width: 52 }} inputMode="numeric" maxLength={2} value={r.fromYears} onChange={(e) => setRule(i, { fromYears: e.target.value.replace(/\D/g, '') })} aria-label="From years" />
            years: +
            <input className="gs-input s" style={{ width: 52 }} inputMode="numeric" maxLength={2} value={r.extraDays} onChange={(e) => setRule(i, { extraDays: e.target.value.replace(/\D/g, '') })} aria-label="Extra days" />
            days
            <RemoveX label="Remove row" onClick={() => set({ rules: d.rules.filter((_, j) => j !== i) })} />
          </span>
        ))}
        <button type="button" className="gs-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => set({ rules: [...d.rules, { fromYears: '', extraDays: '' }] })} data-testid="policy-add-rule">
          Add row
        </button>
      </div>
      <div className="gs-label">
        Carry over
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--gs-ink)', fontWeight: 400 }}>
          <Switch on={d.carryOver} label="Carry over" onChange={(on) => set({ carryOver: on })} />
          Unused days can be used until 30 June of the next year
        </span>
      </div>
      {d.carryOver && <span style={{ maxWidth: 220 }}>{field('Carry over at most', 'carryOverCap', 'All unused days')}</span>}
      <label className="gs-label">
        Note
        <textarea className="gs-input" rows={2} maxLength={2000} value={d.note} placeholder="e.g. the rulebook article this follows" onChange={(e) => set({ note: e.target.value })} />
      </label>
      {problem && (
        <span className="gs-error" role="alert" data-testid="policy-problem">
          {problem}
        </span>
      )}
      <div className="gs-sheet-actions">
        {policy && !policy.isDefault && (
          <button type="button" className="gs-btn" data-testid="policy-make-default" disabled={busy} onClick={() => void run(async () => (await timeOffApi.policies.makeDefault(policy.id), `${policy.name} is the default policy`))}>
            Make default
          </button>
        )}
        {policy && !policy.isDefault && policy.employees === 0 && (
          <button
            type="button"
            className="gs-btn text-red"
            data-testid="policy-delete"
            disabled={busy}
            onClick={() => onDelete(policy)}
          >
            Delete
          </button>
        )}
        <span className="grow" />
        <button type="button" className="gs-btn" onClick={() => onClose(false)} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" onClick={save} disabled={busy} data-testid="policy-save">
          {busy ? 'Saving' : policy ? 'Save' : 'Add policy'}
        </button>
      </div>
    </Modal>
  );
}
