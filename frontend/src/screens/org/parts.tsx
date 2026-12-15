import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { Chevron } from '../../components/ui';
import type { ApiEmployee } from '../../lib/api';
import { fold, foldIncludes } from '../../store/filters';
import { initialsOfEmployee } from '../../store/people';
import { initialsOf } from '../../store/selectors';
import { Confirm, useEscape } from '../settings/parts';

/** True on phones (≤700px, as the CSS): the chart becomes an indented list. */
export function usePhone(): boolean {
  const query = '(max-width: 700px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/** The data issues an Admin sees on a person card (spec 5.3): no manager, start date missing. */
export function issuesOf(e: ApiEmployee): string[] {
  const issues = e.hr?.dataIssues ?? [];
  return [issues.includes('no_manager') && 'No manager', issues.includes('no_start_date') && 'Start date missing'].filter(Boolean) as string[];
}

/** The warning on a person card (board HRM-Org): an amber round "!", its issues in the tooltip. */
export function IssueIcons({ e }: { e: ApiEmployee }) {
  const shown = issuesOf(e);
  if (!shown.length) return null;
  return (
    <span className="emo-warn" data-testid="org-issue" title={shown.join(', ')} aria-label={shown.join(', ')}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
        <path d="M12 7v6M12 17v.5" />
      </svg>
    </span>
  );
}

/** Dragging a person on the chart (spec 6.3, CD-226): the employee id travels as this type. */
export const DRAG_TYPE = 'text/x-employee';

/** A person's initials in the module's pink circle (`emg-face`). */
export function Face({ e, small }: { e: Pick<ApiEmployee, 'firstName' | 'lastName'> | { fullName: string }; small?: boolean }) {
  return (
    <span className={'emg-face' + (small ? ' sm' : '')} aria-hidden="true">
      {'firstName' in e ? initialsOfEmployee(e) : initialsOf(e.fullName)}
    </span>
  );
}

/** One person to pick: the directory row or the Org chart's employee. */
export type PickPerson = { id: string; fullName: string; jobTitle: string | null };

/**
 * The glass menu that picks one person by typing (CD-588): a search, then the people with their job
 * title, a tick on the picked one. `none` adds a first row for nobody ("No lead", "No CEO"), the empty
 * value. Escape closes it before the dialog under it.
 */
export function PersonPop({ anchor, people, value, none, label, onPick, onClose, testId, width = 300 }: { anchor: React.RefObject<HTMLElement | null>; people: readonly PickPerson[]; value: string | null; none?: string; label: string; onPick: (id: string | null) => void; onClose: () => void; testId?: string; width?: number }) {
  const [q, setQ] = useState('');
  const query = fold(q.trim());
  const shown = (query ? people.filter((p) => foldIncludes(`${p.fullName} ${p.jobTitle ?? ''}`, query)) : people).slice(0, 100);
  useEscape(true, onClose);
  const row = (id: string | null, name: string, sub: string | null, face: ReactNode) => (
    <button key={id ?? '__none'} type="button" role="option" aria-selected={id === value} className="tp-opt" data-testid="org-picker-item" data-value={id ?? ''} onClick={() => onPick(id)}>
      {face}
      <span className="tp-opt-text">
        <span className="tp-opt-name">{name}</span>
        {sub && <span className="tp-opt-sub">{sub}</span>}
      </span>
      <span className="ok">
        <Icon name="check" size={13} />
      </span>
    </button>
  );
  return (
    <Popover anchor={anchor} onClose={onClose} className="gs-tokens nd-pop tp-menu-pop" label={label} testId={testId} keepOnScroll>
      <div className="tp-menu" style={{ width }}>
        <input className="tp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" autoFocus />
        <div className="tp-list" role="listbox" aria-label={label}>
          {none && !query && row(null, none, null, null)}
          {shown.map((p) => row(p.id, p.fullName, p.jobTitle, <Face e={p} small />))}
          {!shown.length && <span className="tp-none">Nobody matches.</span>}
        </div>
      </div>
    </Popover>
  );
}

/** A glass field that picks one person with PersonPop (a unit's lead, CD-588). */
export function PersonSelect({ people, value, onChange, none, placeholder, label, testId }: { people: readonly PickPerson[]; value: string | null; onChange: (id: string | null) => void; none?: string; placeholder: string; label: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const picked = value ? people.find((p) => p.id === value) : null;
  const close = () => {
    setOpen(false);
    ref.current?.focus();
  };
  return (
    <div className="gs-dd" style={{ width: '100%' }}>
      <button ref={ref} type="button" className="gs-ddb" style={{ width: '100%' }} data-testid={testId} data-value={value ?? ''} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${picked ? picked.fullName : (none ?? 'not set')}`} onClick={() => setOpen(!open)}>
        <span className={'v' + (picked || none ? '' : ' gs-placeholder')}>{picked ? picked.fullName : (none ?? placeholder)}</span>
        <Chevron />
      </button>
      {open && (
        <PersonPop
          anchor={ref}
          people={people}
          value={value}
          none={none}
          label={label}
          testId={testId ? `${testId}-pop` : undefined}
          width={Math.max(260, (ref.current?.offsetWidth ?? 332) - 12)}
          onClose={close}
          onPick={(id) => {
            close();
            if (id !== value) onChange(id);
          }}
        />
      )}
    </div>
  );
}

type Ask = { title: string; text: ReactNode; confirmLabel: string; icon?: 'trash' | 'lock' };

/**
 * The glass confirm with Back as its grey button (the Employees sheets, CD-590): `ask(...)` resolves
 * true on the confirm button, false on Back, the X, Escape or the scrim; render `dialog` in the page.
 */
export function useBackAsk(): [(a: Ask) => Promise<boolean>, ReactNode] {
  const [open, setOpen] = useState<(Ask & { resolve: (ok: boolean) => void }) | null>(null);
  const ask = (a: Ask) => new Promise<boolean>((resolve) => setOpen({ ...a, resolve }));
  const answer = (ok: boolean) => {
    open?.resolve(ok);
    setOpen(null);
  };
  const dialog = open && <Confirm title={open.title} text={open.text} confirmLabel={open.confirmLabel} icon={open.icon ?? 'lock'} cancelLabel="Back" testId="org-ask" onConfirm={() => answer(true)} onCancel={() => answer(false)} />;
  return [ask, dialog];
}
