import { useState } from 'react';
import { Modal } from '../settings/parts';

/**
 * Resubmit rejected days (CD-158; glass since CD-571, board TS-Resubmit): every rejected day goes
 * back to the approver, with an optional reply to the comment. An error stays in the dialog.
 */
export function ResubmitDialog({ to, onClose, onResubmit }: { /** "to your manager", or "for approval" on behalf. */ to: string; onClose: () => void; onResubmit: (reply: string | null) => Promise<string | null> }) {
  const [reply, setReply] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const resubmit = async () => {
    setBusy(true);
    const failure = await onResubmit(reply.trim() || null);
    if (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <Modal title="Resubmit rejected days?" desc={`Only the rejected days go back ${to}; the other days keep their status. A reply to the comment is optional.`} onClose={onClose} testId="ts-resubmit-dialog">
      <textarea className="gs-input" rows={3} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Reply to the comment" placeholder="Reply to the comment (optional)" data-testid="ts-resubmit-reply" />
      {error && (
        <div className="tsg-hint error" role="alert">
          {error}
        </div>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void resubmit()} data-testid="ts-resubmit-confirm">
          {busy ? 'Resubmitting…' : 'Resubmit rejected days'}
        </button>
      </div>
    </Modal>
  );
}
