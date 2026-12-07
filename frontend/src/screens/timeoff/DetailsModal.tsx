import type { ReactNode } from 'react';
import { type ApiSickLeave, type ApiTimeOffHistoryEntry, type ApiTimeOffRequest, DECISION_STATE_LABEL, decisionStatusLabel, timeOffApi } from '../../lib/timeOffApi';
import { useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { dayLabel, days, requestedLabel } from '../../store/timeOffRows';
import { Modal } from '../settings/parts';
import { periodLabel, requestTypeName, sickPeriodLabel, sickStatus, StatusTag, useTimeOffNames } from './parts';

/** What Details shows: a time off request or a sick leave record. */
export type DetailsItem = { kind: 'request'; request: ApiTimeOffRequest } | { kind: 'sick'; sick: ApiSickLeave };

/**
 * Details (CD-576, boards TO-Details, TO-Details-Sick; shared with Approvals, CD-577): a glass modal
 * titled with the person's name and a two-column list of what is worth reading, each row only when it
 * has a value: the type, dates, working days, status, who decides or decided, when it was requested,
 * the note as the person wrote it, the approver's comment, the vacation decision, who recorded it,
 * interrupted days and, for sick leave, day 31. No buttons on My time off; Approvals passes Reject and
 * Approve in `actions`.
 */
export function DetailsModal({ item, onClose, actions }: { item: DetailsItem; onClose: () => void; actions?: ReactNode }) {
  const { s } = useStore();
  const names = useTimeOffNames();
  // Who decided a request that was decided and then changed (cancelled, shortened): its history says (CD-576 review).
  const request = item.kind === 'request' ? item.request : null;
  const needsHistory = !!request && !request.recorded && request.status !== 'pending' && request.status !== 'withdrawn';
  const history = useProjectsRead<{ history: ApiTimeOffHistoryEntry[] }>(needsHistory, () => timeOffApi.requests.get(request!.id), `timeoff:request:${request?.id ?? ''}`, 'timeOffRev').data?.history;
  const rows: [string, ReactNode][] = [];
  const add = (label: string, value: ReactNode) => {
    if (value !== null && value !== undefined && value !== '') rows.push([label, value]);
  };
  if (item.kind === 'request') {
    const r = item.request;
    add('Request type', requestTypeName(r, names));
    add('Dates', periodLabel(r));
    add('Working days', String(r.workingDays));
    add('Status', <StatusTag status={r.status} />);
    // Pending: who decides. Decided: who decided (not who cancelled it later). Recorded: "Recorded by" says it once; withdrawn: nobody decided.
    add('Approver', r.recorded || r.status === 'withdrawn' ? null : r.status === 'pending' ? approverOf(r) : (deciderOf(history) ?? (r.status === 'cancelled' ? null : r.decidedBy?.name)));
    add('Requested', requestedLabel(r.submittedAt, s.workspace?.timezone));
    add('Note', r.note);
    add('Comment', r.recorded ? null : r.decisionComment);
    if (r.decision) {
      const d = r.decision;
      add('Decision', `${d.number}${d.version > 1 ? `, version ${d.version}` : ''}, ${d.state === 'valid' ? decisionStatusLabel(d) : DECISION_STATE_LABEL[d.state]}`);
    }
    add('Recorded by', r.recorded ? `${r.decidedBy?.name ?? 'An Admin'}${r.recordReason ? `: ${r.recordReason}` : ''}` : null);
    const interrupted = r.days.filter((d) => d.state === 'interrupted').length;
    add('Interrupted', interrupted ? `${days(interrupted)} interrupted by sick leave, back in the balance` : null);
  } else {
    const r = item.sick;
    const status = sickStatus(r.status);
    add('Request type', names.sickLeave);
    add('Dates', sickPeriodLabel(r));
    add('Working days', String(r.workingDays));
    add('Status', <StatusTag status={status} />);
    // A sick leave waits for an Admin to confirm it; once confirmed, who confirmed it (`confirmedBy`, from the v1.0.6 backend).
    const confirmedBy = (r as ApiSickLeave & { confirmedBy?: { name: string } | null }).confirmedBy?.name;
    add('Approver', status === 'pending' ? 'The Admins' : status === 'approved' || status === 'cancelled' ? confirmedBy : null);
    add('Note', r.note);
    add('Comment', status === 'cancelled' || status === 'rejected' ? r.cancelReason : null);
    add('Interrupted', r.interruptedDays ? `${days(r.interruptedDays)} interrupted by sick leave, back in the balance` : null);
    add('Day 31', r.day31 && status !== 'cancelled' && status !== 'rejected' ? `From ${dayLabel(r.day31)} (RFZO)` : null);
  }
  const name = item.kind === 'request' ? item.request.employee.fullName : item.sick.employee.fullName;
  return (
    <Modal title={name} onClose={onClose} testId="request-details-modal">
      <div className="tog-details">
        {rows.map(([label, value]) => (
          <div key={label} className="tog-details-row" data-field={label}>
            <span className="tog-details-label">{label}</span>
            <span className="tog-details-value">{value}</span>
          </div>
        ))}
      </div>
      {actions && <div className="gs-sheet-actions">{actions}</div>}
    </Modal>
  );
}

/** Who approved or rejected a request: the person behind its last status change to approved or rejected. */
function deciderOf(history: ApiTimeOffHistoryEntry[] | undefined): string | null {
  const decided = (history ?? []).filter((h) => h.field === 'status' && (h.newValue === 'approved' || h.newValue === 'rejected') && h.actor);
  decided.sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  return decided[0]?.actor?.name ?? null;
}

/** Who decides a pending request: the approver's name, or "The Admins". */
function approverOf(r: ApiTimeOffRequest): string | null {
  const a = r.approver;
  if (!a) return null;
  if (a.kind === 'admins' || !a.approvers.length) return 'The Admins';
  return a.approvers.map((x) => x.fullName).join(', ');
}
