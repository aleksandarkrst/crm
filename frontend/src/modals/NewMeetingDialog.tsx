import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnchoredSheet } from '../components/AnchoredSheet';
import { DateRangePicker } from '../components/DateRangePicker';
import { Icon } from '../components/icons';
import { Popover } from '../components/Popover';
import { Chevron } from '../components/ui';
import type { MeetingType } from '../lib/api';
import { paths } from '../lib/paths';
import { Confirm, Dropdown, Modal, Segmented, useEscape } from '../screens/settings/parts';
import { useCompanyContacts } from '../screens/meeting/Guests';
import { hasEmail, MEETING_TYPES, type MeetingDialogSeed } from '../store/meetings';
import { DAY_SLOTS, defaultStart, endSlots, isWholeTime, keepLength, lengthLabel, momentOf, parseTime } from '../store/meetingTime';
import { fold, foldIncludes } from '../store/search';
import { allPeople, companyIdOfPerson, companyLabels, companyRecords, initialsOf, memberLabels } from '../store/selectors';
import { useStore } from '../store/store';
import { instantToZoned, timeLabel, zonedToInstant } from '../store/time';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const hqOf = (hq: string | undefined) => (hq && hq !== '—' ? hq : '');
type Kind = 'client' | 'internal';
/**
 * A meeting being made on the Calendar's week (CD-540): the draft block's times, and what the sheet
 * has so far (shown on the block). The block and the sheet's Date, Start and End are one.
 */
export interface MeetingDraft {
  start: number;
  end: number;
  title: string;
  kind: Kind;
}
const KINDS = [
  { value: 'client' as const, label: 'With a client', testId: 'new-meeting-kind-client' },
  { value: 'internal' as const, label: 'Internal', testId: 'new-meeting-kind-internal' },
];

/**
 * New meeting (CD-540, board C-Meetings): a glass dialog over the page it was opened from (the
 * Calendar's New meeting or an empty slot, the create menu, a company's, contact's or
 * opportunity's "New meeting", a `?new=1` link). Title, With a client or Internal, Company and
 * Opportunity (a client meeting), Meeting type, Date, Start, End, Location and Participants.
 *
 * The rules of the New meeting page stay (CD-213, CD-221): a client meeting needs an opportunity of
 * its company (its only open one is picked, and its primary contact invited); the title follows the
 * company ("Meeting with …") and a visit's location its address until typed; moving the start keeps
 * the length; the end comes after the start. An internal meeting is the team alone: no company,
 * opportunity or contacts. Colleagues' other meetings at that time are shown (never blocking).
 * Saving shows "Meeting created" and the meeting appears on the calendar; nothing navigates.
 *
 * From an empty slot of the week (`draft`, as in Google Calendar): the same form in a sheet next to
 * the draft block on the grid instead of over the page. The block's times are the meeting's:
 * dragging it changes them here, and a date or time picked here moves it (`onDraft`), which also
 * gets the title and kind to show on the block.
 */
