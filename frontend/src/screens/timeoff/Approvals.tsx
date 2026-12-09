import { useState } from 'react';
import { type ApiSickLeave, type ApiTimeOffRequest, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { dayLabel } from '../../store/timeOffRows';
import { Modal } from '../settings/parts';
import { periodLabel, requestTypeName, sickPeriodLabel, useTimeOffNames } from './parts';

// Since CD-576 the Timeline (CalendarTab) is in Timeline.tsx and the sidebar's count (usePendingApprovals) in parts.tsx.

/** What Reject turns down: a pending request, or a sick leave waiting for confirmation (CD-577). */
export type RejectTarget = { kind: 'request'; request: ApiTimeOffRequest } | { kind: 'sick'; sick: ApiSickLeave };

/**
 * Reject (CD-577, board TO-Reject; spec 9.2 before): a glass dialog with the comment the employee reads,
 * needed. A request is rejected (`POST /requests/:id/reject`), a sick leave rejected with the comment as
 * its reason (`POST /sick-leave/:id/reject`, CD-584); both then read Rejected. Back and "Reject"; an
 * error stays in the dialog.
 */
export function RejectDialog({ target, onClose }: { target: RejectTarget; onClose: (done?: boolean) => void }) {
  const { flash } = useStore();
  const names = useTimeOffNames();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const person = target.kind === 'request' ? target.request.employee.fullName : target.sick.employee.fullName;
  const dates = target.kind === 'request' ? periodLabel(target.request) : sickPeriodLabel(target.sick);
  // "Ana Marković, Vacation, 2 to 6 Nov 2026"; an open sick leave "Đorđe Pavlović, Sick leave, from 12 Oct 2026".
  const sub =
    target.kind === 'request'
      ? `${person}, ${requestTypeName(target.request, names)}, ${dates}`
      : `${person}, ${names.sickLeave}, ${target.sick.endDate ? dates : `from ${dayLabel(target.sick.startDate)}`}`;
  const save = async () => {
    if (!comment.trim()) return setProblem('A comment is needed: the employee reads it');
    setBusy(true);
    setProblem(null);
    try {
      if (target.kind === 'request') await timeOffApi.requests.reject(target.request.id, comment.trim());
      else await timeOffApi.sickLeave.reject(target.sick.id, comment.trim());
      flash(`Rejected: ${person}, ${dates}`);
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Reject this request?" desc={sub} onClose={() => !busy && onClose()} narrow testId="reject-dialog">
      <div className="tog-form">
        <label className="gs-label">
          <span>
            Comment<span className="gs-req">*</span>
          </span>
          <input
            className="gs-input"
            value={comment}
            maxLength={target.kind === 'sick' ? 300 : 500}
            placeholder="Why, in a sentence the employee will read"
            aria-invalid={!!problem}
            onChange={(e) => {
              setComment(e.target.value);
              setProblem(null);
            }}
            data-testid="reject-comment"
          />
        </label>
        {problem && (
          <span className="gs-error" role="alert" data-testid="reject-problem">
            {problem}
          </span>
        )}
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={() => onClose()}>
          Back
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void save()} data-testid="reject-save">
          Reject
        </button>
      </div>
    </Modal>
  );
}
