import { useEffect, useState } from 'react';
import { Confirm, Modal } from '../settings/parts';

/**
 * The Timesheet page's glass confirmations (CD-571 "Confirmations"): Submit late, days without hours,
 * over the hour limit (board TS-Late: a plain sheet with Cancel and the amber primary button) and
 * removing a row with hours (`danger`: the glass delete confirm with the bin and a red button).
 * `askTimesheetConfirm` resolves true on the confirm button, false on Cancel, the ×, Escape or the
 * scrim; `<TimesheetConfirmHost />` (mounted by the page) shows it. Test ids as Settings' glass
 * confirm (`glass-confirm`, `gs-confirm`), so e2e's `confirmGlass` answers both.
 */
export interface TimesheetAsk {
  title: string;
  text?: string;
  confirmLabel: string;
  danger?: boolean;
}

type Pending = TimesheetAsk & { id: number; resolve: (ok: boolean) => void };
let next = 0;
let show: ((p: Pending) => void) | null = null;

export function askTimesheetConfirm(ask: TimesheetAsk): Promise<boolean> {
  return new Promise((resolve) => (show ? show({ ...ask, id: ++next, resolve }) : resolve(false)));
}

export function TimesheetConfirmHost() {
  const [queue, setQueue] = useState<Pending[]>([]);
  useEffect(() => {
    show = (p) => setQueue((q) => [...q, p]);
    return () => {
      show = null;
    };
  }, []);
  const ask = queue[0];
  if (!ask) return null;
  const answer = (ok: boolean) => {
    ask.resolve(ok);
    setQueue((q) => q.slice(1));
  };
  if (ask.danger) return <Confirm key={ask.id} title={ask.title} text={ask.text ?? ''} confirmLabel={ask.confirmLabel} onConfirm={() => answer(true)} onCancel={() => answer(false)} testId="glass-confirm" />;
  return (
    <Modal key={ask.id} title={ask.title} desc={ask.text} onClose={() => answer(false)} narrow testId="glass-confirm">
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={() => answer(false)}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="gs-confirm" autoFocus onClick={() => answer(true)}>
          {ask.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
