import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { CustomFieldRows } from '../components/CustomFields';
import { HistoryList, type Kpi, MeetingRow, ProjectRow, RecordCrumb, RecordKpis, RecordTabs, Row, TasksPanel } from '../components/GlassRecord';
import { Icon } from '../components/icons';
import { Screen } from '../components/Layout';
import { Popover } from '../components/Popover';
import { CheckedInput } from '../components/ui';
import type { MeetingQuery } from '../lib/api';
import { paths } from '../lib/paths';
import { checkEmail, checkLinkedin, checkPhone } from '../lib/validate';
import { Confirm, Dropdown, type Opt, RowMenu, useEscape } from './settings/parts';
import { historyRows } from '../store/companyHistory';
import { STATUS_TAG_TONE, statusTagText } from '../store/companyPage';
import { companyTasks, longDate, nextMeetingKpi, taskSummary } from '../store/companyTabs';
import { birthdayIso, birthdayText, byOutcome, checkBirthday, companyLine, CONTACT_TABS, type ContactTab, contactTouches, lastContacted, meetingLine, opportunityLine } from '../store/contactPage';
import { useCompanyProjects } from '../store/projects';
import { fold, foldIncludes } from '../store/search';
import { BUYER_ROLES, COMPANY_SOURCES } from '../store/seed';
import { allPeople, companyIdOfPerson, companyLabels, companyRecords, contactsForLead, EMPTY, initialsOf, isoInZone, memberLabels, memberName, moneyTotal, opportunityName, personById, stageOf, timelineFor, todayIso, valueNum } from '../store/selectors';
import { useStore } from '../store/store';
import { addDays, instantToZoned } from '../store/time';
import type { Person } from '../store/types';
import { useMeetingList } from '../store/useMeetings';
import { useRecordChanges } from '../store/useRecordChanges';

/** A LinkedIn value that is a web address (with or without https://); '' otherwise. */
function linkedinHref(value: string): string {
  const v = value.trim();
  if (/^https?:\/\/\S+$/i.test(v)) return v;
  return /^([a-z]{2,3}\.|www\.)?linkedin\.com\/\S+$/i.test(v) ? 'https://' + v : '';
}

/** Every meeting with the contact: a range before and after any a workspace can have (a fixed key). */
const MEETINGS_FROM = '2000-01-01T00:00:00.000Z';
const MEETINGS_TO = '2100-01-01T00:00:00.000Z';
const MEETINGS_LIMIT = 50;

/** Dropdown options: today's list, plus a value the contact already has that isn't on it (CD-478). */
const withCurrent = (known: readonly string[], cur: string): Opt[] => [...new Set([...known, ...(cur ? [cur] : [])])].map((v) => ({ value: v, label: v }));

/**
 * A contact (CD-538, board C-Contact laid out like the Company page, CD-534): breadcrumb and header
 * with Email and Schedule a meeting, three KPIs (Open tasks, Next meeting, Last contacted), then tabs:
 * Details (Contact information, Sales, Personal), Company, Opportunities, Meetings, Tasks, Projects
 * and History. Fields save as they are typed or picked.
 */
