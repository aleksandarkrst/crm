import { useState } from 'react';
import { DateRangePicker } from '../../components/DateRangePicker';
import { type ApiTimeOffRequest, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { Modal } from '../settings/parts';
import { periodLabel, requestTypeName, useTimeOffNames } from './parts';

/** The day before `iso` (yyyy-mm-dd): the last day the new end can be. */
const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * Shorten leave that has started (CD-577's spec, board TO-Shorten; built here as both pages open it):
 * the new last day (the standard date field, from the first day to the day before the current last
 * one) and a comment, both needed. Back and "Shorten"; an error stays in the dialog.
 */
export function ShortenDialog({ request, onClose }: { request: ApiTimeOffRequest; onClose: (done?: boolean) => void }) {
  const { flash } = useStore();
  const names = useTimeOffNames();
  const [endDate, setEndDate] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    if (!endDate || endDate >= request.endDate || endDate < request.startDate) return setProblem('Pick a new last day before the current one');
    if (!comment.trim()) return setProblem('A comment is needed');
    setBusy(true);
    setProblem(null);
    try {
      await timeOffApi.requests.shorten(request.id, endDate, comment.trim());
      flash('Leave shortened; the days after the new end are back in the balance');
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Shorten this leave" desc={`${request.employee.fullName}, ${requestTypeName(request, names)}, ${periodLabel(request)}`} onClose={() => !busy && onClose()} narrow testId="shorten-dialog">
      <div className="tog-form">
        <div className="gs-label">
          <span>
            New last day<span className="gs-req">*</span>
          </span>
          <DateRangePicker glass single label="New last day" value={endDate ? { from: endDate, to: endDate } : null} month={request.endDate.slice(0, 7)} min={request.startDate} max={dayBefore(request.endDate)} placeholder="dd.mm.yyyy" onChange={(r) => setEndDate(r.from)} testId="shorten-end" />
        </div>
        <label className="gs-label">
          <span>
            Comment<span className="gs-req">*</span>
          </span>
          <input className="gs-input" value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} data-testid="change-comment" />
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
          Shorten
        </button>
      </div>
    </Modal>
  );
}
