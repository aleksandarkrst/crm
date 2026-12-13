import { useState } from 'react';
import { type ApiSickLeave, SICK_STATUS_LABEL, timeOffApi } from '../../lib/timeOffApi';
import { useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { type RowAction, sickActions } from '../../store/timeOffApprovals';
import { type MenuItem, RowMenu } from '../settings/parts';
import { DetailsModal } from '../timeoff/DetailsModal';
import { sickPeriodLabel, useTimeOffNames } from '../timeoff/parts';
import { RequestDialog } from '../timeoff/RequestDialog';
import { SetEndDialog } from '../timeoff/SetEndDialog';
import { CancelSickDialog, EditSickDialog } from '../timeoff/SickDialogs';
import { Tag, type TagTone } from '../timesheet/tags';
import { Card } from './parts';

const TONE: Record<ApiSickLeave['status'], TagTone> = { reported: 'amber', confirmed: 'green', rejected: 'red', cancelled: 'grey' };
const workingDays = (n: number) => `${n} working ${n === 1 ? 'day' : 'days'}`;

/** What the row ⋯ offers on the Person page: Approve and Reject stay on Time off's Approvals (CD-577). */
type Action = Exclude<RowAction, 'approve' | 'reject' | 'pdf' | 'shorten' | 'cancelLeave'>;
const ITEM: Record<Action, { label: string; testId: string }> = {
  details: { label: 'Details', testId: 'sick-details' },
  edit: { label: 'Edit', testId: 'sick-edit' },
  end: { label: 'Set end date', testId: 'sick-end' },
  cancelSick: { label: 'Cancel sick leave', testId: 'sick-cancel' },
};
const shown = (a: RowAction): a is Action => a in ITEM;

type Open = { kind: 'details' | 'edit' | 'end' | 'cancelSick'; record: ApiSickLeave } | { kind: 'report' } | null;

/**
 * The Person page's Sick leave card (CD-169, spec 13.5; glass since CD-589, board HRM-Person): one row
 * per record with its dates, working days and status, and the row ⋯ with Details and what the API lets
 * the caller do (Set end date, Edit, Cancel sick leave, in Time off's glass dialogs). Report sick leave
 * for the person themselves, their managers and Admins (`canReport`). Someone the caller may not see
 * (the API's 404) shows no card.
 */
export function SickLeaveCard({ employeeId, canReport }: { employeeId: string; canReport: boolean }) {
  const { session } = useStore();
  const names = useTimeOffNames();
  const { data, error, reload } = useProjectsRead<ApiSickLeave[]>(true, () => timeOffApi.sickLeave.list({ employeeId }), `timeoff:sick:${employeeId}`, 'timeOffRev');
  const [open, setOpen] = useState<Open>(null);
  if (error) return null;
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const closed = (done?: boolean) => {
    setOpen(null);
    if (done) void reload();
  };
  const menu = (r: ApiSickLeave): MenuItem[] => {
    const actions = sickActions(r).filter(shown);
    return actions.map((a, i) => ({ label: ITEM[a].label, testId: ITEM[a].testId, danger: a === 'cancelSick', divider: i > 0 && a === 'cancelSick', onClick: () => setOpen({ kind: a, record: r }) }));
  };
  return (
    <Card
      title={names.sickLeave}
      testId="employee-sick-leave"
      aside={
        canReport && (
          <button type="button" className="emr-plain" onClick={() => setOpen({ kind: 'report' })} data-testid="sick-report">
            Report sick leave
          </button>
        )
      }
    >
      {!data ? (
        <p className="emr-cnote">Loading</p>
      ) : !data.length ? (
        <p className="emr-cnote">No sick leave.</p>
      ) : (
        <div data-testid="sick-leave-list">
          {data.map((r) => (
            <div key={r.id} className="emr-rowl" data-testid="sick-row" data-status={r.status}>
              <span className="emr-ct2">
                <b>{sickPeriodLabel(r)}</b>
                <span className="emr-sub">{workingDays(r.workingDays)}</span>
                {r.stillOpen && <span className="emr-sub emr-warn">Still open: check the end date</span>}
              </span>
              <Tag tone={TONE[r.status]}>{SICK_STATUS_LABEL[r.status]}</Tag>
              <RowMenu label={`Actions for sick leave ${sickPeriodLabel(r)}`} items={menu(r)} testId="sick-row-menu" buttonClass="emg-dots" />
            </div>
          ))}
        </div>
      )}
      {open?.kind === 'report' && <RequestDialog employeeId={employeeId} admin={admin} sickOnly onClose={closed} />}
      {open?.kind === 'details' && <DetailsModal item={{ kind: 'sick', sick: open.record }} onClose={() => setOpen(null)} />}
      {open?.kind === 'edit' && <EditSickDialog record={open.record} onClose={closed} />}
      {open?.kind === 'end' && <SetEndDialog record={open.record} onClose={closed} />}
      {open?.kind === 'cancelSick' && <CancelSickDialog record={open.record} onClose={closed} />}
    </Card>
  );
}