export function NewMeetingDialog({ seed, onClose, draft, onDraft }: { seed: MeetingDialogSeed; onClose: () => void; draft?: MeetingDraft; onDraft?: (d: Partial<MeetingDraft>) => void }) {
  const { s, set, session, meetings, flash, createContact } = useStore();
  const navigate = useNavigate();
  const tz = s.workspace.timezone;
  const records = useMemo(() => companyRecords(s), [s]);
  const companies = useMemo(() => {
    const labels = companyLabels(records);
    return records.map((c) => ({ id: c.id, label: labels.get(c.id) ?? c.name, pib: c.pib })).sort((a, b) => a.label.localeCompare(b.label));
  }, [records]);
  const members = useMemo(() => [...memberLabels(s)].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), [s]);
  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? 'Former member';
  const people = useMemo(() => allPeople(s).filter((p) => !!p.contactId), [s]);
  const companyOfContact = (contactId: string) => {
    const p = people.find((x) => x.contactId === contactId);
    return p ? companyIdOfPerson(s, p) : null;
  };
  const onlyOpenDeal = (companyId: string) => {
    const open = s.leads.filter((l) => l.companyId === companyId && l.outcome === 'open');
    return open.length === 1 ? open[0]!.id : '';
  };
  const primaryContactOf = (dealId: string, companyId: string) => {
    const id = s.leads.find((l) => l.id === dealId)?.contactId;
    return id && companyOfContact(id) === companyId ? id : null;
  };

  // ------------------------------------------------------------ the draft, from the seed
  const [init] = useState(() => {
    const deal = seed.dealId ? s.leads.find((l) => l.id === seed.dealId) : undefined;
    // A contact page's id can be its person id ("…:p"): the contact behind it.
    const contactId = seed.contactId ? (people.find((p) => p.contactId === seed.contactId || p.id === seed.contactId)?.contactId ?? null) : null;
    const contactCompany = contactId ? companyOfContact(contactId) : null;
    const companyId = seed.companyId || deal?.companyId || contactCompany || '';
    const dealId = deal && deal.companyId === companyId ? deal.id : companyId ? onlyOpenDeal(companyId) : '';
    const external = new Set<string>(seed.externalContactIds ?? []);
    if (!seed.externalContactIds) {
      if (contactId && contactCompany === companyId) external.add(contactId);
      const primary = dealId ? primaryContactOf(dealId, companyId) : null;
      if (primary) external.add(primary);
    }
    let start = seed.start ? Date.parse(seed.start) : NaN;
    if (!Number.isFinite(start)) {
      const at = defaultStart(Date.now(), tz);
      start = zonedToInstant(at.date, at.time, tz);
    }
    const end = seed.end ? Date.parse(seed.end) : NaN;
    const type: MeetingType = seed.type ?? 'visit';
    const co = records.find((c) => c.id === companyId);
    const organizer = seed.organizerUserId || session.userId;
    return {
      title: seed.title?.trim() || (co ? `Meeting with ${co.name}` : ''),
      titleTouched: !!seed.title?.trim(),
      kind: 'client' as Kind,
      type,
      start,
      end: Number.isFinite(end) && end > start ? end : start + HOUR,
      location: seed.location ?? (type === 'visit' ? hqOf(co?.hq) : ''),
      locationTouched: seed.location != null,
      companyId,
      dealId,
      organizer,
      internal: (seed.internalUserIds ?? []).filter((id) => id !== organizer),
      external: [...external],
    };
  });
  const [own, setD] = useState(init);
  // Beside the draft block, the block owns the times: dragging it and picking a time here change
  // the same draft, so the two can't drift apart.
  const d = draft ? { ...own, start: draft.start, end: draft.end } : own;
  const patch = (p: Partial<typeof d>) => {
    const { start, end, ...rest } = p;
    if (draft && (start !== undefined || end !== undefined)) onDraft?.({ start: start ?? d.start, end: end ?? d.end });
    setD((x) => ({ ...x, ...(draft ? rest : p) }));
    setFailure('');
  };
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [discarding, setDiscarding] = useState(false);
  // A customer visit with nobody from the customer warns once; the next click saves (CD-221).
  const [noClientOk, setNoClientOk] = useState(false);
  const [overlaps, setOverlaps] = useState<string[]>([]);

  const client = d.kind === 'client';
  const company = records.find((c) => c.id === d.companyId);
  const deals = s.leads.filter((l) => l.companyId === d.companyId).sort((x, y) => Number(y.outcome === 'open') - Number(x.outcome === 'open'));
  const contacts = useCompanyContacts(client ? d.companyId : '');
  const a = instantToZoned(d.start, tz);
  const b = instantToZoned(d.end, tz);
  const slots = useMemo(() => endSlots(d.start, tz), [d.start, tz]);

  // The title and kind show on the draft block as they change.
  const sync = useRef(onDraft);
  sync.current = onDraft;
  useEffect(() => {
    sync.current?.({ title: own.title, kind: own.kind });
  }, [own.title, own.kind]);

  const setKind = (kind: Kind) => {
    // The title follows the company only for a client meeting.
    const title = d.titleTouched ? d.title : kind === 'client' && company ? `Meeting with ${company.name}` : '';
    const type: MeetingType = kind === 'internal' && d.type === 'visit' ? 'office' : d.type;
    patch({ kind, title, type, location: d.locationTouched ? d.location : kind === 'client' && type === 'visit' ? hqOf(company?.hq) : '' });
  };
  const setCompany = (companyId: string) => {
    const co = records.find((c) => c.id === companyId);
    const dealId = onlyOpenDeal(companyId);
    const primary = dealId ? primaryContactOf(dealId, companyId) : null;
    // The contacts are the company's people (CD-212): another company's go.
    const external = d.external.filter((id) => companyOfContact(id) === companyId);
    patch({
      companyId,
      dealId,
      external: primary && !external.includes(primary) ? [...external, primary] : external,
      title: d.titleTouched ? d.title : co ? `Meeting with ${co.name}` : '',
      location: d.locationTouched || d.type !== 'visit' ? d.location : hqOf(co?.hq),
    });
  };
  // Picking an opportunity invites its primary contact (CD-221).
  const setDeal = (dealId: string) => {
    const primary = primaryContactOf(dealId, d.companyId);
    patch({ dealId, external: primary && !d.external.includes(primary) ? [...d.external, primary] : d.external });
  };
  const setType = (type: MeetingType) => patch({ type, location: d.locationTouched ? d.location : client && type === 'visit' ? hqOf(company?.hq) : '' });
  // A new start keeps the length (B7).
  const setStart = (at: number) => Number.isFinite(at) && patch({ start: at, end: keepLength(d.start, d.end, at) });

  // "New opportunity" (CD-213): the New opportunity dialog for this company; the one made there is picked here.
  const made = s.newLeadMade;
  useEffect(() => {
    if (!made) return;
    if (made.companyId === d.companyId) setDeal(made.dealId);
    set({ newLeadMade: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opportunity made
  }, [made, d.companyId, set]);
  const newDeal = () => set({ newLeadOpen: true, newLeadCompanyId: d.companyId, newLeadContactId: d.external[0] ?? null, newLeadForMeeting: true, newLeadMade: null });

  // "Ana has another meeting at 10:00": the chosen colleagues' other meetings then (never blocks saving).
  const team = [d.organizer, ...d.internal].filter(Boolean).join(',');
  const startIso = new Date(d.start).toISOString();
  const endIso = d.end > d.start ? new Date(d.end).toISOString() : '';
  const findOverlaps = meetings.findOverlaps;
  useEffect(() => {
    if (!team || !endIso) return setOverlaps([]);
    let alive = true;
    const t = setTimeout(() => {
      findOverlaps(team.split(','), startIso, endIso).then(
        (rows) =>
          alive &&
          setOverlaps(rows.map(({ userId, meeting }) => `${userId === session.userId ? 'You have' : `${members.find((m) => m.id === userId)?.name ?? 'A colleague'} has`} another meeting at ${timeLabel(meeting.startsAt, tz)} (${meeting.title}).`)),
        () => alive && setOverlaps([]),
      );
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `findOverlaps` is rebuilt with the store; the inputs decide
  }, [team, startIso, endIso, tz]);

  // ------------------------------------------------------------ validation
  const errors: Partial<Record<'title' | 'time' | 'company' | 'deal' | 'location', string>> = {};
  if (!d.title.trim()) errors.title = 'Give the meeting a title.';
  else if (d.title.trim().length > 200) errors.title = 'The title can be at most 200 characters.';
  if (d.end <= d.start) errors.time = 'End must be after Start.';
  if (client && !d.companyId) errors.company = 'Pick the client company.';
  if (client && d.companyId && !d.dealId) errors.deal = deals.length ? 'Pick the opportunity this meeting is for.' : 'Add an opportunity first.';
  if (d.location.length > 300) errors.location = 'The location can be at most 300 characters.';
  const shown = (k: keyof typeof errors) => (tried ? (errors[k] ?? null) : null);
  const invalid = Object.keys(errors).length > 0;

  const warnNoClient = client && d.type === 'visit' && d.external.length === 0;
  const save = async () => {
    setTried(true);
    if (invalid || busy) return;
    if (warnNoClient && !noClientOk) return setNoClientOk(true);
    setBusy(true);
    setFailure('');
    try {
      await meetings.create({
        title: d.title.trim(),
        type: d.type,
        startsAt: new Date(d.start).toISOString(),
        endsAt: new Date(d.end).toISOString(),
        location: d.location.trim() || null,
        companyId: client ? d.companyId : null,
        dealId: client ? d.dealId : null,
        organizerUserId: d.organizer,
        internalUserIds: d.internal.filter((id) => id !== d.organizer),
        externalContactIds: client ? d.external : [],
      });
      flash('Meeting created');
      onClose();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  // Escape, the backdrop and × ask before dropping what was typed (CD-490); Cancel doesn't.
  const dismiss = () => {
    const typed = d.title !== init.title || d.location !== init.location || d.internal.length !== init.internal.length || d.external.length !== init.external.length || d.companyId !== init.companyId || d.kind !== init.kind;
    if (typed) setDiscarding(true);
    else onClose();
  };

  // ------------------------------------------------------------ participants
  const rows: { key: string; name: string; sub: string; onRemove?: () => void }[] = [
    { key: 'o:' + d.organizer, name: memberName(d.organizer), sub: d.organizer === session.userId ? 'Organizer, you' : 'Organizer' },
    ...d.internal.map((id) => ({ key: 'u:' + id, name: memberName(id), sub: 'Your team', onRemove: () => patch({ internal: d.internal.filter((x) => x !== id) }) })),
    ...(client
      ? d.external.map((id) => {
          const p = contacts.find((c) => c.contactId === id);
          return { key: 'c:' + id, name: p?.name ?? 'Contact', sub: [company?.name, p?.role && p.role !== '—' ? p.role : null, hasEmail(p?.email) ? null : 'no email'].filter(Boolean).join(', '), onRemove: () => patch({ external: d.external.filter((x) => x !== id) }) };
        })
      : []),
  ];
  const addable = [
    ...members.filter((m) => m.id !== d.organizer && !d.internal.includes(m.id)).map((m) => ({ key: 'u:' + m.id, name: m.name, sub: 'Your team', add: () => patch({ internal: [...d.internal, m.id] }) })),
    ...(client ? contacts.filter((c) => !d.external.includes(c.contactId!)).map((c) => ({ key: 'c:' + c.contactId, name: c.name, sub: company?.name ?? 'Contact', add: () => patch({ external: [...d.external, c.contactId!] }) })) : []),
  ];

  const companyLabel = company ? (companies.find((c) => c.id === company.id)?.label ?? company.name) : companies.length ? 'Pick a company' : 'No companies yet';
  const body = (
    <>
      <Field label="Title" required error={shown('title')}>
        <input className="gs-input" data-testid="meeting-title" autoFocus maxLength={220} placeholder="For example: Discovery call" value={d.title} aria-invalid={!!shown('title')} onChange={(e) => patch({ title: e.target.value, titleTouched: true })} onKeyDown={(e) => e.key === 'Enter' && void save()} />
      </Field>
      <div className="nm-kind">
        <Segmented label="With a client or internal" value={d.kind} options={KINDS} onChange={setKind} testId="new-meeting-kind" />
      </div>
      {client && (
        <div className="td-dialog-row kn-row">
          <Field label="Company" required error={shown('company')} div>
            <CompanyPick value={d.companyId} label={companyLabel} placeholder={!company} companies={companies} onPick={setCompany} invalid={!!shown('company')} />
          </Field>
          <Field label="Opportunity" required error={shown('deal')} div>
            {d.companyId && deals.length === 0 ? (
              <span className="nm-none" data-testid="meeting-no-deals">
                <span>No opportunities yet.</span>
                <button type="button" className="cl-link" data-testid="meeting-new-deal" onClick={newDeal}>
                  New opportunity
                </button>
              </span>
            ) : (
              <Dropdown
                label="Opportunity"
                value={d.dealId}
                placeholder={d.companyId ? 'Pick an opportunity' : 'Pick a company first'}
                disabled={!d.companyId}
                width="100%"
                testId="meeting-deal"
                options={deals.map((l) => ({ value: l.id, label: (l.title || l.company) + (l.outcome === 'open' ? '' : l.outcome === 'won' ? ', won' : ', lost') }))}
                onChange={setDeal}
              />
            )}
          </Field>
        </div>
      )}
      <div className="td-dialog-row kn-row nm-when">
        <Field label="Date" div>
          <DateRangePicker glass single label="Date" testId="meeting-date" month={a.date.slice(0, 7)} value={{ from: a.date, to: a.date }} onChange={(r) => setStart(momentOf(r.from, a.time, tz))} />
        </Field>
        <div className="nm-times">
          <Field label="Start" div>
            <TimePick label="Start" testId="meeting-start" value={a.time} options={DAY_SLOTS.map((t) => ({ time: t, at: momentOf(a.date, t, tz) }))} typed={(t) => ({ time: t, at: momentOf(a.date, t, tz) })} onPick={(o) => setStart(o.at)} />
          </Field>
          {/* Said at once, not only after Save: a typed slip must not pass unnoticed (review on #266). */}
          <Field label="End" error={errors.time ?? null} div>
            <TimePick
              label="End"
              testId="meeting-end"
              value={b.time}
              invalid={!!errors.time}
              options={slots.map((x) => ({ time: x.time, at: x.at, hint: lengthLabel((x.at - d.start) / MINUTE) + (x.nextDay ? ', next day' : '') }))}
              // A typed end is on the start's day: one before the start is refused, not read as the next day
              // (review on #266). The list still offers the next day's times for a meeting past midnight.
              typed={(t) => ({ time: t, at: momentOf(a.date, t, tz) })}
              onPick={(o) => patch({ end: o.at })}
            />
          </Field>
        </div>
      </div>
      <div className="td-dialog-row kn-row">
        <Field label="Meeting type" div>
          <Dropdown label="Meeting type" value={d.type} width="100%" testId="meeting-type" options={MEETING_TYPES.map((t) => ({ value: t.value, label: t.label }))} onChange={setType} />
        </Field>
        <Field label="Location" error={shown('location')}>
          <input className="gs-input" data-testid="meeting-location" maxLength={320} placeholder={d.type === 'online' ? 'A meeting link' : d.type === 'phone' ? 'A phone number' : 'An address or a room'} value={d.location} onChange={(e) => patch({ location: e.target.value, locationTouched: true })} />
        </Field>
      </div>
      <Field label="Participants" div>
        <Participants
          rows={rows}
          addable={addable}
          client={client}
          companyName={company?.name ?? null}
          alone={members.length <= 1}
          onNewContact={client && company ? (c) => createContact({ name: c.name, email: c.email, role: c.role, phone: '', linkedin: '', buyerRole: '', notes: '' }, undefined, undefined, company.id).then((id) => { if (id) setD((x) => ({ ...x, external: x.external.includes(id) ? x.external : [...x.external, id] })); }) : null}
          onInvite={() => {
            onClose();
            navigate(paths.team(true));
          }}
        />
      </Field>
      {overlaps.length > 0 && (
        <p className="gs-note nm-note" data-testid="meeting-overlap">
          {overlaps.join(' ')}
        </p>
      )}
      {warnNoClient && noClientOk && (
        <p className="gs-note nm-note nm-warn" data-testid="meeting-no-external">
          Nobody from {company?.name ?? 'the customer'} is on this visit.
        </p>
      )}
      {failure && (
        <span className="gs-error" role="alert" data-testid="meeting-failure">
          Not saved: {failure}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="meeting-save" disabled={busy} onClick={() => void save()}>
          {busy ? 'Creating' : warnNoClient && noClientOk ? 'Save anyway' : 'Create meeting'}
        </button>
      </div>
      {discarding && <Confirm title="Discard this meeting?" text="What you entered here is not saved." confirmLabel="Discard" onConfirm={onClose} onCancel={() => setDiscarding(false)} testId="new-meeting-discard" />}
    </>
  );
  return draft ? (
    <AnchoredSheet title="New meeting" anchor="[data-testid=cal-draft]" onClose={dismiss} testId="new-meeting">
      {body}
    </AnchoredSheet>
  ) : (
    <Modal title="New meeting" onClose={dismiss} wide testId="new-meeting">
      {body}
    </Modal>
  );
}

/** A labelled field with a red asterisk when required, and its hint under it. `div` for a control that is a button of its own. */
function Field({ label, required, error, div, children }: { label: string; required?: boolean; error?: string | null; div?: boolean; children: ReactNode }) {
  const body = (
    <>
      <span>
        {label}
        {required && (
          <span className="gs-req" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {children}
      {error && (
        <span className="gs-error" role="alert" data-testid="field-error">
          {error}
        </span>
      )}
    </>
  );
  return div ? <div className={'gs-label' + (error ? ' kn-bad' : '')}>{body}</div> : <label className="gs-label">{body}</label>;
}

/** The company, searched by name or company ID (as New contact's). */
function CompanyPick({ value, label, placeholder, companies, onPick, invalid }: { value: string; label: string; placeholder: boolean; companies: { id: string; label: string; pib: string }[]; onPick: (id: string) => void; invalid: boolean }) {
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

interface TimeOpt {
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
function TimePick({ value, options, onPick, label, testId, invalid, typed }: { value: string; options: TimeOpt[]; onPick: (o: TimeOpt) => void; label: string; testId: string; invalid?: boolean; typed?: (time: string) => TimeOpt | null }) {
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
function Participants({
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
