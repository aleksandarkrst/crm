import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { titleToSave } from '../../store/projectPage';

/** Inline fields of the record pages (project, task): ghost inputs that save on blur. */

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field-row">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

/** A number that saves when it loses focus (Enter too); empty clears it; Escape puts the saved value back. */
export function NumberField({
  value,
  onSave,
  label,
  testId,
  disabled,
  step,
  placeholder,
  className = 'ghost ghost-sm',
}: {
  value: string | null;
  onSave: (v: number | null) => Promise<boolean>;
  label: string;
  testId?: string;
  disabled?: boolean;
  step: number;
  placeholder?: string;
  /** The glass pages pass `gs-input s` (CD-565). */
  className?: string;
}) {
  const shown = value == null ? '' : String(Number(value));
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = async () => {
    const trimmed = draft.trim();
    if (trimmed === shown) return;
    const next = trimmed === '' ? null : Number(trimmed);
    if (next !== null && (!Number.isFinite(next) || next < 0)) return setDraft(shown);
    if (!(await onSave(next))) setDraft(shown);
  };
  return (
    <input
      className={className}
      type="number"
      min={0}
      step={step}
      aria-label={label}
      data-testid={testId}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(shown);
      }}
      style={{ flex: 1, minWidth: 0 }}
    />
  );
}

/** Text that saves when it loses focus (Enter too, unless multi-line); Escape puts the saved value back. */
export function TextField({
  value,
  onSave,
  label,
  className,
  testId,
  disabled,
  placeholder,
  maxLength,
  multiline,
  required,
}: {
  value: string;
  onSave: (v: string) => Promise<boolean>;
  label: string;
  className: string;
  testId?: string;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  required?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = async () => {
    const next = draft.trim();
    if (next === value.trim()) return setDraft(value);
    if (required && !next) return setDraft(value);
    if (!(await onSave(next))) setDraft(value);
  };
  const common = {
    className,
    'aria-label': label,
    'data-testid': testId,
    value: draft,
    disabled,
    placeholder,
    maxLength,
    onBlur: () => void commit(),
  };
  return multiline ? (
    <textarea {...common} rows={3} style={{ resize: 'vertical', lineHeight: 1.5, flex: 1 }} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setDraft(value)} />
  ) : (
    <input
      {...common}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
}

/**
 * A record's name, edited in place (project, task): one line of text that wraps onto more lines instead of being cut
 * at the right edge (CD-565 QA on staging; Aleksandar: titles wrap at 375 px). A text box as tall as its lines, so it
 * can't be an <input>. Required: emptied, the saved name comes back. Leaving it or Enter saves (Enter never adds a line
 * break, and a pasted one becomes a space); Escape puts the saved name back. Read-only when `disabled`.
 */
export function TitleField({
  value,
  onSave,
  label,
  testId,
  disabled,
  maxLength = 200,
  className = 'pj-title',
}: {
  value: string;
  onSave: (v: string) => Promise<boolean>;
  label: string;
  testId?: string;
  disabled?: boolean;
  maxLength?: number;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setDraft(value), [value]);
  // As tall as its lines: measured after every change, when its width changes (window, phone turned) and once the
  // display font has loaded. Measuring needs height auto for a moment, which can make the page shorter: the scroll
  // position stays.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const y = window.scrollY;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
      if (window.scrollY !== y) window.scrollTo(window.scrollX, y);
    };
    fit();
    // Only a new width changes the lines; reacting to our own height change would loop.
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [draft]);
  const commit = async () => {
    // Nothing to save when emptied or when only the spacing differs from the saved name (store/projectPage.ts).
    const next = titleToSave(draft, value);
    if (next === null) return setDraft(value);
    if (!(await onSave(next))) setDraft(value);
  };
  return (
    <textarea
      ref={box}
      rows={1}
      className={className}
      aria-label={label}
      data-testid={testId}
      value={draft}
      disabled={disabled}
      aria-required="true"
      enterKeyHint="done"
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value.replace(/[\r\n]+/g, ' '))}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
}
