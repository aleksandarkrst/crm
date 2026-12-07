import { useEffect, useState } from 'react';
import { type ApiCopyPreview, type ApiCopyResult, timesheetApi } from '../../lib/timesheetApi';
import { projectError } from '../../store/projects';
import { Modal } from '../settings/parts';

type Mode = 'rows' | 'hours';
const choices = (maxHours: number): { id: Mode; title: string; text: string }[] => [
  { id: 'rows', title: 'Rows only', text: "Adds last week's tasks and work orders, empty." },
  { id: 'hours', title: 'Rows and hours', text: `Copies hours day by day into empty cells. Never overwrites, skips days off and days over ${maxHours} h.` },
];

/** "2 rows will be skipped: WO-1029 is completed, task T-9 is in a closed project." */
export const skippedText = (skipped: ApiCopyPreview['skipped']) => `${skipped.length} ${skipped.length === 1 ? 'row' : 'rows'} will be skipped: ${skipped.map((s) => `${s.label} ${s.reason}`).join(', ')}.`;

/**
 * Copy last week (CD-152; glass since CD-571, board TS-Copy): rows only (default) or rows and hours,
 * two choice cards; says what it skips before copying. An error stays in the dialog.
 */
export function CopyDialog({ weekStart, maxHours, employeeId, onClose, onCopied }: { weekStart: string; maxHours: number; employeeId?: string; onClose: () => void; onCopied: (result: ApiCopyResult) => void }) {
  const [mode, setMode] = useState<Mode>('rows');
  const [preview, setPreview] = useState<ApiCopyPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    timesheetApi.copyPreview(weekStart, employeeId).then(
      (p) => alive && setPreview(p),
      (err) => alive && setError(projectError(err)),
    );
    return () => {
      alive = false;
    };
  }, [weekStart, employeeId]);

  const copy = async () => {
    setBusy(true);
    try {
      onCopied(await timesheetApi.copy(weekStart, mode, employeeId));
    } catch (err) {
      setError(projectError(err));
      setBusy(false);
    }
  };
  const nothing = preview !== null && preview.rows === 0;
  return (
    <Modal title={preview ? `Copy week ${preview.fromWeek} into week ${preview.toWeek}` : 'Copy last week'} desc="Only tasks and work orders you can still log on are copied." onClose={onClose} testId="ts-copy-dialog">
      <div className="tsg-choices" role="radiogroup" aria-label="What to copy">
        {choices(maxHours).map((c) => (
          <label key={c.id} className={'tsg-choice' + (mode === c.id ? ' on' : '')} data-testid={`ts-copy-${c.id}`}>
            <input type="radio" name="ts-copy" checked={mode === c.id} onChange={() => setMode(c.id)} />
            <span className="tsg-choice-text">
              <b>{c.title}</b>
              <span className="tsg-sub">{c.text}</span>
            </span>
          </label>
        ))}
      </div>
      {error && (
        <div className="tsg-hint error" role="alert">
          {error}
        </div>
      )}
      {preview && preview.skipped.length > 0 && (
        <div className="tsg-hint" data-testid="ts-copy-skipped">
          {skippedText(preview.skipped)}
        </div>
      )}
      {nothing && <div className="tsg-hint">Last week has nothing you can still log on.</div>}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" disabled={busy || !preview || nothing} onClick={() => void copy()} data-testid="ts-copy-go">
          {busy ? 'Copying…' : 'Copy'}
        </button>
      </div>
    </Modal>
  );
}