export function Contact() {
  const store = useStore();
  const { s, set, flash, meetings: meetingActions } = store;
  const { id = '' } = useParams();
  const [tab, setTab] = useState<ContactTab>('details');
  useEffect(() => setTab('details'), [id]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // While a refused email is in its field, the header's Email doesn't open the old one (CD-516).
  const [emailUnsaved, setEmailUnsaved] = useState(false);
  const [linkedinUnsaved, setLinkedinUnsaved] = useState(false);

  // A contact is addressed by its person id or its backend contact id; unknown ids go back to the list.
  const p = personById(s, id) || allPeople(s).find((x) => x.contactId === id);
  const contactId = p?.contactId ?? '';
  // Its opportunities: the one it is shown under and every one it is a contact of.
  const deals = p ? s.leads.filter((l) => l.id === p.leadId || contactsForLead(s, l.id).some((x) => (p.contactId ? x.contactId === p.contactId : x.id === p.id))) : [];
  const dealIds = deals.map((l) => l.id).join(',');
  const { ensureLog } = store;
  useEffect(() => {
    if (dealIds) ensureLog(dealIds.split(','));
  }, [dealIds, ensureLog]);
  const companyId = p ? (companyIdOfPerson(s, p) ?? undefined) : undefined;
  const { data: projects, error: projectsError } = useCompanyProjects(companyId);
  const meetingsQuery: MeetingQuery | null = contactId ? { contactId, from: MEETINGS_FROM, to: MEETINGS_TO, status: ['planned', 'held'], sort: 'desc', limit: MEETINGS_LIMIT } : null;
  const { meetings, more: moreMeetings, loadMore: loadMoreMeetings } = useMeetingList(meetingsQuery);
  // The history is read again after the page's own edits.
  const changes = useRecordChanges('contact', contactId, JSON.stringify(p ?? null));

  if (!p) return <Navigate to={paths.contacts} replace />;
  // Old links by person id ("<deal>:p", "%3Ap" in the address bar) go to the contact's own id (CD-224).
  if (p.contactId && p.contactId !== id) return <Navigate to={paths.contact(p.contactId)} replace />;

  const tz = s.workspace.timezone;
  const today = todayIso(tz);
  const dayOf = (at: string) => isoInZone(new Date(at), tz);
  const company = companyRecords(s).find((r) => r.id === companyId);
  const companyExtra = s.extraCompanies.find((c) => c.id === companyId);
  const patch = (key: keyof Person) => (v: string) => store.patchPerson(p.id, { [key]: v });

  // Header: Email opens the mail client with a valid saved address; Schedule a meeting opens the dialog with the contact as a guest.
  const mailto = !emailUnsaved && p.email.trim() && checkEmail(p.email).ok ? `mailto:${p.email.trim()}` : '';
  const schedule = () => meetingActions.openDialog({ contactId: p.contactId ?? null, companyId: companyId ?? null });
  const newDeal = () => set({ newLeadOpen: true, newLeadCompanyId: companyId ?? null, newLeadContactId: p.contactId ?? null });
  const menu = store.canDelete && p.contactId ? [{ label: 'Delete contact', danger: true, onClick: () => setConfirmDelete(true), testId: 'delete-contact' }] : [];
  const primaryOf = p.contactId ? s.leads.filter((l) => l.contactId === p.contactId) : [];
  // A person's empty detail is '' (companyPeople.ts primaryPerson, CD-538 QA).
  const metaLine = [p.role.trim(), company?.name ?? ''].filter(Boolean).join(', ');

  // The KPI row and the tab counts.
  const tasks = companyTasks(s.leadTasks, deals.map((l) => l.id));
  const taskStats = taskSummary(tasks, today);
  const nextMeeting = nextMeetingKpi(meetings.filter((m) => m.status === 'planned'), Date.now(), dayOf, today);
  const activities = deals.flatMap((l) => timelineFor(s, l.id));
  const historyList = historyRows(changes.entries ?? [], activities, 'contact');
  // Last contacted (Aleksandar, CD-538): held meetings with the contact as a guest, and emails on their opportunities.
  const emails = deals.flatMap((l) => timelineFor(s, l.id).map((a) => ({ channel: a.channel, at: a.at, opportunity: opportunityName(l) })));
  const contacted = lastContacted(contactTouches(meetings, emails), Date.now(), dayOf, today);
  const kpis: Kpi[] = [
    { label: 'Open tasks', value: String(taskStats.open), sub: taskStats.kpiSub, red: taskStats.late > 0, testId: 'kpi-open-tasks' },
    // An empty value is a plain "-" (Aleksandar, 29 Nov); nextMeetingKpi says "None" for the Company page.
    { label: 'Next meeting', value: nextMeeting.value === 'None' ? EMPTY : nextMeeting.value, sub: nextMeeting.sub, testId: 'kpi-next-meeting' },
    { label: 'Last contacted', value: contacted.value, sub: contacted.sub, testId: 'kpi-last-contacted' },
  ];
  const projectCount = companyId ? (projects?.length ?? 0) : 0;
  const counts: Partial<Record<ContactTab, string>> = { company: company ? '1' : '0', opportunities: String(deals.length), meetings: meetings.length + (moreMeetings ? '+' : ''), tasks: String(taskStats.open), projects: String(projectCount), history: historyList.length + (changes.more ? '+' : '') };

  // Details: the role is amber while it is missing; Source is the company's list.
  const role = p.buyerRole ?? '';
  const source = p.source ?? '';
  const ownerId = p.ownerId ?? null;
  const ownerName = ownerId ? memberName(s, ownerId, p.ownerName) : null;
  const face = (name: string) => (
    <span className="gs-face soft cp-face-sm" aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
  const ownerOptions: Opt[] = [...memberLabels(s)].map(([v, label]) => ({ value: v, label, icon: face(label) }));
  if (ownerId && !ownerOptions.some((o) => o.value === ownerId)) ownerOptions.push({ value: ownerId, label: ownerName ?? 'Former member', icon: face(ownerName ?? '?') });
  const created = changes.entries?.find((e) => e.action === 'created');
  const linkedin = linkedinHref(p.linkedin ?? '');
  const taskLead = deals.find((l) => l.outcome === 'open') ?? deals.find((l) => l.outcome !== 'lost');

  return (
    <Screen title="Contact" parent={{ label: 'Contacts', to: paths.contacts }}>
      <div className="cp" data-testid="contact-page">
        <RecordCrumb parent={{ label: 'Contacts', to: paths.contacts }} name={p.name} />
        <header className="cp-head">
          <span className="gs-face soft ct-avatar" aria-hidden="true">
            {p.initials || initialsOf(p.name)}
          </span>
          <div className="cp-title">
            <h1 className="cp-name" data-testid="record-name">
              {p.name}
            </h1>
            {metaLine && (
              <span className="cp-sub ct-meta" data-testid="contact-meta">
                {metaLine}
              </span>
            )}
          </div>
          <span className="cp-actions ct-actions">
            {mailto ? (
              <a className="gs-btn" href={mailto} data-testid="contact-email" aria-label={`Email ${p.name}`}>
                <Icon name="mail" size={15} />
                Email
              </a>
            ) : (
              <button type="button" className="gs-btn off" aria-disabled="true" data-testid="contact-email" title="Add a valid email address first" onClick={() => flash(`Add a valid email address for ${p.name} first`, 5000)}>
                <Icon name="mail" size={15} />
                Email
              </button>
            )}
            <button type="button" className="gs-btn primary" data-testid="contact-schedule-meeting" disabled={!p.contactId} onClick={schedule}>
              Schedule a meeting
            </button>
            <RowMenu label="More actions" items={menu} buttonClass="cp-iconb" testId="contact-menu-more" />
          </span>
        </header>

        <RecordKpis kpis={kpis} testId="contact-kpis" className="three" />

        <RecordTabs label="Contact" tabs={CONTACT_TABS} tab={tab} counts={counts} onTab={setTab} />

        {tab === 'details' && (
          <div className="cp-dgrid" role="tabpanel" data-testid="panel-details">
            <div className="gs-glass cp-card" data-testid="contact-details">
              <div className="cp-card-head">
                <h2>Contact information</h2>
                <span className="cp-sub">Changes save as you type</span>
              </div>
              <NameRow value={p.name} onSave={patch('name')} />
              <TextRow label="Job title" value={p.role} placeholder="Job title" maxLength={200} onSave={patch('role')} />
              <Row label="Role in the decision" hint={role ? undefined : 'Needed for a complete contact'}>
                <span className={'cp-role ct-role' + (role ? '' : ' missing')}>
                  <Dropdown label="Role in the decision" value={role} placeholder="No role yet" options={[{ value: '', label: 'No role yet' }, ...withCurrent(BUYER_ROLES, role)]} onChange={patch('buyerRole')} width="100%" testId="contact-buyer-role" />
                </span>
              </Row>
              <TextRow label="Org unit" value={p.orgUnit ?? ''} placeholder="e.g. Procurement" maxLength={120} onSave={patch('orgUnit')} />
              <Row label="Source">
                <Dropdown label="Source" value={source} placeholder="Not set" options={[{ value: '', label: 'Not set' }, ...withCurrent(COMPANY_SOURCES, source)]} onChange={patch('source')} width="100%" testId="contact-source" />
              </Row>
              <Row label="Influence on the opportunity" top>
                <textarea className="gs-input cp-notes" aria-label="Influence on the opportunity" rows={2} maxLength={2000} value={p.influence ?? ''} onChange={(e) => store.patchPerson(p.id, { influence: e.target.value })} placeholder="How they shape the decision" />
              </Row>
              <Row label="Email">
                <CheckedInput className="gs-input s" aria-label="Email" type="email" placeholder="name@company.com" value={p.email} check={checkEmail} onSave={patch('email')} onUnsaved={setEmailUnsaved} />
              </Row>
              <Row label="Phone">
                <CheckedInput className="gs-input s" aria-label="Phone" type="tel" placeholder="+381 60 123 4567" value={p.phone} check={checkPhone} onSave={patch('phone')} />
              </Row>
              <Row label="LinkedIn" link={!linkedinUnsaved && linkedin ? { href: linkedin, label: `Open ${p.name} on LinkedIn`, text: 'Open' } : undefined}>
                <CheckedInput className="gs-input s" aria-label="LinkedIn" placeholder="linkedin.com/in/name" value={p.linkedin ?? ''} check={checkLinkedin} onSave={patch('linkedin')} onUnsaved={setLinkedinUnsaved} />
              </Row>
              {/* Kept from the old page: the notes and the custom fields. (Its Documents stay on the opportunity, Last touch became the Last contacted card, the company details are on the Company page.) */}
              <Row label="Notes" top>
                <textarea className="gs-input cp-notes" aria-label="Notes" rows={2} value={p.notes ?? ''} onChange={(e) => store.patchPerson(p.id, { notes: e.target.value })} placeholder="Anything worth knowing" />
              </Row>
              <div className="cp-custom">
                <CustomFieldRows entity="contact" recordId={p.contactId} />
              </div>
            </div>
            <div className="cp-dcol">
              <div className="gs-glass cp-card" data-testid="contact-sales">
                <div className="cp-card-head">
                  <h2>Sales</h2>
                </div>
                {/* The owner starts as the company's owner and stays editable (Aleksandar, 29 Nov). */}
                <Row label="Owner" narrow>
                  <Dropdown
                    label="Contact owner"
                    value={ownerId ?? ''}
                    placeholder="No owner"
                    options={ownerOptions}
                    disabled={!p.contactId}
                    onChange={(v) => {
                      store.patchPerson(p.id, { ownerId: v });
                      flash(`Contact owner changed to ${memberName(s, v)}`);
                    }}
                    width="100%"
                    testId="contact-owner"
                  />
                </Row>
                <Row label="Added" narrow>
                  <span className="cp-text" data-testid="contact-added">
                    {created ? `${longDate(created.changedAt, tz)}${created.actor?.name ? `, by ${created.actor.name}` : ''}` : EMPTY}
                  </span>
                </Row>
              </div>
              <div className="gs-glass cp-card" data-testid="contact-personal">
                <div className="cp-card-head">
                  <h2>Personal</h2>
                  <span className="cp-sub">Visible to everyone with CRM access</span>
                </div>
                <Row label="Birthday" narrow>
                  <CheckedInput className="gs-input s" aria-label="Birthday" placeholder="14.03." inputMode="decimal" value={birthdayText(p.birthday)} check={checkBirthday} onSave={(v) => store.patchPerson(p.id, { birthday: birthdayIso(v, p.birthday) })} />
                </Row>
                <TextRow label="Spouse" value={p.spouseName ?? ''} placeholder="Name" maxLength={200} narrow onSave={patch('spouseName')} />
                <TextRow label="Children" value={p.children ?? ''} placeholder="Names and ages" maxLength={500} narrow onSave={patch('children')} />
                <TextRow label="Pets" value={p.pets ?? ''} placeholder="Pets" maxLength={500} narrow onSave={patch('pets')} />
              </div>
            </div>
          </div>
        )}

        {tab === 'company' && (
          <div className="gs-glass cp-card" role="tabpanel" data-testid="contact-company">
            <div className="cp-card-head">
              <h2>Company</h2>
              {p.contactId && <CompanyPick personId={p.id} currentId={companyId ?? null} label={company ? 'Change' : 'Pick a company'} />}
            </div>
            {company ? (
              <Link to={paths.company(company.id)} className="cp-row cp-mrow" data-testid="contact-company-row">
                <span className="cl-tile" aria-hidden="true">
                  {initialsOf(company.name)}
                </span>
                <span className="cp-contact-text">
                  <b>{company.name}</b>
                  {companyLine(company.industry, companyExtra?.city || company.hq) && <span className="cp-sub">{companyLine(company.industry, companyExtra?.city || company.hq)}</span>}
                </span>
                <span className={'gs-badge ' + STATUS_TAG_TONE[companyExtra?.status ?? 'lead']} data-testid="contact-company-status">
                  {statusTagText(companyExtra?.status ?? 'lead', !!companyExtra?.statusManual)}
                </span>
              </Link>
            ) : (
              <div className="cp-empty">No company yet.</div>
            )}
          </div>
        )}

        {tab === 'opportunities' && (
          <div className="gs-glass cp-card" role="tabpanel" data-testid="contact-opportunities">
            <div className="cp-card-head">
              <h2>Opportunities</h2>
              <button type="button" className="cp-iconb" aria-label="New opportunity" title="New opportunity" data-testid="record-new-deal" onClick={newDeal}>
                <Icon name="plus" size={15} />
              </button>
            </div>
            {deals.length === 0 && <div className="cp-empty">No opportunities yet.</div>}
            {byOutcome(deals).map((l) => (
              <Link key={l.id} to={paths.lead(l.id)} className="cp-row cp-mrow" data-testid="contact-opportunity">
                <span className="cp-contact-text">
                  <b>{l.title?.trim() || l.company}</b>
                  <span className="cp-sub">{opportunityLine(l.outcome, stageOf(s, l).name, moneyTotal(s, [{ currency: l.currency, amount: valueNum(l.value) }]))}</span>
                </span>
                {role && <span className="gs-badge">{role}</span>}
              </Link>
            ))}
          </div>
        )}

        {tab === 'meetings' && (
          <div className="gs-glass cp-card" role="tabpanel" data-testid="contact-meetings">
            <div className="cp-card-head">
              <h2>Meetings</h2>
              {p.contactId && (
                <Link to={paths.calendar({ view: 'table', user: 'all', from: '2000-01-01', to: addDays(today, 5 * 366), contact: p.contactId })} className="cp-link" data-testid="meetings-show-all">
                  Show all
                </Link>
              )}
              <button type="button" className="cp-iconb" aria-label="Schedule a meeting" title="Schedule a meeting" data-testid="contact-add-meeting" disabled={!p.contactId} onClick={schedule}>
                <Icon name="plus" size={15} />
              </button>
            </div>
            {meetings.length === 0 && <div className="cp-empty">No meetings yet.</div>}
            {meetings.map((m) => {
              const a = instantToZoned(m.startsAt, tz);
              return <MeetingRow key={m.id} m={m} tz={tz} sub={meetingLine({ day: a.date, time: a.time, location: m.location, minutesSent: m.externalDelivery === 'sent' })} testId="contact-meeting" />;
            })}
            {moreMeetings && (
              <div className="cp-row cp-more">
                <button type="button" className="cp-link" data-testid="meetings-more" onClick={() => void loadMoreMeetings()}>
                  Show more
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'tasks' && <TasksPanel name={p.name} tasks={tasks} line={taskStats.line} today={today} leadId={taskLead?.id ?? null} prefix="contact" />}

        {tab === 'projects' && (
          <div className="gs-glass cp-card" role="tabpanel" data-testid="contact-projects">
            <div className="cp-card-head">
              <h2>Projects</h2>
            </div>
            {companyId && !projects && !projectsError && <div className="cp-empty">Loading projects</div>}
            {projectsError && <div className="cp-empty">Couldn't load the projects: {projectsError}</div>}
            {(!companyId || projects?.length === 0) && <div className="cp-empty">No projects yet.</div>}
            {companyId && projects?.map((pr) => <ProjectRow key={pr.id} p={pr} testId="contact-project" />)}
          </div>
        )}

        {tab === 'history' && (
          <div className="gs-glass cp-card" role="tabpanel" data-testid="contact-history">
            <div className="cp-card-head">
              <h2>History</h2>
            </div>
            <HistoryList rows={historyList} more={changes.more} failed={changes.failed} loaded={changes.entries !== null || !p.contactId} tz={tz} onMore={changes.loadMore} />
          </div>
        )}
      </div>

      {confirmDelete && (
        <Confirm
          title={`Delete ${p.name}?`}
          text={`They are removed from every opportunity.${primaryOf.length ? ` ${primaryOf.length === 1 ? 'The opportunity' : primaryOf.length + ' opportunities'} where they are the primary contact (${primaryOf.map((l) => l.title || l.company).join(', ')}) will be kept without a primary contact.` : ''} This cannot be undone.`}
          confirmLabel="Delete contact"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            void store.deleteContact(p.id);
          }}
          testId="delete-contact-confirm"
        />
      )}
    </Screen>
  );
}

/** A text field of a glass card that saves as it is typed (the store waits for a pause before it sends). */
function TextRow({ label, value, placeholder, maxLength, narrow, onSave }: { label: string; value: string; placeholder?: string; maxLength?: number; narrow?: boolean; onSave: (v: string) => void }) {
  return (
    <Row label={label} narrow={narrow}>
      <input className="gs-input s" aria-label={label} placeholder={placeholder} maxLength={maxLength} value={value} onChange={(e) => onSave(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </Row>
  );
}

/**
 * Full name: saves as it is typed, like the Company page's Name (CD-478), but never empty. Cleared, it
 * turns red with "A contact needs a name." and nothing is sent; the name it had when the field got
 * focus goes back to the store at once (so a fragment typed on the way down, "A", isn't saved), and
 * back into the field when it is left.
 */
function NameRow({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const atFocus = useRef(value);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  const problem = draft.trim() ? null : 'A contact needs a name.';
  return (
    <Row label="Full name" error={problem}>
      <input
        className="gs-input s"
        aria-label="Full name"
        data-testid="contact-field-name"
        placeholder="Name and surname"
        maxLength={200}
        value={draft}
        aria-invalid={!!problem}
        onFocus={() => {
          focused.current = true;
          atFocus.current = value;
        }}
        onBlur={() => {
          focused.current = false;
          if (problem) setDraft(atFocus.current);
        }}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          if (v.trim()) onSave(v.trim());
          else if (value !== atFocus.current) onSave(atFocus.current);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </Row>
  );
}

/** "Change" on the Company tab: the searchable company list (as New contact's); picking one moves the contact there. */
function CompanyPick({ personId, currentId, label }: { personId: string; currentId: string | null; label: string }) {
  const { s, setPersonCompany } = useStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  const records = companyRecords(s);
  const labels = companyLabels(records);
  const companies = records.map((c) => ({ id: c.id, label: labels.get(c.id) ?? c.name, pib: c.pib })).sort((a, b) => a.label.localeCompare(b.label));
  const query = fold(q.trim());
  const shown = query ? companies.filter((c) => foldIncludes(c.label, query) || c.pib.replace(/\s/g, '').includes(query.replace(/\s/g, ''))) : companies;
  const close = () => {
    setOpen(false);
    setQ('');
  };
  useEscape(open, () => {
    close();
    ref.current?.focus();
  });
  return (
    <>
      <button ref={ref} type="button" className="cp-link" aria-haspopup="dialog" aria-expanded={open} data-testid="contact-company-change" onClick={() => (open ? close() : setOpen(true))}>
        {label}
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop" label="Pick the company" testId="contact-company-pop">
          <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or company ID" aria-label="Search companies" data-testid="contact-company-search" autoFocus />
          <div className="nd-list">
            {shown.length === 0 && <div className="cp-empty">No company matches.</div>}
            {shown.map((o) => (
              <button
                key={o.id}
                type="button"
                className={'gs-opt' + (o.id === currentId ? ' on' : '')}
                data-testid="contact-company-option"
                aria-current={o.id === currentId}
                onClick={() => {
                  close();
                  if (o.id !== currentId) setPersonCompany(personId, o.id);
                }}
              >
                <span>{o.label}</span>
                <span className="ok">
                  <Icon name="check" size={12} />
                </span>
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}
