/**
 * The Org chart's sheets about people (CD-226; glass in CD-588, board HRM-Org-Move): a person dropped
 * on a team (Move), a person dropped on another person (Make manager) and Export CSV (Admins).
 */
import { type ReactNode, useState } from 'react';
import type { ApiEmployee, ApiEmployeePersonalExport, ApiOrgUnit, ApiPeopleAccess } from '../../lib/api';
import { type CsvColumn, datedName, downloadText, toCsv } from '../../lib/csv';
import { type OrgMove, todayLine } from '../../store/orgChart';
import { ACCOUNT_LABEL, EMPLOYMENT_TYPE_LABEL, isAdminOf, isManagerOf, ROLE_LABEL, STATUS_LABEL, unitPathLabel } from '../../store/people';
import { Modal } from '../settings/parts';
import { useBackAsk } from './parts';

const employeesLabel = (n: number) => (n === 1 ? '1 employee' : `${n} employees`);
type Ask = (message: string) => Promise<boolean>;

/** Runs a save; keeps the sheet open with the server's message when it fails. */
function useSave(run: (ask: Ask) => Promise<string | null>, onDone: () => void) {
  const [askGlass, asking] = useBackAsk();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask: Ask = (message) => askGlass({ title: 'Change the lead?', text: message, confirmLabel: 'Continue' });
  const save = async () => {
    setBusy(true);
    setError(null);
    const err = await run(ask);
    setBusy(false);
    if (err) setError(err);
    else onDone();
  };
  return { busy, error, save, asking };
}

