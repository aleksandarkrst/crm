// The 24×24 stroke icons of the 19b design (canvas "pultly.com, redesigned"), drawn as in the boards.
import type { ReactNode } from 'react';

const GLYPHS = {
  calendar: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  calendarCheck: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4M9 15l2 2 4-4" /></>,
  kanban: <><rect x="4" y="4" width="6" height="16" rx="1.5" /><rect x="14" y="4" width="6" height="10" rx="1.5" /></>,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  people: <><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2 20c0-3 3-5 6-5s6 2 6 5M14 15c3 0 8 1 8 5" /></>,
  shield: <><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M9 12l2 2 4-4" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  check: <path d="M5 12l5 5 9-10" />,
  layers: <><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>,
  sheet: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M10 3v18" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
} satisfies Record<string, ReactNode>;

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({ name, size = 18 }: { name: GlyphName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      {GLYPHS[name]}
    </svg>
  );
}

/** The control-desk mark and the "pultly" wordmark, as in the 19b nav and footer. */
export function Wordmark({ height = 30 }: { height?: number }) {
  return (
    <span className="logo">
      <svg viewBox="0 0 64 48" height={height} width={(height * 64) / 48} fill="none" aria-hidden="true">
        <path d="M14 4h48L52 34H4z" fill="#0D241C" />
        <path d="M20 28h5l2.7-8h-5z" fill="#FFFFFF" />
        <path d="M28 28h5l4-12h-5z" fill="#FFFFFF" />
        <path d="M36 28h5l5.3-16h-5z" fill="#C6F16A" />
        <rect x="4" y="39" width="36" height="5" rx="2.5" fill="#0D241C" />
      </svg>
      <b>pultly</b>
    </span>
  );
}
