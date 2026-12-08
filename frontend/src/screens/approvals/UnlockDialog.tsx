import { useState } from 'react';
import { dayLabel } from '../../lib/timesheetApi';
import { Modal } from '../settings/parts';

/**
 * Unlock an approved day (CD-159; glass since CD-573, board AW-Unlock): Admins only. The day goes back
 * to the employee as Rejected; the reason (10 to 1,000 characters) goes to them and the approver.
 * A short reason is said under the field; an API error stays in the dialog.
 */
export function UnlockDialog({ date, firstName, onClose, onUnlock }: { date: string; firstName: string; onClose: () => void; onUnlock: (reason: string) => Promise<string | null> }) {
  const [reason, setReason] = useState('');
  const [short, setShort] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unlock = async () => {
    if (reason.trim().length < 10) {
      setShort(true);
      return;
    }
    setBusy(true);
    const failure = await onUnlock(reason.trim());
    if (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <Modal title={`Unlock ${dayLabel(date)}?`} desc={`The day goes back to ${firstName} as Rejected, to correct and resubmit. ${firstName} and the approver get an email with your reason.`} onClose={onClose} testId="ap-unlock-dialog">
      <label className="gs-label">
        <span>
          Reason
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        </span>
        <textarea
          className="gs-input"
          rows={3}
          maxLength={1000}
          autoFocus
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (e.target.value.trim().length >= 10) setShort(false);
          }}
          aria-required="true"
          aria-invalid={short || undefined}
          placeholder="Payroll found 2 h on the wrong work order"
          data-testid="ap-unlock-reason"
        />
        {short && (
          <span className="gs-error" role="alert" data-testid="ap-unlock-error">
            Give a reason of at least 10 characters
          </span>
        )}
      </label>
      <span className="gs-sub">Only Admins can unlock.</span>
      {error && (
        <div className="tsg-hint error" role="alert">
          {error}
        </div>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void unlock()} data-testid="ap-unlock-confirm">
          {busy ? 'Unlocking…' : 'Unlock day'}
        </button>
      </div>
    </Modal>
  );
}
