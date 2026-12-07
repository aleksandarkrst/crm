import { useState } from 'react';
import { DateRangePicker } from '../../components/DateRangePicker';
import { type ApiSickLeave, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { dayLabel } from '../../store/timeOffRows';
import { Modal } from '../settings/parts';
import { useTimeOffNames } from './parts';

/**
 * Set the end date of an open sick leave (CD-577's spec, board TO-Sick-SetEnd; built here as both pages
 * open it: the employee on their own, CD-576 answered 6 Dec, their manager and Admins): the last sick
 * day, a single date from the first sick day on. Back and Save; an error stays in the dialog.
 */
export function SetEndDialog({ record, onClose }: { record: ApiSickLeave; onClose: (done?: boolean) => void }) {
  const { s, flash } = useStore();
  const names = useTimeOffNames();
  // One's own sick leave doesn't name the person, as Cancel leave doesn't.
  const what = `${names.sickLeave}, from ${dayLabel(record.startDate)}${record.endDate ? '' : ', still open'}`;
  const desc = s.myEmployeeId === record.employee.id ? what : `${record.employee.fullName}, ${what}`;
  const [endDate, setEndDate] = useState(record.endDate ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    if (!endDate) return setProblem('Pick the last sick day');
    if (endDate < record.startDate) return setProblem('The last sick day is on or after the first');
    setBusy(true);
    setProblem(null);
    try {
      await timeOffApi.sickLeave.update(record.id, { endDate });
      flash('End date set');
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Set the end date" desc={desc} onClose={() => !busy && onClose()} narrow testId="sick-end-dialog">
      <div className="tog-form">
        <div className="gs-label">
          <span>
            Last sick day<span className="gs-req">*</span>
          </span>
          <DateRangePicker glass single label="Last sick day" value={endDate ? { from: endDate, to: endDate } : null} month={(endDate || new Date().toISOString()).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setEndDate(r.from)} testId="sick-end-date" />
        </div>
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
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void save()} data-testid="sick-save">
          Save
        </button>
      </div>
    </Modal>
  );
}