function Footer({ busy, error, onBack, onSave, label, testId }: { busy: boolean; error: string | null; onBack: () => void; onSave: () => void; label: string; testId: string }) {
  return (
    <>
      {error && (
        <span className="gs-error" role="alert" data-testid="org-dialog-error">
          {error}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onBack}>
          Back
        </button>
        <button type="button" className="gs-btn primary" data-testid={testId} disabled={busy} onClick={onSave}>
          {label}
        </button>
      </div>
    </>
  );
}

/** One row of the move's box: the label, today's value, an arrow and the new value in bold. */
function ChangeRow({ label, from, to }: { label: string; from: string; to: string }) {
  return (
    <div className="emo-rowl">
      <span className="emo-rowl-label">{label}</span>
      <span className="emo-rowl-from">{from}</span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="to">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
      <b>{to}</b>
    </div>
  );
}

/**
 * A person dropped on a team or "No team": "Move [name] to [team]?", who becomes their manager, and a box
 * with the Team and Manager rows (the Manager row only when it changes). Moving a lead asks first.
 */
export function MoveDialog({ employee, move, onSave, onClose }: { employee: ApiEmployee; move: OrgMove; onSave: (ask: Ask) => Promise<string | null>; onClose: () => void }) {
  const { busy, error, save, asking } = useSave(onSave, onClose);
  const to = move.to ?? 'No team';
  const desc = (move.managerChanges && move.newManager ? `${move.newManager} becomes their manager. ` : '') + todayLine(move);
  return (
    <Modal title={`Move ${employee.fullName} to ${to}?`} desc={desc} onClose={onClose} testId="org-move-dialog">
      <div className="emo-inner">
        <ChangeRow label="Team" from={move.from ?? 'No team'} to={to} />
        {move.managerChanges && <ChangeRow label="Manager" from={move.oldManager ?? 'No manager'} to={move.newManager ?? 'No manager'} />}
      </div>
      <Footer busy={busy} error={error} onBack={onClose} onSave={() => void save()} label="Move" testId="org-move-save" />
      {asking}
    </Modal>
  );
}

/** A person dropped on another person: makes the second one the manager, saying which team the person moves to. */
export function ManagerDropDialog({ employee, manager, unit, onSave, onClose }: { employee: ApiEmployee; manager: ApiEmployee; unit: string | null; onSave: (ask: Ask) => Promise<string | null>; onClose: () => void }) {
  const { busy, error, save, asking } = useSave(onSave, onClose);
  return (
    <Modal title={`Make ${manager.fullName} the manager of ${employee.fullName}?`} desc={unit ? `${employee.fullName} moves to ${unit}.` : `${employee.fullName} stays in their team.`} onClose={onClose} testId="org-boss-dialog">
      <Footer busy={busy} error={error} onBack={onClose} onSave={() => void save()} label="Make manager" testId="org-boss-save" />
      {asking}
    </Modal>
  );
}

/**
 * The export's columns for this caller (spec 5.4): the directory's for everyone; start date and employment
 * type for managers and Admins; status, account and roles for Admins.
 */
export function exportColumns(access: ApiPeopleAccess | null, units: readonly ApiOrgUnit[]): CsvColumn<ApiEmployee>[] {
  const admin = isAdminOf(access);
  const cols: CsvColumn<ApiEmployee>[] = [
    { header: 'Name', value: (e) => e.fullName },
    { header: 'Job title', value: (e) => e.jobTitle },
    { header: 'Team', value: (e) => unitPathLabel(units, e.unitId, e.unitName) || null },
    { header: 'Manager', value: (e) => e.managerName },
    { header: 'Work email', value: (e) => e.workEmail },
    { header: 'Work phone', value: (e) => e.workPhone },
  ];
  if (admin || isManagerOf(access)) {
    cols.push({ header: 'Start date', value: (e) => e.employment?.startDate ?? null }, { header: 'Employment type', value: (e) => (e.employment ? (EMPLOYMENT_TYPE_LABEL[e.employment.type] ?? e.employment.type) : null) });
  }
  if (admin) {
    const roles = (e: ApiEmployee) => (e.roles ?? []).filter((r) => r !== 'employee').map((r) => ROLE_LABEL[r] ?? r);
    cols.push({ header: 'Status', value: (e) => STATUS_LABEL[e.status] }, { header: 'Account', value: (e) => (e.hr ? ACCOUNT_LABEL[e.hr.account] : null) }, { header: 'Roles', value: (e) => roles(e).join(', ') || null });
  }
  return cols;
}

const PERSONAL_COLUMNS: CsvColumn<ApiEmployeePersonalExport>[] = [
  { header: 'Date of birth', value: (p) => p.personal.dateOfBirth },
  { header: 'Private email', value: (p) => p.personal.privateEmail },
  { header: 'Private phone', value: (p) => p.personal.privatePhone },
  { header: 'Street', value: (p) => p.personal.addressStreet },
  { header: 'Postal code', value: (p) => p.personal.addressPostalCode },
  { header: 'City', value: (p) => p.personal.addressCity },
  { header: 'Country', value: (p) => p.personal.addressCountry },
  { header: 'Emergency contact', value: (p) => p.personal.emergencyContactName },
  { header: 'Emergency contact phone', value: (p) => p.personal.emergencyContactPhone },
  { header: 'Spouse', value: (p) => p.personal.spouse },
  { header: 'Children', value: (p) => p.personal.children },
  { header: 'Pets', value: (p) => p.personal.pets },
  { header: 'IBAN', value: (p) => p.bank.iban },
  { header: 'Bank', value: (p) => p.bank.bankName },
  { header: 'Foreign currency IBAN', value: (p) => (p.bank.fxSameAsIban ? p.bank.iban : p.bank.fxIban) },
  { header: 'SWIFT/BIC', value: (p) => p.bank.swiftBic },
  { header: 'Foreign currency bank', value: (p) => p.bank.fxBankName },
  { header: 'Foreign currency bank address', value: (p) => p.bank.fxBankAddress },
];

/**
 * Export CSV (Admins): the people the filters show. "Include personal details and bank accounts" reads
 * them from the server, which writes an audit entry.
 */
export function ExportDialog({ rows, offChart = 0, columns, loadPersonal, onClose, onDone }: { rows: ApiEmployee[]; offChart?: number; columns: CsvColumn<ApiEmployee>[]; loadPersonal: (ids: string[]) => Promise<ApiEmployeePersonalExport[]>; onClose: () => void; onDone: (msg: string) => void }) {
  const [personal, setPersonal] = useState(false);
  const { busy, error, save } = useSave(async () => {
    try {
      const extra = personal ? new Map((await loadPersonal(rows.map((r) => r.id))).map((p) => [p.id, p])) : null;
      const csvColumns = [...columns];
      if (extra) for (const pc of PERSONAL_COLUMNS) csvColumns.push({ header: pc.header, value: (e) => (extra.has(e.id) ? pc.value(extra.get(e.id)!) : null) });
      downloadText(datedName(personal ? 'employees-personal' : 'employees'), toCsv(rows, csvColumns));
      onDone(`Exported ${employeesLabel(rows.length)}`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, onClose);
  const check: ReactNode = (
    <label className="emo-check">
      <input type="checkbox" data-testid="org-export-personal" checked={personal} onChange={(e) => setPersonal(e.target.checked)} />
      <span className="emo-check-text">
        <b>Include personal details and bank accounts</b>
        <span>Full IBANs. The export is recorded in the audit log with your name and the number of rows.</span>
      </span>
    </label>
  );
  return (
    <Modal
      title="Export CSV"
      desc={`Exports the ${employeesLabel(rows.length)} the filters match${!offChart ? '.' : offChart === rows.length ? '. Inactive people are not on the chart.' : `, ${offChart} of them inactive and not on the chart.`}`}
      onClose={onClose}
      testId="org-export-dialog"
    >
      {check}
      <Footer busy={busy} error={error} onBack={onClose} onSave={() => void save()} label="Export" testId="org-export-save" />
    </Modal>
  );
}
