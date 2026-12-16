import { type ReactNode, useState } from 'react';
import { Confirm } from '../settings/parts';

interface Ask {
  title: string;
  text: ReactNode;
  confirmLabel: string;
  /** The grey button's words: "Back" in the redesigned modules (CD-589). */
  cancelLabel?: string;
  icon?: 'trash' | 'lock' | 'clock';
  testId?: string;
}

/**
 * Asking with the glass confirm on a page that has no GlassConfirmHost (CD-541, the meeting page):
 * `ask(...)` resolves true on the confirm button and false on Cancel, the X, Escape or the scrim;
 * render `dialog` somewhere in the component.
 */
export function useGlassAsk(): [(a: Ask) => Promise<boolean>, ReactNode] {
  const [open, setOpen] = useState<(Ask & { resolve: (ok: boolean) => void }) | null>(null);
  const ask = (a: Ask) => new Promise<boolean>((resolve) => setOpen({ ...a, resolve }));
  const answer = (ok: boolean) => {
    open?.resolve(ok);
    setOpen(null);
  };
  const dialog = open && <Confirm title={open.title} text={open.text} confirmLabel={open.confirmLabel} cancelLabel={open.cancelLabel} icon={open.icon} testId={open.testId} onConfirm={() => answer(true)} onCancel={() => answer(false)} />;
  return [ask, dialog];
}
