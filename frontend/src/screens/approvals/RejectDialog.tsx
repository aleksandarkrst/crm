import { useState } from 'react';
import { dayLabel, shortHours, type TimeFormat } from '../../lib/timesheetApi';
import { Modal } from '../settings/parts';

const checkIcon = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

/**
 * Reject (CD-573, glass): Whole week mode (board AW-RejectWeek) "Reject week 41?" with only the
 * required comment; Day by day mode (board AW-Reject) "Reject days" with a choice row per waiting day
 * ("Wed 7 Oct, 8 h", none ticked at first) and "Reject [n] days". The employee gets an email with the
 * comment. An error stays in the dialog.
 */
export function RejectDialog({
  weekNumber,
  waiting,
  dayMode,
  firstName,
  format,
  onClose,
  onReject,
}: {
  weekNumber: number;
  /** The waiting (submitted) days with their hours. */
  waiting: { date: string; minutes: number }[];
  dayMode: boolean;
  firstName: string;
  format: TimeFormat;
  onClose: () => void;
  /** Whole week mode: `dates` undefined. Resolves an error to show, or null when done. */
  onReject: (comment: string, dates?: string[]) => Promise<string | null>;
}) {
  const [comment, setComment] = useState('');
  const [ticked, setTicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = !!comment.trim() && (!dayMode || ticked.length > 0);
  const n = ticked.length;
  const label = dayMode ? `Reject ${n} ${n === 1 ? 'day' : 'days'}` : 'Reject week';

  const reject = async () => {
    if (!ready) return;
    setBusy(true);
    const failure = await onReject(
      comment.trim(),
      dayMode ? waiting.map((d) => d.date).filter((d) => ticked.includes(d)) : undefined,
    );
    if (failure) {
      setError(failure);
      setBusy(false);
    }
  };
  const toggle = (date: string) => setTicked((t) => (t.includes(date) ? t.filter((x) => x !== date) : [...t, date]));

  return (
    <Modal
      title={dayMode ? 'Reject days' : `Reject week ${weekNumber}?`}
      desc={dayMode ? `${firstName} can edit only the rejected days and resubmit them. They get an email with your comment.` : `All of ${firstName}'s waiting days go back to them to correct and resubmit. They get an email with your comment.`}
      onClose={onClose}
      testId="ap-reject-dialog"
    >
      {dayMode && (
        <div className="gs-label aw-days" role="group" aria-label="Waiting days">
          <span>Waiting days</span>
          {waiting.map((d) => {
            const on = ticked.includes(d.date);
            return (
              <button key={d.date} type="button" className={'gs-check aw-day-option' + (on ? ' on' : '')} aria-pressed={on} data-testid="ap-reject-day-option" data-date={d.date} onClick={() => toggle(d.date)}>
                <span className="box">{checkIcon}</span>
                {dayLabel(d.date)}, {shortHours(d.minutes, format)} h
              </button>
            );
          })}
          <span className="gs-sub aw-days-note">The other waiting days stay waiting; approve them with Approve all.</span>
        </div>
      )}
      <label className="gs-label">
        <span>
          Comment
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        </span>
        <textarea className="gs-input" rows={3} maxLength={1000} autoFocus={!dayMode} value={comment} onChange={(e) => setComment(e.target.value)} aria-required="true" data-testid="ap-reject-comment" />
      </label>
      {error && (
        <div className="tsg-hint error" role="alert">
          {error}
        </div>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="gs-btn primary"
          disabled={busy || !ready}
          title={ready ? undefined : dayMode ? 'Tick at least one day and write a comment' : 'Write a comment'}
          onClick={() => void reject()}
          data-testid="ap-reject-confirm"
        >
          {busy ? 'Rejecting…' : label}
        </button>
      </div>
    </Modal>
  );
}
