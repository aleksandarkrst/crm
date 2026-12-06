import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { Popover } from './Popover';
import { Chevron } from './ui';
import { useEscape } from '../screens/settings/parts';
import { isWholeTime, parseTime } from '../store/meetingTime';
import { fold, foldIncludes } from '../store/search';
import { initialsOf } from '../store/selectors';
import { useStore } from '../store/store';

// The glass pickers of a meeting (CD-540's New meeting dialog, reused by CD-541's meeting page):
// the company searched by name or ID, a time typed or picked from a quarter-hour list, and the people
// on it with Add people.
// Each open list is the top of the glass Escape stack, so Escape closes it and not the dialog.

/** The company, searched by name or company ID (as New contact's; New project's too, CD-564, with its own `testId`). */
export function CompanyPick({ value, label, placeholder, companies, onPick, invalid, testId = 'meeting-company' }: { value: string; label: string; placeholder: boolean; companies: { id: string; label: string; pib: string }[]; onPick: (id: string) => void; invalid: boolean; testId?: string }) {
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
      <button ref={ref} type="button" className="gs-ddb" style={{ width: '100%' }} data-testid={testId} data-value={value} aria-haspopup="dialog" aria-expanded={open} aria-invalid={invalid} aria-label={`Company: ${placeholder ? 'not set' : label}`} onClick={() => (open ? close() : setOpen(true))}>
        <span className={'v' + (placeholder ? ' gs-placeholder' : '')}>{label}</span>
        <Chevron />
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop" label="Pick the company" testId={testId + '-pop'}>
          <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or company ID" aria-label="Search companies" data-testid={testId + '-search'} autoFocus />
          <div className="nd-list">
            {shown.map((o) => (
              <button
                key={o.id}
                type="button"
                className={'gs-opt' + (o.id === value ? ' on' : '')}
                value={o.id}
                data-testid={testId + '-option'}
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

/**
 * A 24-hour time, typed or picked (CD-541, Aleksandar: typing is faster sometimes). The field takes
 * "09:30", "9:30", "930", "9.30" or "9" and keeps it on Enter, Tab or a click elsewhere (a time
 * typed out in full, as it is typed); something that isn't a time goes back to the time before,
 * with a line saying how to type one. A click in the field, or ↓, opens the quarter-hour list at
 * the current time (End shows each length); typing scrolls it to the time typed. `typed` turns a
 * typed time into its moment (any minute, not only quarter hours); without it only the listed times
 * are taken.
 */
export function TimePick({ value, options, onPick, label, testId, invalid, typed }: { value: string; options: TimeOpt[]; onPick: (o: TimeOpt) => void; label: string; testId: string; invalid?: boolean; typed?: (time: string) => TimeOpt | null }) {
  const [open, setOpen] = useState(false);
  // What is being typed; null shows the time.
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEscape(open, () => {
    setOpen(false);
    setText(null);
  });
  const shown = text ?? value;
  const near = (time: string) => Math.max(0, options.findIndex((o) => o.time >= time));
  const scrollTo = (i: number) => {
    const el = list.current?.children[i] as HTMLElement | undefined;
    if (el && list.current) list.current.scrollTop = el.offsetTop - list.current.clientHeight / 2 + el.offsetHeight / 2;
  };
  useEffect(() => {
    if (!open) return;
    // Wait for the popover to be placed, then scroll the time typed (opened by typing), else the current one, to the middle.
    const t = requestAnimationFrame(() => scrollTo(near((text !== null && parseTime(text)) || value)));
    return () => cancelAnimationFrame(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, [open]);
  const toOpt = (time: string) => typed?.(time) ?? options.find((o) => o.time === time) ?? null;
  /** Keeps what was typed when it is a time; otherwise back to the time before, and says how. */
  const commit = (raw: string | null) => {
    setText(null);
    if (raw === null || raw.trim() === value) return;
    const time = parseTime(raw);
    const o = time ? toOpt(time) : null;
    setBad(!o);
    if (o && o.time !== value) onPick(o);
  };
  const pick = (o: TimeOpt) => {
    setOpen(false);
    setText(null);
    setBad(false);
    onPick(o);
  };
  return (
    <div className="gs-dd mp-timefield" style={{ width: '100%' }}>
      <div ref={box} className={'mp-timebox' + (open ? ' open' : '')}>
        <input
          ref={input}
          className="gs-input nm-time"
          data-testid={testId}
          data-value={value}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${testId}-list`}
          aria-invalid={invalid || bad}
          aria-label={label}
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          placeholder="HH:MM"
          value={shown}
          // The time is selected on entering the field, so typing replaces it.
          onFocus={(e) => e.target.select()}
          onMouseUp={(e) => e.preventDefault()}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            setBad(false);
            setOpen(true);
            const time = parseTime(raw);
            if (time) requestAnimationFrame(() => scrollTo(near(time)));
            // "09:30" typed out in full counts at once.
            if (isWholeTime(raw)) {
              const o = toOpt(parseTime(raw)!);
              if (o && o.time !== value) onPick(o);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit(text);
              setOpen(false);
            } else if (e.key === 'ArrowDown' && !open) {
              e.preventDefault();
              setOpen(true);
            } else if (e.key === 'Tab') setOpen(false);
          }}
          onBlur={() => commit(text)}
        />
        <button type="button" className="mp-timechev" tabIndex={-1} aria-label={`Pick the ${label.toLowerCase()} time`} data-testid={`${testId}-open`} onClick={() => (open ? setOpen(false) : (setOpen(true), input.current?.focus()))}>
          <Chevron />
        </button>
      </div>
      {bad && (
        <span className="gs-error" role="alert" data-testid={`${testId}-error`}>
          Type a time like 09:30.
        </span>
      )}
      {open && (
        <Popover anchor={box} onClose={() => setOpen(false)} className="gs-tokens nd-pop nm-time-pop" label={label} testId={`${testId}-list`}>
          {/* A press on the list doesn't take the focus from the field (so its blur doesn't keep a half-typed time first). */}
          <div ref={list} className="nd-list" role="listbox" aria-label={label} id={`${testId}-list`} onMouseDown={(e) => e.preventDefault()}>
            {options.map((o, i) => (
              <button
                key={i}
                type="button"
                role="option"
                aria-selected={o.time === value}
                className={'gs-opt' + (o.time === value ? ' on' : '')}
                data-time={o.time}
                onClick={() => pick(o)}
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
