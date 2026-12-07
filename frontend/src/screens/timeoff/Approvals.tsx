import { useState } from 'react';
import { Modal, ModalHeader } from '../../components/ui';
import { type ApiTimeOffRequest, TIME_OFF_TYPE_LABEL, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { periodLabel } from './parts';

// Since CD-576 the Timeline (CalendarTab) is in Timeline.tsx and the sidebar's count (usePendingApprovals) in parts.tsx.

/** Reject: the comment the employee reads (spec 9.2). */
export function RejectDialog({ request, onClose }: { request: ApiTimeOffRequest; onClose: (done?: boolean) => void }) {
  const { flash } = useStore();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    if (!comment.trim()) return setProblem('A comment is needed: the employee reads it');
    setBusy(true);
    try {
      await timeOffApi.requests.reject(request.id, comment.trim());
      flash(`Rejected: ${request.employee.fullName}, ${periodLabel(request)}`);
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal maxWidth={440} onBackdrop={() => !busy && onClose()}>
      <ModalHeader title="Reject this request?" sub={`${request.employee.fullName} · ${TIME_OFF_TYPE_LABEL[request.type]}, ${periodLabel(request)}`} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="reject-dialog">
        <label className="policy-field">
          <span className="th">Comment</span>
          <input className="form-input" value={comment} maxLength={500} placeholder="Why, in a sentence the employee will read" onChange={(e) => setComment(e.target.value)} data-testid="reject-comment" />
        </label>
        {problem && (
          <span className="emp-error" role="alert">
            {problem}
          </span>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onClose()}>
            Back
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()} data-testid="reject-save">
            Reject
          </button>
        </div>
      </div>
    </Modal>
  );
}
