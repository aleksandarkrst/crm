import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DateRangePicker } from '../../components/DateRangePicker';
import { Row } from '../../components/GlassRecord';
import { CompanyPick, TimePick } from '../../components/MeetingPickers';
import type { ApiCustomerEmailLanguage, ApiMeeting, MeetingInput, MeetingType } from '../../lib/api';
import { mapLink } from '../../lib/maps';
import { paths } from '../../lib/paths';
import { dmy, LANGUAGE_LABEL, typeText } from '../../store/meetingPage';
import { MEETING_TYPES } from '../../store/meetings';
import { DAY_SLOTS, endSlots, keepLength, lengthLabel, momentOf } from '../../store/meetingTime';
import { companyLabels, companyRecords, EMPTY, memberLabels, memberName } from '../../store/selectors';
import { useStore } from '../../store/store';
import { instantToZoned } from '../../store/time';
import { Dropdown, Segmented } from '../settings/parts';

const MINUTE = 60_000;
type Kind = 'client' | 'internal';
const hqOf = (hq: string | undefined) => (hq && hq !== '—' ? hq : '');

/**
 * The Details tab (CD-541, board C-Meeting): a card of read-only rows (When, Type, Location with
 * "Open in Maps", Company, Opportunity, Organizer, Minutes language). Edit, in the card's header,
 * turns them into inputs with Save and Cancel: the title, the date and times (moving the start
 * keeps the length), With a client or Internal and the kind of meeting, the location, the company
 * and its opportunity (a client meeting needs one, CD-213), the organizer (owners and admins) and
 * the minutes language (English or Srpski, the external minutes' fixed text and PDF).
 */
