import { useState } from 'react';
import { ADJUSTMENT_KIND_LABEL, type AdjustmentKind, timeOffApi } from '../../lib/timeOffApi';
import { projectError } from '../../store/projects';
import { useStore } from '../../store/store';
import { adjustDays, signedDays } from '../../store/timeOffBalances';
import { Dropdown, Modal } from '../settings/parts';

/**
 * Adjust balance from the Balances page's row ⋯ (CD-579, board TO-AdjustBalance): the employee card's
 * dialog in glass (the Person page uses it too since CD-589). Pool year (last year marked carry-over),
 * Type, Days and a Reason; Back and Save. Errors stay in the dialog; the toast names the days, the pool
 * and the person, and the page reads the table again.
 */
export function AdjustBalanceDialog({ employee, year, currentYear, onClose }: { employee: { id: string; fullName: string }; year: number; currentYear: number; onClose: (saved?: boolean) => void }) {
  const { flash } = useStore();
  const years = [currentYear - 1, currentYear, currentYear + 1];
  const [poolYear, setPoolYear] = useState(years.includes(year) ? year : currentYear);
  const [kind, setKind] = useState<AdjustmentKind>('correction');
  const [daysText, setDaysText] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The long placeholder doesn't fit a phone's field (375 px).
  const [phone] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 600px)').matches);
  const save = async () => {
    const n = adjustDays(daysText);
    if (n === null) return setProblem('Enter a whole number of days between -60 and 60, not 0');
    if (!reason.trim()) return setProblem('A reason is needed');
    setBusy(true);
    setProblem(null);
    try {
      await timeOffApi.adjust(employee.id, { poolYear, days: n, kind, reason: reason.trim() });
      flash(`${signedDays(n)} ${Math.abs(n) === 1 ? 'day' : 'days'} on the ${poolYear} pool of ${employee.fullName}`);
      onClose(true);
    } catch (err) {
      setProblem(projectError(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Adjust balance" desc={`${employee.fullName}. A new entry in the balance history; a wrong one is undone by an opposite one.`} onClose={() => !busy && onClose()} testId="adjust-dialog">
      <div className="tog-form tob-dialog tob-adjust">
        <div className="gs-label">
          <span>Pool year</span>
          <Dropdown
            label="Pool year"
            value={String(poolYear)}
            width="100%"
            testId="adjust-year"
            options={years.map((y) => ({ value: String(y), label: y === currentYear - 1 ? `${y} (carry-over)` : String(y) }))}
            onChange={(v) => setPoolYear(Number(v))}
          />
        </div>
        <div className="gs-label">
          <span>Type</span>
          <Dropdown label="Type" value={kind} width="100%" testId="adjust-kind" options={(Object.keys(ADJUSTMENT_KIND_LABEL) as AdjustmentKind[]).map((k) => ({ value: k, label: ADJUSTMENT_KIND_LABEL[k] }))} onChange={setKind} />
        </div>
        <label className="gs-label">
          <span>Days</span>
          <input className="gs-input" inputMode="numeric" value={daysText} placeholder={phone ? 'e.g. -5 or 2' : 'e.g. -5 for days used before Pultly, 2 for extra days'} onChange={(e) => setDaysText(e.target.value)} data-testid="adjust-days" />
        </label>
        <label className="gs-label">
          <span>
            Reason<span className="gs-req">*</span>
          </span>
          <input className="gs-input" value={reason} maxLength={300} placeholder="Do not enter health information." aria-required="true" onChange={(e) => setReason(e.target.value)} data-testid="adjust-reason" />
        </label>
        <p className="tob-note">The employee gets an email about the adjustment unless they turned "Time off balance" off.</p>
        {problem && (
          <span className="gs-error" role="alert" data-testid="adjust-error">
            {problem}
          </span>
        )}
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={() => onClose()}>
          Back
        </button>
        <button type="button" className="gs-btn primary" disabled={busy} onClick={() => void save()} data-testid="adjust-save">
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Modal>
  );
}
