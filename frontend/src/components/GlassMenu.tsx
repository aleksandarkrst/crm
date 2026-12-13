import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEscape } from '../screens/settings/parts';

/**
 * One item of a glass menu: a 13.5 px row, an optional line under it (a contact's job title), red when
 * `danger` (Delete), ticked when `on` (the value picked now), and a divider above it with `divider`.
 * With `items` it opens a submenu in the same sheet (Team's "Change role ›", CD-590), with a row back.
 */
export type GlassMenuItem = {
  label: string;
  onClick?: () => void;
  items?: GlassMenuItem[];
  sub?: string;
  danger?: boolean;
  on?: boolean;
  disabled?: boolean;
  divider?: boolean;
  testId?: string;
};

const GAP = 6;
const MARGIN = 8;

/**
 * The CRM's glass dropdown (CD-569, Aleksandar's local check of 6 Dec): a button (⋯ unless `trigger` says
 * otherwise) that opens a rounded glass sheet with a shadow, 13.5 px rows and a tint on hover. It is portalled
 * and fixed, so no card clips it; it opens under its button (above when there's no room below), right-aligned
 * with it unless `align="start"`, and stays inside the window. It closes on a click outside, on Escape (only
 * the top overlay, so a dialog under it stays open), on scrolling the page and on a resize. Arrow keys move
 * between the rows.
 */
export function GlassMenu({
  label,
  items,
  trigger,
  buttonClass = 'gs-btn cl-more',
  testId,
  menuTestId,
  align = 'end',
  minWidth = 200,
}: {
  label: string;
  items: GlassMenuItem[];
  trigger?: ReactNode;
  buttonClass?: string;
  testId?: string;
  menuTestId?: string;
  align?: 'start' | 'end';
  minWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  // The item whose submenu is showing, by position.
  const [sub, setSub] = useState<number | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<React.CSSProperties | null>(null);
  const close = () => {
    setOpen(false);
    setSub(null);
  };
  const parent = sub === null ? null : items[sub];
  const shown = parent?.items ?? items;
  useEscape(open, () => {
    close();
    button.current?.focus();
  });

  useLayoutEffect(() => {
    if (!open) return setAt(null);
    const a = button.current?.getBoundingClientRect();
    // offsetWidth, not the bounding box: the opening animation scales the sheet down a little.
    const p = sheet.current && { width: sheet.current.offsetWidth, height: sheet.current.offsetHeight };
    if (!a || !p) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const below = a.bottom + GAP;
    const fitsBelow = below + p.height <= vh - MARGIN;
    const top = fitsBelow || a.top - GAP - MARGIN < p.height ? Math.max(MARGIN, Math.min(below, vh - MARGIN - p.height)) : a.top - GAP - p.height;
    const wanted = align === 'end' ? a.right - p.width : a.left;
    const left = Math.max(MARGIN, Math.min(wanted, vw - MARGIN - p.width));
    setAt({ top, left, transformOrigin: `${top < a.top ? 'bottom' : 'top'} ${align === 'end' ? 'right' : 'left'}` });
  }, [open, align, items.length, sub]);

  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) => !!t && (sheet.current?.contains(t as Node) || button.current?.contains(t as Node));
    const down = (e: MouseEvent) => !inside(e.target) && close();
    const scroll = (e: Event) => !sheet.current?.contains(e.target as Node) && close();
    document.addEventListener('mousedown', down);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', close);
    // The picked row (or the first one) takes the focus, so the arrows and Enter work at once.
    return () => {
      document.removeEventListener('mousedown', down);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  // The picked row (or the first one) takes the focus, so the arrows and Enter work at once; again in a submenu.
  useEffect(() => {
    if (!open) return;
    const first = sheet.current?.querySelector<HTMLButtonElement>('.glm-item.on:not(:disabled)') ?? sheet.current?.querySelector<HTMLButtonElement>('.glm-item:not(:disabled):not(.glm-back)') ?? sheet.current?.querySelector<HTMLButtonElement>('.glm-item:not(:disabled)');
    first?.focus({ preventScroll: true });
  }, [open, sub]);

  if (!items.length) return null;
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const rows = [...(sheet.current?.querySelectorAll<HTMLButtonElement>('.glm-item:not(:disabled)') ?? [])];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    rows[next]?.focus();
  };

  return (
    <>
      <button ref={button} type="button" className={buttonClass} aria-label={label} aria-haspopup="menu" aria-expanded={open} data-testid={testId} onClick={() => (open ? close() : setOpen(true))}>
        {trigger ?? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.7" />
            <circle cx="12" cy="12" r="1.7" />
            <circle cx="19" cy="12" r="1.7" />
          </svg>
        )}
      </button>
      {open &&
        createPortal(
          <div className="gs-tokens">
            <div
              ref={sheet}
              className="glm"
              role="menu"
              aria-label={label}
              data-testid={menuTestId}
              onKeyDown={move}
              // Measured first (hidden), then placed: a long list still opens above a button near the bottom.
              style={{ minWidth, ...(at ?? { top: 0, left: 0, opacity: 0, pointerEvents: 'none' }) }}
            >
              {parent && (
                <button type="button" role="menuitem" className="glm-item glm-back" data-testid="glm-back" onClick={() => setSub(null)}>
                  <span className="glm-text">
                    <span className="glm-label">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M15 5l-7 7 7 7" />
                      </svg>
                      {parent.label}
                    </span>
                  </span>
                </button>
              )}
              {parent && <span className="glm-sep" role="separator" />}
              {/* Keyed by position: two rows may carry the same label (two opportunities of one title; Bugbot on #271). */}
              {shown.map((it, i) => [
                it.divider && <span key={`sep-${i}`} className="glm-sep" role="separator" />,
                <button
                  key={`item-${i}`}
                  type="button"
                  role={it.on === undefined ? 'menuitem' : 'menuitemradio'}
                  aria-checked={it.on === undefined ? undefined : it.on}
                  aria-haspopup={it.items ? 'menu' : undefined}
                  className={'glm-item' + (it.danger ? ' red' : '') + (it.on ? ' on' : '')}
                  data-testid={it.testId}
                  disabled={it.disabled}
                  onClick={() => {
                    if (it.items) return setSub(i);
                    close();
                    it.onClick?.();
                  }}
                >
                  <span className="glm-text">
                    <span className="glm-label">{it.label}</span>
                    {it.sub && <span className="glm-sub">{it.sub}</span>}
                  </span>
                  {it.items && (
                    <span className="glm-more" aria-hidden="true">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 5l7 7-7 7" />
                      </svg>
                    </span>
                  )}
                  {it.on !== undefined && (
                    <svg className="glm-tick" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  )}
                </button>,
              ])}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