export function MeetingDetailsCard({ m, editable }: { m: ApiMeeting; editable: boolean }) {
  const { s, session, meetings } = useStore();
  const tz = s.workspace.timezone;
  const [editing, setEditing] = useState(false);
  const language: ApiCustomerEmailLanguage = m.minutesLanguage ?? s.workspace.customerEmailLanguage ?? 'en';
  const a = instantToZoned(m.startsAt, tz);
  const b = instantToZoned(m.endsAt, tz);
  const where = m.location?.trim() ? mapLink(m.location) : null;
  const organizer = m.organizerUserId ? memberName(s, m.organizerUserId, m.organizerName) : 'Organizer left';

  return (
    <section className="gs-glass cp-card mp-details" data-testid="meeting-details">
      <div className="cp-card-head">
        <h2 className="cp-grow">Details</h2>
        {editable && !editing && (
          <button type="button" className="gs-btn small" data-testid="meeting-edit" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
      </div>
      {editing ? (
        <DetailsForm m={m} language={language} onDone={() => setEditing(false)} />
      ) : (
        <>
          <Row label="When">
            <span className="cp-text" data-testid="detail-when">
              {a.date === b.date ? `${dmy(a.date)}, ${a.time} to ${b.time}` : `${dmy(a.date)}, ${a.time} to ${dmy(b.date)}, ${b.time}`}
            </span>
          </Row>
          <Row label="Type">
            <span className="cp-text" data-testid="detail-type">
              {typeText(m)}
            </span>
          </Row>
          <Row label="Location" link={where ? { href: where.url, label: where.kind === 'map' ? 'Show the location on a map' : 'Join the meeting', text: where.kind === 'map' ? 'Open in Maps' : 'Join' } : undefined}>
            <span className="cp-text" data-testid="detail-location">
              {m.location?.trim() || EMPTY}
            </span>
          </Row>
          <Row label="Company">
            {m.companyId ? (
              <Link className="cp-link mp-inline" to={paths.company(m.companyId)} data-testid="detail-company">
                {m.companyName}
              </Link>
            ) : (
              <span className="cp-text" data-testid="detail-company">
                {EMPTY}
              </span>
            )}
          </Row>
          <Row label="Opportunity">
            {m.dealId ? (
              <Link className="cp-link mp-inline" to={paths.lead(m.dealId)} data-testid="detail-deal">
                {m.dealTitle ?? 'Opportunity'}
              </Link>
            ) : (
              <span className="cp-text" data-testid="detail-deal">
                {EMPTY}
              </span>
            )}
          </Row>
          <Row label="Organizer">
            <span className="cp-text" data-testid="detail-organizer">
              {organizer}
              {m.organizerUserId === session.userId ? ' (you)' : ''}
            </span>
          </Row>
          <Row label="Minutes language">
            <span className="cp-text" data-testid="detail-language">
              {LANGUAGE_LABEL[language]}
            </span>
          </Row>
          {m.agenda?.trim() && (
            <Row label="Agenda" top>
              <span className="cp-text mp-agenda">{m.agenda}</span>
            </Row>
          )}
          {!meetings.canEdit(m) && <p className="cp-empty">Only the organizer, the team on the meeting, owners and admins can change it.</p>}
        </>
      )}
    </section>
  );
}

/** The rows as inputs; Save sends what changed (If-Match on the version shown), Cancel drops it. */
function DetailsForm({ m, language, onDone }: { m: ApiMeeting; language: ApiCustomerEmailLanguage; onDone: () => void }) {
  const { s, session, meetings } = useStore();
  const tz = s.workspace.timezone;
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const records = useMemo(() => companyRecords(s), [s]);
  const companies = useMemo(() => {
    const labels = companyLabels(records);
    return records.map((c) => ({ id: c.id, label: labels.get(c.id) ?? c.name, pib: c.pib })).sort((x, y) => x.label.localeCompare(y.label));
  }, [records]);
  const members = useMemo(() => [...memberLabels(s)].map(([value, label]) => ({ value, label })).sort((x, y) => x.label.localeCompare(y.label)), [s]);

  const [d, setD] = useState(() => ({
    title: m.title,
    start: Date.parse(m.startsAt),
    end: Date.parse(m.endsAt),
    kind: (m.companyId ? 'client' : 'internal') as Kind,
    type: m.type,
    location: m.location ?? '',
    companyId: m.companyId ?? '',
    dealId: m.dealId ?? '',
    organizer: m.organizerUserId ?? '',
    language,
  }));
  const patch = (p: Partial<typeof d>) => {
    setD((x) => ({ ...x, ...p }));
    setError('');
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const a = instantToZoned(d.start, tz);
  const b = instantToZoned(d.end, tz);
  const slots = useMemo(() => endSlots(d.start, tz), [d.start, tz]);
  const client = d.kind === 'client';
  const deals = s.leads.filter((l) => l.companyId === d.companyId).sort((x, y) => Number(y.outcome === 'open') - Number(x.outcome === 'open'));
  const setStart = (at: number) => Number.isFinite(at) && patch({ start: at, end: keepLength(d.start, d.end, at) });
  const setCompany = (companyId: string) => {
    const open = s.leads.filter((l) => l.companyId === companyId && l.outcome === 'open');
    const co = records.find((c) => c.id === companyId);
    patch({ companyId, dealId: open.length === 1 ? open[0]!.id : '', location: d.location || (d.type === 'visit' ? hqOf(co?.hq) : '') });
  };

  const problem = !d.title.trim()
    ? 'Give the meeting a title.'
    : d.end <= d.start
      ? 'End must be after Start.'
      : client && !d.companyId
        ? 'Pick the client company.'
        : client && !d.dealId
          ? 'Pick the opportunity this meeting is for.'
          : '';

  const save = async () => {
    if (problem) return setError(problem);
    const input: MeetingInput = {};
    if (d.title.trim() !== m.title) input.title = d.title.trim();
    if (d.start !== Date.parse(m.startsAt)) input.startsAt = new Date(d.start).toISOString();
    if (d.end !== Date.parse(m.endsAt)) input.endsAt = new Date(d.end).toISOString();
    if (d.type !== m.type) input.type = d.type as MeetingType;
    if ((d.location.trim() || null) !== (m.location ?? null)) input.location = d.location.trim() || null;
    if (client) {
      if (d.companyId !== m.companyId) input.companyId = d.companyId;
      if (d.dealId !== m.dealId) input.dealId = d.dealId;
    } else if (m.companyId) input.companyId = null;
    if (admin && d.organizer && d.organizer !== m.organizerUserId) input.organizerUserId = d.organizer;
    setBusy(true);
    try {
      if (Object.keys(input).length) await meetings.update(m.id, input, m.updatedAt);
      if (d.language !== language) {
        const res = await meetings.saveExternal(m.id, { language: d.language }, null);
        if (!res || !('saved' in res)) throw new Error('The minutes language was not saved.');
        void meetings.fetchOne(m.id).catch(() => undefined);
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mp-form" data-testid="meeting-details-form">
      <Row label="Title">
        <input className="gs-input s" data-testid="edit-title" aria-label="Title" maxLength={200} value={d.title} onChange={(e) => patch({ title: e.target.value })} />
      </Row>
      {/* Said at once, not only after Save, as in the New meeting dialog (review on #266). */}
      <Row label="When" error={d.end <= d.start ? 'End must be after Start.' : null}>
        <span className="mp-when-edit">
          <DateRangePicker glass single label="Date" testId="edit-date" month={a.date.slice(0, 7)} value={{ from: a.date, to: a.date }} onChange={(r) => setStart(momentOf(r.from, a.time, tz))} />
          <TimePick label="Start" testId="edit-start" value={a.time} options={DAY_SLOTS.map((t) => ({ time: t, at: momentOf(a.date, t, tz) }))} typed={(t) => ({ time: t, at: momentOf(a.date, t, tz) })} onPick={(o) => setStart(o.at)} />
          <TimePick
            label="End"
            testId="edit-end"
            value={b.time}
            invalid={d.end <= d.start}
            options={slots.map((x) => ({ time: x.time, at: x.at, hint: lengthLabel((x.at - d.start) / MINUTE) + (x.nextDay ? ', next day' : '') }))}
            // A typed end is on the start's day: one before the start is refused, not read as the next day
            // (review on #266). The list still offers the next day's times for a meeting past midnight.
            typed={(t) => ({ time: t, at: momentOf(a.date, t, tz) })}
            onPick={(o) => patch({ end: o.at })}
          />
        </span>
      </Row>
      <Row label="Type">
        <span className="mp-type-edit">
          <Segmented
            label="With a client or internal"
            value={d.kind}
            options={[
              { value: 'client', label: 'With a client', testId: 'edit-kind-client' },
              { value: 'internal', label: 'Internal', testId: 'edit-kind-internal' },
            ]}
            onChange={(kind) => patch({ kind })}
          />
          <Dropdown label="Meeting type" value={d.type} width={220} testId="edit-type" options={MEETING_TYPES.map((t) => ({ value: t.value, label: t.label }))} onChange={(type) => patch({ type })} />
        </span>
      </Row>
      <Row label="Location">
        <input className="gs-input s" data-testid="edit-location" aria-label="Location" maxLength={300} placeholder="An address, a room or a meeting link" value={d.location} onChange={(e) => patch({ location: e.target.value })} />
      </Row>
      {client ? (
        <>
          <Row label="Company">
            <CompanyPick value={d.companyId} label={companies.find((c) => c.id === d.companyId)?.label ?? 'Pick a company'} placeholder={!d.companyId} companies={companies} onPick={setCompany} invalid={false} />
          </Row>
          <Row label="Opportunity">
            {d.companyId && !deals.length ? (
              <span className="cp-sub">This company has no opportunities yet.</span>
            ) : (
              <Dropdown
                label="Opportunity"
                value={d.dealId}
                placeholder={d.companyId ? 'Pick an opportunity' : 'Pick a company first'}
                disabled={!d.companyId}
                width="100%"
                testId="edit-deal"
                options={deals.map((l) => ({ value: l.id, label: (l.title || l.company) + (l.outcome === 'open' ? '' : l.outcome === 'won' ? ', won' : ', lost') }))}
                onChange={(dealId) => patch({ dealId })}
              />
            )}
          </Row>
        </>
      ) : (
        m.companyId && <p className="cp-empty">An internal meeting has no company, opportunity or client participants: they are taken off when you save.</p>
      )}
      <Row label="Organizer">
        {admin ? (
          <Dropdown label="Organizer" value={d.organizer} placeholder="Pick the organizer" width="100%" testId="edit-organizer" options={members} onChange={(organizer) => patch({ organizer })} />
        ) : (
          <span className="cp-text">{m.organizerUserId ? memberName(s, m.organizerUserId, m.organizerName) : 'Organizer left'}</span>
        )}
      </Row>
      <Row label="Minutes language">
        <Segmented
          label="Minutes language"
          value={d.language}
          options={[
            { value: 'en', label: 'English', testId: 'edit-language-en' },
            { value: 'sr', label: 'Srpski', testId: 'edit-language-sr' },
          ]}
          onChange={(lang) => patch({ language: lang })}
        />
      </Row>
      {error && (
        <p className="gs-error mp-form-error" role="alert" data-testid="meeting-details-error">
          {error}
        </p>
      )}
      <div className="mp-form-actions">
        <button type="button" className="gs-btn" data-testid="meeting-edit-cancel" disabled={busy} onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="gs-btn primary" data-testid="meeting-edit-save" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving' : 'Save'}
        </button>
      </div>
    </div>
  );
}
