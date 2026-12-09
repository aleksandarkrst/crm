import { useState } from 'react';
import { DateRangePicker } from '../../components/DateRangePicker';
import { type ApiSickLeave, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { dayLabel, days } from '../../store/timeOffRows';
import { Modal } from '../settings/parts';
import { sickPeriodLabel } from './parts';

/** The sub line of the sick leave dialogs: "Đorđe Pavlović, from 12 Oct 2026, open", or "…, 2 to 4 Feb 2026" once it has an end. */
export const sickSub = (r: Pick<ApiSickLeave, 'employee' | 'startDate' | 'endDate'>) => `${r.employee.fullName}, ${r.endDate ? sickPeriodLabel(r) : `from ${dayLabel(r.startDate)}, open`}`;

/**
 * Edit sick leave (CD-577, board TO-Sick-Edit; Admins): the first sick day while "The last day isn't
 * known yet" is ticked, the sick days (a range) when it isn't; the person's note; and "Continues the
 * previous sick leave" when the API suggests one or the record already continues one. No type: the
 * sick leave category is gone from the UI (decided 6 Dec), so a record keeps the type it has.
 */
export function EditSickDialog({ record, onClose }: { record: ApiSickLeave; onClose: (done?: boolean) => void }) {
  const { flash } = useStore();
  const [startDate, setStartDate] = useState(record.startDate);
  const [endDate, setEndDate] = useState(record.endDate ?? '');
  const [openEnded, setOpenEnded] = useState(!record.endDate);
  /** The date field holds something that isn't a date (its line shows): Save waits, as Send does in New request (#296 review). */
  const [datesBad, setDatesBad] = useState(false);
  const [note, setNote] = useState(record.note ?? '');
  const [continuationOfId, setContinuationOfId] = useState(record.continuationOfId ?? '');
  const continues = record.continuationOfId ?? record.suggestedContinuationId;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The type select (Admins) is gone since CD-577 (the backend's default type, "Sick leave", is used):
  // <Dropdown label="Type" value={typeId} options={types} onChange={setTypeId} testId="sick-type" />
  const save = async () => {
    if (datesBad) return;
    if (!startDate) return setProblem(openEnded ? 'Pick the first sick day' : 'Pick the first and last sick day');
    if (!openEnded && !endDate) return setProblem('Pick the last sick day');
    setBusy(true);
    setProblem(null);
    try {
      await timeOffApi.sickLeave.update(record.id, { startDate, endDate: openEnded ? null : endDate, note: note.trim() || null, continuationOfId: continuationOfId || null });
      flash('Sick leave saved');
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Edit sick leave" desc={sickSub(record)} onClose={() => !busy && onClose()} testId="sick-dialog">
      <div className="tog-form">
        <div className="gs-label">
          <span>{openEnded ? 'First sick day' : 'Sick days'}</span>
          <DateRangePicker
            // One field per mode: ticking "The last day isn't known yet" mounts a fresh one showing the dates Save stores.
            key={openEnded ? 'open' : 'range'}
            glass
            typeable
            single={openEnded}
            label={openEnded ? 'First sick day' : 'Sick days'}
            value={startDate ? { from: startDate, to: openEnded || !endDate ? startDate : endDate } : null}
            month={(startDate || new Date().toISOString()).slice(0, 7)}
            placeholder={openEnded ? 'dd.mm.yyyy' : 'Pick the first and last day'}
            onChange={(range) => {
              setStartDate(range.from);
              setEndDate(openEnded ? '' : range.to);
              setProblem(null);
            }}
            onClear={() => {
              setStartDate('');
              setEndDate('');
            }}
            onBad={setDatesBad}
            testId="sick-dates"
          />
          <label className="tog-check">
            <input
              type="checkbox"
              checked={openEnded}
              onChange={(e) => {
                setOpenEnded(e.target.checked);
                // Unticked again on the record's own first day: its own last day comes back, else a one-day range.
                setEndDate(e.target.checked ? '' : startDate === record.startDate && record.endDate ? record.endDate : startDate);
              }}
              data-testid="sick-open-ended"
            />
            The last day isn't known yet
          </label>
        </div>
        <label className="gs-label">
          <span>Note</span>
          <input className="gs-input" value={note} maxLength={500} placeholder="Optional" onChange={(e) => setNote(e.target.value)} data-testid="sick-note" />
        </label>
        {continues && (
          <label className="tog-check">
            <input type="checkbox" checked={!!continuationOfId} onChange={(e) => setContinuationOfId(e.target.checked ? continues : '')} data-testid="sick-continuation" />
            Continues the previous sick leave (counts toward day 31)
          </label>
        )}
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
        <button type="button" className="gs-btn primary" disabled={busy || datesBad} onClick={() => void save()} data-testid="sick-save">
          Save
        </button>
      </div>
    </Modal>
  );
}

/**
 * Cancel sick leave (CD-577, board TO-Sick-Cancel; Admins, an approved record): why, needed, and what
 * happens to interrupted time off. Back and a red "Cancel sick leave"; it then reads Cancelled.
 */
export function CancelSickDialog({ record, onClose }: { record: ApiSickLeave; onClose: (done?: boolean) => void }) {
  const { flash } = useStore();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    if (!reason.trim()) return setProblem('Say why it is cancelled');
    setBusy(true);
    setProblem(null);
    try {
      const done = await timeOffApi.sickLeave.cancel(record.id, reason.trim());
      flash(done.notRestored ? `Cancelled. ${days(done.notRestored).replace('day', 'interrupted day')} already passed and ${done.notRestored === 1 ? 'stays' : 'stay'} returned to the balance.` : 'Sick leave cancelled');
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Cancel this sick leave?" desc={sickSub(record)} onClose={() => !busy && onClose()} narrow testId="sick-cancel-dialog">
      <div className="tog-form">
        <label className="gs-label">
          <span>
            Why<span className="gs-req">*</span>
          </span>
          <input
            className="gs-input"
            value={reason}
            maxLength={300}
            placeholder="e.g. Entered for the wrong person"
            aria-invalid={!!problem}
            onChange={(e) => {
              setReason(e.target.value);
              setProblem(null);
            }}
            data-testid="sick-cancel-reason"
          />
          <span className="gs-sub">Interrupted time off days still ahead go back to their requests.</span>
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
        <button type="button" className="gs-btn red" disabled={busy} onClick={() => void save()} data-testid="sick-save">
          Cancel sick leave
        </button>
      </div>
    </Modal>
  );
}
