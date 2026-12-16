import { useEffect, useState } from 'react';
import type { ApiEmployeeCard, LeavingReason } from '../../lib/api';
import { LEAVING_REASON_LABEL } from '../../store/employeeCard';
import { useStore } from '../../store/store';
import { Dropdown, Modal } from '../settings/parts';
import { DateField, todayIso } from './parts';

/**
 * Dialogs of the Person page (CD-140; glass since CD-589, board HRM-Person-Deactivate): Deactivate,
 * Reactivate and Cancel leaving, with Back and the action. Invite and Link were removed by CD-226.
 */

function Actions({ onBack, label, busy, disabled, onConfirm, danger, testId }: { onBack: () => void; label: string; busy: boolean; disabled?: boolean; onConfirm: () => void; danger?: boolean; testId: string }) {
  return (
    <div className="gs-sheet-actions">
      <button type="button" className="gs-btn" disabled={busy} onClick={onBack}>
        Back
      </button>
      <button type="button" className={danger ? 'gs-btn red' : 'gs-btn primary'} disabled={busy || disabled} onClick={onConfirm} data-testid={testId}>
        {busy ? 'Working' : label}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ Deactivate (spec 4.8)

const REASONS: { value: LeavingReason | ''; label: string }[] = [{ value: '', label: 'Not given' }, ...(Object.entries(LEAVING_REASON_LABEL) as [LeavingReason, string][]).map(([value, label]) => ({ value, label }))];

/** "Ana Marković, Sales Manager" in the pickers (no middle dot, CD-589). */
const personLabel = (p: { fullName: string; jobTitle?: string | null }) => (p.jobTitle ? `${p.fullName}, ${p.jobTitle}` : p.fullName);

export function DeactivateDialog({ card, onClose }: { card: ApiEmployeeCard; onClose: () => void }) {
  const { s, employeeCard } = useStore();
  const ensure = employeeCard.ensurePickers;
  useEffect(() => void ensure(), [ensure]);
  const people = (s.peoplePickers?.employees ?? []).filter((e) => e.id !== card.id && e.status !== 'inactive');
  // A person leads at most one unit: those who lead another aren't offered as the new lead.
  const leads = new Set((s.peoplePickers?.units ?? []).map((u) => u.leadEmployeeId).filter(Boolean));
  const [lastDay, setLastDay] = useState(todayIso());
  const [reason, setReason] = useState<LeavingReason | ''>('');
  // Default: the leaving person's own manager (skip level), else nobody.
  const [manager, setManager] = useState<string>(card.manager?.id ?? '');
  // The new lead of the unit they lead (CD-226); the people who lead nothing else.
  const [newLead, setNewLead] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const future = lastDay > todayIso();
  const managers = [{ value: '', label: 'No manager' }, ...(card.manager && !people.some((p) => p.id === card.manager!.id) ? [{ value: card.manager.id, label: card.manager.fullName }] : []), ...people.map((p) => ({ value: p.id, label: personLabel(p) }))];
  const newLeads = [{ value: '', label: 'Nobody' }, ...people.filter((p) => !leads.has(p.id)).map((p) => ({ value: p.id, label: personLabel(p) }))];
  const close = () => !busy && onClose();
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await employeeCard.deactivate(card.id, {
      lastWorkingDay: lastDay,
      reason: reason || null,
      ...(card.directReports.length ? { reportsManagerId: manager || null } : {}),
      ...(card.leadsUnit ? { unitLeads: [{ unitId: card.leadsUnit.id, employeeId: newLead || null }] } : {}),
    });
    setBusy(false);
    if ('error' in r) setError(r.error);
    else onClose();
  };
  return (
    <Modal title={`Deactivate ${card.fullName}`} desc="For someone leaving the company. Their access ends and their reports move to a new manager." onClose={close} testId="deactivate-dialog">
      <div className="emr-dialog">
        <div className="emr-two">
          <div className="gs-label">
            <span>
              Last working day<span className="gs-req">*</span>
            </span>
            <DateField label="Last working day" value={lastDay} onChange={setLastDay} clearable testId="deactivate-last-day" />
          </div>
          <div className="gs-label">
            <span>Reason</span>
            <Dropdown label="Reason" value={reason} options={REASONS} width="100%" onChange={setReason} testId="deactivate-reason" />
          </div>
        </div>
        {card.directReports.length > 0 && (
          <div className="gs-label">
            <span>New manager for {card.directReports.length === 1 ? card.directReports[0]!.fullName : `${card.directReports.length} direct reports`}</span>
            <Dropdown label="New manager" value={manager} options={managers} width="100%" onChange={setManager} testId="deactivate-manager" />
          </div>
        )}
        {card.leadsUnit && (
          <div className="gs-label">
            <span>New lead of {card.leadsUnit.name}</span>
            <Dropdown label="New lead" value={newLead} options={newLeads} width="100%" onChange={setNewLead} testId="deactivate-lead" />
          </div>
        )}
        <div className="emi-hint-box">
          {future
            ? `${card.fullName} keeps access and stays the manager of their reports until then. The changes apply at 00:05 the day after the last working day.`
            : `${card.fullName} becomes inactive now${card.account === 'linked' ? ' and loses access to the workspace' : ''}.`}
        </div>
        {error && (
          <span className="gs-error" role="alert">
            {error}
          </span>
        )}
      </div>
      <Actions onBack={close} label={future ? 'Schedule' : 'Deactivate'} busy={busy} disabled={!lastDay} danger onConfirm={() => void submit()} testId="deactivate-confirm" />
    </Modal>
  );
}

// ------------------------------------------------------------------ Reactivate and Cancel leaving (spec 4.8)

export function ReactivateDialog({ card, onClose }: { card: ApiEmployeeCard; onClose: () => void }) {
  const { employeeCard } = useStore();
  const inactive = card.status === 'inactive';
  const [start, setStart] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => !busy && onClose();
  const submit = async () => {
    setBusy(true);
    const r = await employeeCard.reactivate(card.id, inactive ? start : undefined);
    setBusy(false);
    if ('error' in r) setError(r.error);
    else onClose();
  };
  return (
    <Modal
      title={inactive ? `Reactivate ${card.fullName}` : `Cancel ${card.fullName}'s leaving`}
      desc={inactive ? 'For a rehire. The previous period stays in the history. They have no account until you invite them again.' : 'They stay active; nothing changes on their last working day.'}
      onClose={close}
      narrow={!inactive}
      testId="reactivate-dialog"
    >
      {(inactive || error) && (
        <div className="emr-dialog">
          {inactive && (
            <div className="gs-label">
              <span>
                New employment start date<span className="gs-req">*</span>
              </span>
              <DateField label="New employment start date" value={start} onChange={setStart} clearable testId="reactivate-start" />
            </div>
          )}
          {error && (
            <span className="gs-error" role="alert">
              {error}
            </span>
          )}
        </div>
      )}
      <Actions onBack={close} label={inactive ? 'Reactivate' : 'Cancel leaving'} busy={busy} disabled={inactive && !start} onConfirm={() => void submit()} testId="reactivate-confirm" />
    </Modal>
  );
}
