import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { Popover } from './Popover';
import { Chevron } from './ui';
import { useEscape } from '../screens/settings/parts';
import { fold, foldIncludes } from '../store/search';
import { initialsOf } from '../store/selectors';
import { useStore } from '../store/store';

// The glass pickers of a meeting (CD-540's New meeting dialog, reused by CD-541's meeting page):
// the company searched by name or ID, a quarter-hour time list, and the people on it with Add people.
// Each open list is the top of the glass Escape stack, so Escape closes it and not the dialog.

/** The company, searched by name or company ID (as New contact's). */
export function CompanyPick({ value, label, placeholder, companies, onPick, invalid }: { value: string; label: string; placeholder: boolean; companies: { id: string; label: string; pib: string }[]; onPick: (id: string) => void; invalid: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  const query = fold(q.trim());
  const shown = query ? companies.filter((c) => foldIncludes(c.label, query) || c.pib.replace(/\s/g, '').includes(query.replace(/\s/g, ''))) : companies;
  const close = () => {
    setOpen(false);
    setQ('');
  };
  // While the list is open it is the top of the glass Escape stack: Escape closes it, not the dialog.
  useEscape(open, () => {
    close();
    ref.current?.focus();
  });
  return (
    <div className="gs-dd" style={{ width: '100%' }}>
      <button ref={ref} type="button" className="gs-ddb" style={{ width: '100%' }} data-testid="meeting-company" data-value={value} aria-haspopup="dialog" aria-expanded={open} aria-invalid={invalid} aria-label={`Company: ${placeholder ? 'not set' : label}`} onClick={() => (open ? close() : setOpen(true))}>
        <span className={'v' + (placeholder ? ' gs-placeholder' : '')}>{label}</span>
        <Chevron />
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop" label="Pick the company" testId="meeting-company-pop">
          <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or company ID" aria-label="Search companies" data-testid="meeting-company-search" autoFocus />
          <div className="nd-list">
            {shown.map((o) => (
              <button
                key={o.id}
                type="button"
                className={'gs-opt' + (o.id === value ? ' on' : '')}
                value={o.id}
                data-testid="meeting-company-option"
                aria-current={o.id === value}
                onClick={() => {
                  onPick(o.id);
                  close();
                }}
              >
                <span>{o.label}</span>
                <span className="ok">
                  <Icon name="check" size={12} />
                </span>
              </button>
            ))}
            {!shown.length && <span className="nd-none">{query ? `No company matches “${q.trim()}”.` : 'No companies yet.'}</span>}
          </div>
        </Popover>
      )}
    </div>
  );
}

export interface TimeOpt {
  time: string;
  at: number;
  hint?: string;
}

