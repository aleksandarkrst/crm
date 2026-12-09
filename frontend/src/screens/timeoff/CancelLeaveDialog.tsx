import { useState } from 'react';
import { type ApiTimeOffRequest, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { todayIso } from '../../store/selectors';
import { useStore } from '../../store/store';
import { Modal } from '../settings/parts';
import { periodLabel, requestTypeName, useTimeOffNames } from './parts';

/** Working days (Monday to Friday) from `from` up to but not including `to`, for the five-day note (A8). */
export const weekdaysUntil = (from: string, to: string) => {
  let n = 0;
  for (let t = Date.parse(`${from}T00:00:00Z`); t < Date.parse(`${to}T00:00:00Z`); t += 86_400_000) if (![0, 6].includes(new Date(t).getUTCDay())) n++;
  return n;
};

/**
 * Cancel approved leave before it starts (CD-576, board TO-Cancel; spec 9.4 before): the comment is
 * optional on one's own leave and needed on someone else's, whose name then leads the sub line; when
 * someone else cancels it fewer than five working days before the start, the Labor Law note (A8), and
 * it can still be saved. Back and "Cancel leave"; an error stays in the dialog.
 */
export function CancelLeaveDialog({ request, onClose }: { request: ApiTimeOffRequest; onClose: (done?: boolean) => void }) {
  const { s, flash } = useStore();
  const names = useTimeOffNames();
  const own = s.myEmployeeId === request.employee.id;
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Today on the workspace's clock, not the UTC date (review of #295).
  const today = todayIso(s.workspace?.timezone);
  const lateNotice = !own && weekdaysUntil(today, request.startDate) < 5;
  const what = `${requestTypeName(request, names)}, ${periodLabel(request)}`;
  const save = async () => {
    if (!own && !comment.trim()) return setProblem('A comment is needed');
    setBusy(true);
    setProblem(null);
    try {
      await timeOffApi.requests.cancel(request.id, comment.trim() || null);
      flash('Leave cancelled; the days are back in the balance');
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Cancel this leave?" desc={own ? what : `${request.employee.fullName}, ${what}`} onClose={() => !busy && onClose()} narrow testId="cancel-dialog">
      <div className="tog-form">
        {lateNotice && <span className="tog-sub tog-warn">The Labor Law allows the employer to change the time of leave at the latest 5 working days before it starts.</span>}
        <label className="gs-label">
          <span>{own ? 'Comment (optional)' : <>Comment<span className="gs-req">*</span></>}</span>
          <input className="gs-input" value={comment} maxLength={500} aria-invalid={!!problem} onChange={(e) => setComment(e.target.value)} data-testid="change-comment" />
        </label>
        {problem && (
          <span className="gs-error" role="alert">
            {problem}
          </span>
        )}
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={() => onClose()}>
          Back
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void save()} data-testid="change-save">
          Cancel leave
        </button>
      </div>
    </Modal>
  );
}
