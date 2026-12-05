import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEscape } from '../screens/settings/parts';

/** What a press on may not close the sheet: the block it belongs to, a list or calendar opened from it, a dialog over it, a toast. */
const KEEP = '.cal-draft, .popover, .gs-float, .gs-scrim, .gs-dialog-wrap, .overlay, .toast';
/** The presses that closed a sheet: whatever else they land on (the calendar's grid) ignores them. */
const closers = new WeakSet<Event>();
export const closedASheet = (e: Event): boolean => closers.has(e);

/**
 * A glass sheet next to an element on the page, not centred and with nothing dimmed (CD-540): the
 * New meeting sheet beside the draft block on the Calendar, as Google Calendar does it. It sits on
 * the element's right, else its left, inside the window, and follows the element as it moves,
 * scrolls or shows up again (checked every frame while open); while the element is gone (the week
 * is loading) it stays where it was. Escape (top of the glass Escape stack) and a press outside it call `onClose`.
 */
export function AnchoredSheet({ title, anchor, onClose, children, testId }: { title: string; anchor: string; onClose: () => void; children: ReactNode; testId?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEscape(true, () => close.current());

  useEffect(() => {
    let frame = 0;
    const place = () => {
      const el = box.current;
      const at = document.querySelector(anchor);
      if (!el) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!at) {
        // Nothing to sit next to: keep the place, or the middle of the window the first time.
        setPos((p) => p ?? { top: Math.max(8, (window.innerHeight - h) / 2), left: Math.max(8, (window.innerWidth - w) / 2) });
        return;
      }
      const r = at.getBoundingClientRect();
      let left = r.right + 12;
      if (left + w > window.innerWidth - 8) left = r.left - w - 12;
      if (left < 8) left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
      const top = Math.max(8, Math.min(r.top, window.innerHeight - h - 8));
      setPos((p) => (p && p.top === top && p.left === left ? p : { top, left }));
    };
    const tick = () => {
      place();
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [anchor]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || box.current?.contains(t) || t.closest?.(KEEP)) return;
      closers.add(e);
      close.current();
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);

  return createPortal(
    <div className="gs-tokens">
      <div ref={box} className="gs-sheet gs-glass cal-pop" role="dialog" aria-label={title} data-testid={testId} data-variant="pop" style={pos ?? { top: 0, left: 0, opacity: 0 }}>
        <h2>{title}</h2>
        {children}
        <button type="button" className="gs-x plain gs-sheet-x" aria-label="Close" data-testid="gs-close" onClick={() => close.current()}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </div>,
    document.body,
  );
}