/** A 24-hour time picked from quarter hours in a glass list that opens at the current time (End shows each length). */
export function TimePick({ value, options, onPick, label, testId, invalid }: { value: string; options: TimeOpt[]; onPick: (o: TimeOpt) => void; label: string; testId: string; invalid?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEscape(open, () => {
    setOpen(false);
    ref.current?.focus();
  });
  const at = Math.max(0, options.findIndex((o) => o.time >= value));
  useEffect(() => {
    if (!open) return;
    // Wait for the popover to be placed, then scroll the current time to the middle.
    const t = requestAnimationFrame(() => {
      const el = list.current?.children[at] as HTMLElement | undefined;
      if (el && list.current) list.current.scrollTop = el.offsetTop - list.current.clientHeight / 2 + el.offsetHeight / 2;
    });
    return () => cancelAnimationFrame(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, [open]);
  return (
    <div className="gs-dd" style={{ width: '100%' }}>
      <button ref={ref} type="button" className="gs-ddb" style={{ width: '100%' }} data-testid={testId} data-value={value} aria-haspopup="listbox" aria-expanded={open} aria-invalid={invalid} aria-label={`${label}: ${value}`} onClick={() => setOpen(!open)}>
        <span className="v nm-time">{value}</span>
        <Chevron />
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} className="gs-tokens nd-pop nm-time-pop" label={label} testId={`${testId}-list`}>
          <div ref={list} className="nd-list" role="listbox" aria-label={label}>
            {options.map((o, i) => (
              <button
                key={i}
                type="button"
                role="option"
                aria-selected={o.time === value}
                className={'gs-opt' + (o.time === value ? ' on' : '')}
                data-time={o.time}
                onClick={() => {
                  setOpen(false);
                  onPick(o);
                }}
              >
                <span>
                  {o.time}
                  {o.hint && <span className="nm-hint">{o.hint}</span>}
                </span>
                <span className="ok">
                  <Icon name="check" size={12} />
                </span>
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

/** The people on the meeting: the organizer, the team and (with a client) the company's contacts; "Add people" searches them. */
export function Participants({
  rows,
  addable,
  client,
  companyName,
  alone,
  onNewContact,
  onInvite,
}: {
  rows: { key: string; name: string; sub: string; onRemove?: () => void }[];
  addable: { key: string; name: string; sub: string; add: () => void }[];
  client: boolean;
  companyName: string | null;
  /** Nobody else is in the workspace: offer "Invite a colleague" (Employees → Team). */
  alone: boolean;
  /** Creates a contact at the meeting's company and puts them on it; null without a company. */
  onNewContact: ((c: { name: string; email: string; role: string }) => Promise<void>) | null;
  onInvite: () => void;
}) {
  const { session } = useStore();
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<{ name: string; email: string; role: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const query = fold(q.trim());
  const shown = query ? addable.filter((p) => foldIncludes(p.name, query)) : addable;
  const close = () => {
    setOpen(false);
    setQ('');
    setDraft(null);
  };
  useEscape(open, () => {
    close();
    ref.current?.focus();
  });
  const addContact = async () => {
    if (!draft?.name.trim() || !onNewContact || adding) return;
    setAdding(true);
    await onNewContact({ name: draft.name.trim(), email: draft.email.trim(), role: draft.role.trim() }).finally(() => setAdding(false));
    close();
  };
  return (
    <div className="nm-people" data-testid="meeting-participants">
      {rows.map((r) => (
        <span key={r.key} className="nm-person" data-testid="meeting-participant">
          <span className="gs-face soft" aria-hidden="true">
            {initialsOf(r.name)}
          </span>
          <span className="cl-text">
            <b>{r.name}</b>
            <span className="cl-sub">{r.sub}</span>
          </span>
          {r.onRemove && (
            <button type="button" className="gs-x plain" aria-label={`Remove ${r.name}`} onClick={r.onRemove}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </span>
      ))}
      <button ref={ref} type="button" className="gs-btn nm-add" data-testid="meeting-add-people" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        Add people
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop" label="Add people" testId="meeting-people-pop">
          <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder={client ? 'Search your team and the client' : 'Search your team'} aria-label="Search people" data-testid="meeting-people-search" autoFocus />
          <div className="nd-list">
            {shown.map((p) => (
              <button
                key={p.key}
                type="button"
                className="gs-opt"
                data-testid="meeting-people-option"
                onClick={() => {
                  p.add();
                  close();
                }}
              >
                <span className="cl-text">
                  <b>{p.name}</b>
                  <span className="cl-sub">{p.sub}</span>
                </span>
              </button>
            ))}
            {!shown.length && <span className="nd-none">{query ? `Nobody matches “${q.trim()}”.` : client && !companyName ? 'Pick the company to add its people.' : 'Everyone is already on it.'}</span>}
          </div>
          {draft ? (
            <div className="nm-new-contact" data-testid="meeting-new-contact">
              <input className="gs-input s" autoFocus placeholder="Name and surname" aria-label="Name" data-testid="meeting-new-contact-name" maxLength={200} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void addContact()} />
              <input className="gs-input s" type="email" placeholder="Email (for the minutes)" aria-label="Email" data-testid="meeting-new-contact-email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              <input className="gs-input s" placeholder="Job title" aria-label="Job title" maxLength={120} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} />
              <span className="nm-new-actions">
                <button type="button" className="gs-btn small" onClick={() => setDraft(null)}>
                  Cancel
                </button>
                <button type="button" className="gs-btn small primary" data-testid="meeting-new-contact-save" disabled={!draft.name.trim() || adding} onClick={() => void addContact()}>
                  {adding ? 'Adding' : 'Add contact'}
                </button>
              </span>
            </div>
          ) : (
            (onNewContact || alone) && (
              <div className="nm-pop-foot">
                {onNewContact && (
                  <button type="button" className="gs-opt nm-pop-add" data-testid="meeting-new-contact-open" onClick={() => setDraft({ name: q.trim(), email: '', role: '' })}>
                    <span>New contact at {companyName}</span>
                  </button>
                )}
                {alone &&
                  (admin ? (
                    <button type="button" className="gs-opt nm-pop-add" data-testid="meeting-invite-colleague" onClick={onInvite}>
                      <span>Invite a colleague</span>
                    </button>
                  ) : (
                    <span className="nd-none">Nobody else is in the workspace yet. An owner or admin can invite colleagues.</span>
                  ))}
              </div>
            )
          )}
        </Popover>
      )}
    </div>
  );
}
