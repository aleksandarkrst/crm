import { useState } from 'react';
import { type ApiTimeOffRequest, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { Modal } from '../settings/parts';
import { periodLabel, requestTypeName, useTimeOffNames } from './parts';

/**
 * Withdraw a pending request (CD-576, board TO-Withdraw): the glass question with Back and a red
 * Withdraw. The row then reads Withdrawn and stays in the table. Test ids as the glass confirm
 * (`glass-confirm`, `gs-confirm`), so e2e's `confirmGlass` answers it. An error is a toast.
 */
export function WithdrawDialog({ request, onClose }: { request: ApiTimeOffRequest; onClose: (done?: boolean) => void }) {
  const { flash } = useStore();
  const names = useTimeOffNames();
  const [busy, setBusy] = useState(false);
  const withdraw = async () => {
    setBusy(true);
    try {
      await timeOffApi.requests.withdraw(request.id);
      flash('Request withdrawn');
      onClose(true);
    } catch (err) {
      flash(projectError(err), 6000, true);
      onClose();
    }
  };
  return (
    <Modal title="Withdraw this request?" desc={`${requestTypeName(request, names)}, ${periodLabel(request)}. The days go back to your balance; send a new request for other dates.`} onClose={() => !busy && onClose()} narrow testId="glass-confirm">
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={() => onClose()}>
          Back
        </button>
        <button type="button" className="gs-btn red" disabled={busy} data-testid="gs-confirm" autoFocus onClick={() => void withdraw()}>
          Withdraw
        </button>
      </div>
    </Modal>
  );
}
