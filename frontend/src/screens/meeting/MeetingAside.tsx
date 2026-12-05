import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Participants } from '../../components/MeetingPickers';
import type { ApiMeeting, ApiReminder } from '../../lib/api';
import { paths } from '../../lib/paths';
import { allPeople, initialsOf, memberLabels } from '../../store/selectors';
import { useStore } from '../../store/store';
import { Switch } from '../settings/parts';
import { useCompanyContacts } from './Guests';

/** What the switch turns on (board C-Meeting): an email 24 hours and 1 hour before. */
const BOTH: ApiReminder[] = [
  { amount: 1, unit: 'days' },
  { amount: 1, unit: 'hours' },
];
const UNIT = { minutes: ['minute', 'minutes'], hours: ['hour', 'hours'], days: ['day', 'days'] } as const;
const isBoth = (list: ApiReminder[]) => list.length === 2 && BOTH.every((r) => list.some((x) => x.amount * (x.unit === 'days' ? 1440 : x.unit === 'hours' ? 60 : 1) === r.amount * (r.unit === 'days' ? 1440 : 60)));
/** "30 minutes and 1 hour before": reminders someone set otherwise (CD-376). */
const listText = (list: ApiReminder[]) => {
  const parts = list.map((r) => `${r.amount} ${UNIT[r.unit][r.amount === 1 ? 0 : 1]}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
};

/**
 * The right column of every tab (CD-541, board C-Meeting): Participants (avatar, name, and
 * "Organizer", "Your team" or "[company], [role]"), with Add people and remove for the people who
 * may change the meeting; and Reminders, a switch for your own email reminders of a planned
 * meeting you are on (24 h and 1 h before; CD-376 keeps them per person).
 */
export function MeetingAside({ m, editable }: { m: ApiMeeting; editable: boolean }) {
  const { s, meetings, createContact } = useStore();
  const navigate = useNavigate();
  const members = useMemo(() => [...memberLabels(s)].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), [s]);
  const people = useMemo(() => allPeople(s).filter((p) => !!p.contactId), [s]);
  const internal = m.participants.filter((p) => p.kind === 'internal' && p.userId && p.userId !== m.organizerUserId).map((p) => p.userId!);
  const external = m.participants.filter((p) => p.kind === 'external' && p.contactId).map((p) => p.contactId!);
  const [saving, setSaving] = useState(false);
  // Changes go out one after another, each built on the list the ones before it asked for (Bugbot on
  // #267): a second add while the first is saving, or a new contact finishing later, keeps the earlier person.
  const inFlight = useRef(0);
  const wanted = useRef({ internal, external });
  const shown = useRef({ internal, external });
  shown.current = { internal, external };
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  // After a save fails ("It was reset to the saved value", and the meeting is read again), the changes
  // queued behind it were built on that list: they are dropped, so none can be saved and then be
  // overwritten by that read (Bugbot on #267). The next change starts from the list as it is.
  const failed = useRef(false);
  const change = (kind: 'internal' | 'external', next: (ids: string[]) => string[]) => {
    const base = inFlight.current ? wanted.current : shown.current;
    const ids = next(base[kind]);
    wanted.current = { ...base, [kind]: ids };
    inFlight.current++;
    setSaving(true);
    chain.current = chain.current
      .then(async () => {
        if (failed.current) return;
        if (!(await meetings.saveField(m.id, kind === 'internal' ? { internalUserIds: ids } : { externalContactIds: ids }, 'the participants'))) failed.current = true;
      })
      .catch(() => {
        failed.current = true;
      })
      .finally(() => {
        if (--inFlight.current > 0) return;
        failed.current = false;
        setSaving(false);
      });
  };

  const roleOf = (contactId: string | null) => {
    const p = contactId ? people.find((x) => x.contactId === contactId) : undefined;
    const role = p?.buyerRole || (p?.role && p.role !== '—' ? p.role : '');
    return [m.companyName, role].filter(Boolean).join(', ') || 'Client';
  };
  const rows = m.participants.map((p) => {
    const organizer = p.kind === 'internal' && p.userId === m.organizerUserId;
    const sub = organizer ? 'Organizer' : p.kind === 'internal' ? 'Your team' : roleOf(p.contactId);
    const name = p.deleted ? `${p.name} (${p.kind === 'internal' ? 'former member' : 'deleted'})` : p.name;
    const removable = editable && !organizer && !saving;
    return {
      key: p.id,
      name,
      sub,
      onRemove: removable
        ? () => (p.kind === 'internal' ? change('internal', (ids) => ids.filter((id) => id !== p.userId)) : change('external', (ids) => ids.filter((id) => id !== p.contactId)))
        : undefined,
    };
  });
  const companyPeople = useCompanyContacts(m.companyId ?? '');
  const addable = editable
    ? [
        ...members.filter((x) => x.id !== m.organizerUserId && !internal.includes(x.id)).map((x) => ({ key: 'u:' + x.id, name: x.name, sub: 'Your team', add: () => change('internal', (ids) => (ids.includes(x.id) ? ids : [...ids, x.id])) })),
        ...(m.companyId
          ? companyPeople.filter((c) => !external.includes(c.contactId!)).map((c) => ({
              key: 'c:' + c.contactId,
              name: c.name,
              sub: m.companyName ?? 'Contact',
              add: () => change('external', (ids) => (ids.includes(c.contactId!) ? ids : [...ids, c.contactId!])),
            }))
          : []),
      ]
    : [];

  const takesPart = meetings.takesPart(m);
  const mine = m.myReminders;
  const on = mine.length > 0;
  const remindersNote =
    m.status !== 'planned'
      ? 'Reminders go out before a planned meeting.'
      : !takesPart
        ? 'Reminders go to the people on the meeting.'
        : on && !isBoth(mine)
          ? `Email ${listText(mine)} before, to you`
          : 'Email 24 h and 1 h before, to you';
  const [busy, setBusy] = useState(false);
  const toggle = async (next: boolean) => {
    setBusy(true);
    await meetings.setReminders(m.id, next ? BOTH : []);
    setBusy(false);
  };

  return (
    <aside className="cp-dcol mp-aside" aria-label="Participants and reminders">
      <section className="gs-glass cp-card" data-testid="meeting-people">
        <div className="cp-card-head">
          <h2 className="cp-grow">Participants</h2>
          <span className="cp-sub">{m.participants.length}</span>
        </div>
        <div className="mp-people">
          {editable ? (
            <Participants
              rows={rows}
              addable={addable}
              client={!!m.companyId}
              companyName={m.companyName}
              alone={members.length <= 1}
              onNewContact={
                m.companyId
                  ? (c) =>
                      createContact({ name: c.name, email: c.email, role: c.role, phone: '', linkedin: '', buyerRole: '', notes: '' }, undefined, undefined, m.companyId!).then((id) => {
                        if (id) change('external', (ids) => (ids.includes(id) ? ids : [...ids, id]));
                      })
                  : null
              }
              onInvite={() => navigate(paths.team(true))}
            />
          ) : (
            <div className="nm-people">
              {rows.map((r) => (
                <span key={r.key} className="nm-person" data-testid="meeting-participant">
                  <span className="gs-face soft" aria-hidden="true">
                    {initialsOf(r.name)}
                  </span>
                  <span className="cl-text">
                    <b>{r.name}</b>
                    <span className="cl-sub">{r.sub}</span>
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
      <section className="gs-glass cp-card mp-reminders" data-testid="meeting-reminders">
        <div className="cp-row">
          <span className="cp-contact-text">
            <b>Reminders</b>
            <span className="cp-sub" data-testid="reminders-note">
              {remindersNote}
            </span>
          </span>
          <Switch on={on && m.status === 'planned'} label="Reminders" disabled={busy || m.status !== 'planned' || !takesPart} onChange={(next) => void toggle(next)} testId="reminders-switch" />
        </div>
      </section>
    </aside>
  );
}
