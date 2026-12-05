import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CustomFieldRows } from '../../components/CustomFields';
import { PROJECT_TAG } from '../../components/GlassRecord';
import { Icon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { DateRangePicker } from '../../components/DateRangePicker';
import { paths } from '../../lib/paths';
import type { ApiProject } from '../../lib/projectsApi';
import { STATUS_TAG_TONE, statusTagText } from '../../store/companyPage';
import { longDate } from '../../store/companyTabs';
import { companyLine } from '../../store/contactPage';
import { contactLine, sponsorTag } from '../../store/opportunityPage';
import { fold, foldIncludes } from '../../store/search';
import { INDUSTRIES, SALE_TYPES, SOURCES, TEAM_SIZES } from '../../store/seed';
import { allPeople, closeIsoOf, companyLabels, companyOfPerson, companyRecords, contactsForLead, EMPTY, funnelOptions, initialsOf, memberLabels, memberName, todayIso } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { Lead } from '../../store/types';
import { Dropdown, type Opt, RemoveX, useEscape } from '../settings/parts';

/** A row of the side cards: the label on the left in grey, the value or control on the right (board C-Opportunity). */
function SideRow({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="cp-row op-srow" data-testid={testId}>
      {/* The label is a text node of its span: the e2e harness finds a field by the span that reads its label. */}
      <span className="op-slabel">{label}</span>
      <span className="op-sval">{children}</span>
    </div>
  );
}

/** A company name worth showing: companyOfPerson says "—" when it doesn't know one. */
const knownCompany = (name: string): boolean => !!name.trim() && name !== '—';

const face = (name: string) => (
  <span className="gs-face soft cp-face-sm" aria-hidden="true">
    {initialsOf(name)}
  </span>
);

/**
 * The Opportunity page's right column (CD-536): Summary (owner, company owner, value, sale type, closing
 * date, funnel, source, projects, created, custom fields), Contacts and Company. Everything saves as it is picked.
 */
export function OpportunitySide({ lead, value, projects, created }: { lead: Lead; value: string; projects: ApiProject[] | null; created: { at: string; by: string | null } | null }) {
  const store = useStore();
  const { s } = store;
  const tz = s.workspace.timezone;
  const company = s.extraCompanies.find((c) => c.id === lead.companyId);
  const ownerOptions: Opt[] = [...memberLabels(s)].map(([v, label]) => ({ value: v, label, icon: face(label) }));
  if (lead.ownerId && !ownerOptions.some((o) => o.value === lead.ownerId)) ownerOptions.push({ value: lead.ownerId, label: memberName(s, lead.ownerId, lead.owner), icon: face(memberName(s, lead.ownerId, lead.owner)) });
  const companyOwner = company?.ownerId ? memberName(s, company.ownerId, company.owner) : null;
  // No source is stored as "—": that is "Not set", not an option.
  const source = known(lead.source);
  const sources = [...new Set([...SOURCES, ...(source ? [source] : [])])].map((v) => ({ value: v, label: v }));

  return (
    <aside className="op-side" aria-label="Opportunity details">
      <div className="gs-glass cp-card" data-testid="opportunity-summary">
        <div className="cp-card-head">
          <h2>Summary</h2>
        </div>
        <SideRow label="Opportunity owner">
          <Dropdown label="Opportunity owner" value={lead.ownerId ?? ''} placeholder="No owner" options={ownerOptions} onChange={(v) => store.patchLead(lead.id, { ownerId: v })} width="100%" testId="deal-owner" />
        </SideRow>
        <SideRow label="Company owner" testId="company-owner">
          <span className="op-stext">{companyOwner ?? EMPTY}</span>
        </SideRow>
        <SideRow label="Value">
          <span className="op-value">
            <b data-testid="deal-value">{value}</b>
            <button type="button" className="cp-link op-small-link" data-testid="open-products" onClick={() => store.openDealProducts(lead.id)}>
              Products
            </button>
          </span>
        </SideRow>
        <SideRow label="Sale type">
          {/* No default (Aleksandar, 29 Nov): an older opportunity without one shows neither picked. */}
          <span className="gs-seg op-seg" role="radiogroup" aria-label="Sale type">
            {SALE_TYPES.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={lead.saleType === t.id} className={lead.saleType === t.id ? 'on' : ''} data-testid={'sale-type-' + t.id} onClick={() => store.patchLead(lead.id, { saleType: t.id })}>
                {t.name}
              </button>
            ))}
          </span>
        </SideRow>
        <SideRow label="Closing date">
          {/* The glass calendar, not the browser's (Aleksandar, 4 Dec); it reads dd.mm.yyyy. */}
          <DateRangePicker
            glass
            single
            label="Closing date"
            value={closeIsoOf(lead) ? { from: closeIsoOf(lead), to: closeIsoOf(lead) } : null}
            month={(closeIsoOf(lead) || todayIso(s.workspace.timezone)).slice(0, 7)}
            placeholder="Pick a date"
            onChange={(r) => store.patchLead(lead.id, { closeDate: r.from })}
            onClear={() => store.patchLead(lead.id, { closeDate: '' })}
            testId="deal-close-date"
          />
        </SideRow>
        <SideRow label="Funnel">
          <Dropdown label="Funnel" value={lead.segment} options={funnelOptions(s)} onChange={(v) => store.patchLeadSegment(lead.id, v)} width="100%" testId="deal-funnel" />
        </SideRow>
        <SideRow label="Source">
          <Dropdown label="Source" value={source} placeholder="Not set" options={sources} onChange={(v) => store.patchLead(lead.id, { source: v })} width="100%" testId="deal-source" />
        </SideRow>
        {!!projects?.length && (
          <SideRow label={projects.length === 1 ? 'Project' : 'Projects'} testId="deal-projects">
            <span className="op-projects">
              {projects.map((p) => (
                <Link key={p.id} to={paths.project(p.id)} className="op-project">
                  <span>{p.code ? `${p.code}, ${p.name}` : p.name}</span>
                  <span className={'gs-badge ' + PROJECT_TAG[p.status].tone}>{PROJECT_TAG[p.status].label}</span>
                </Link>
              ))}
            </span>
          </SideRow>
        )}
        <SideRow label="Created" testId="deal-created">
          <span className="op-stext">{created ? `${longDate(created.at, tz)}${created.by ? `, by ${created.by}` : ''}` : EMPTY}</span>
        </SideRow>
        <div className="cp-custom">
          <CustomFieldRows entity="deal" recordId={lead.id} />
        </div>
      </div>

      <ContactsCard lead={lead} />
      <CompanyCard lead={lead} />
    </aside>
  );
}

/** Contacts on the opportunity: who they are, their role, the Sponsor tags; Add links another contact, × takes one off. */
function ContactsCard({ lead }: { lead: Lead }) {
  const store = useStore();
  const { s } = store;
  const contacts = contactsForLead(s, lead.id);
  return (
    <div className="gs-glass cp-card" data-testid="opportunity-contacts">
      <div className="cp-card-head">
        <h2>Contacts</h2>
        <AddContact lead={lead} assigned={new Set(contacts.map((p) => p.id))} />
      </div>
      {contacts.length === 0 && <div className="cp-empty">No contacts yet.</div>}
      {contacts.map((p) => {
        const tag = sponsorTag(p.contactId, lead.sponsorContactId, lead.powerSponsorContactId);
        const line = contactLine(p.role, p.buyerRole ?? '');
        return (
          <div key={p.id} className="cp-row op-contact" data-testid="opportunity-contact">
            <Link to={paths.contact(p.contactId ?? p.id)} className="op-contact-link">
              <span className="gs-face soft" aria-hidden="true">
                {p.initials || initialsOf(p.name)}
              </span>
              <span className="cp-contact-text">
                <b>{p.name}</b>
                <span className="cp-sub">{line || EMPTY}</span>
              </span>
            </Link>
            {tag && <span className="gs-badge green">{tag}</span>}
            <RemoveX label={`Take ${p.name} off this opportunity`} onClick={() => store.unlinkPerson(lead.id, p.id)} />
          </div>
        );
      })}
    </div>
  );
}

/** "Add": the contact directory, searchable by name or company; a pick puts the contact on the opportunity. */
function AddContact({ lead, assigned }: { lead: Lead; assigned: Set<string> }) {
  const store = useStore();
  const { s } = store;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  const query = fold(q.trim());
  const shown = allPeople(s)
    .filter((p) => !assigned.has(p.id))
    .filter((p) => !query || foldIncludes(p.name, query) || foldIncludes(companyOfPerson(s, p), query))
    .slice(0, 50);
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
      <button ref={ref} type="button" className="cp-link op-add-link" aria-haspopup="dialog" aria-expanded={open} data-testid="opportunity-add-contact" onClick={() => (open ? close() : setOpen(true))}>
        <Icon name="plus" size={13} />
        Add
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop" label="Add a contact" testId="opportunity-contact-pop">
          <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or company" aria-label="Search contacts" autoFocus />
          <div className="nd-list">
            {shown.length === 0 && <div className="cp-empty">No contact matches.</div>}
            {shown.map((p) => (
              <button
                key={p.id}
                type="button"
                className="gs-opt"
                data-testid="opportunity-contact-option"
                onClick={() => {
                  close();
                  store.linkPerson(lead.id, p.id);
                }}
              >
                <span>
                  {p.name}
                  {knownCompany(companyOfPerson(s, p)) && <span className="cp-sub"> {companyOfPerson(s, p)}</span>}
                </span>
              </button>
            ))}
          </div>
          {/* Someone not in the CRM yet: New contact, at this opportunity's company, joins it (Aleksandar, 4 Dec). */}
          <button
            type="button"
            className="gs-opt op-new-contact"
            data-testid="opportunity-new-contact"
            onClick={() => {
              close();
              ref.current?.focus();
              store.set({ contactOpen: true, contactDealId: lead.id, contactCompanyId: null });
            }}
          >
            <Icon name="plus" size={13} />
            New contact
          </button>
        </Popover>
      )}
    </>
  );
}

/** A known value: the company record says "—" for one it doesn't have. */
const known = (v: string | undefined): string => (v && v !== '—' ? v : '');
const withCurrent = (list: readonly string[], cur: string): Opt[] => [{ value: '', label: 'Not set' }, ...[...new Set([...list, ...(cur ? [cur] : [])])].map((v) => ({ value: v, label: v }))];

/**
 * The opportunity's company, below Contacts (Aleksandar, 5 Dec; the old page's Company section, CD-83):
 * which company it is, linked to its page with its status, Change to pick another, and its industry,
 * HQ and team size, which save on the company.
 */
function CompanyCard({ lead }: { lead: Lead }) {
  const store = useStore();
  const { s } = store;
  const rec = companyRecords(s).find((r) => r.id === lead.companyId);
  const extra = s.extraCompanies.find((c) => c.id === lead.companyId);
  const industry = known(rec?.industry ?? lead.industry);
  const size = known(rec?.size ?? lead.size);
  const line = companyLine(industry, extra?.city || rec?.hq);
  const status = extra?.status ?? 'lead';
  return (
    <div className="gs-glass cp-card" data-testid="opportunity-company">
      <div className="cp-card-head">
        <h2>Company</h2>
        <ChangeCompany lead={lead} label={rec ? 'Change' : 'Pick a company'} />
      </div>
      {rec ? (
        <>
          <Link to={paths.company(rec.id)} className="cp-row cp-mrow" data-testid="opportunity-company-row">
            <span className="cl-tile" aria-hidden="true">
              {initialsOf(rec.name)}
            </span>
            <span className="cp-contact-text">
              <b>{rec.name}</b>
              {line && <span className="cp-sub">{line}</span>}
            </span>
            <span className={'gs-badge ' + STATUS_TAG_TONE[status]} data-testid="opportunity-company-status">
              {statusTagText(status, !!extra?.statusManual)}
            </span>
          </Link>
          <SideRow label="Industry">
            <Dropdown label="Industry" value={industry} placeholder="Not set" options={withCurrent(INDUSTRIES, industry)} onChange={(v) => store.patchLead(lead.id, { industry: v })} width="100%" testId="opportunity-company-industry" />
          </SideRow>
          <SideRow label="HQ">
            <HqInput value={known(rec.hq)} onSave={(v) => store.patchLead(lead.id, { hq: v })} />
          </SideRow>
          <SideRow label="Team size">
            <Dropdown label="Team size" value={size} placeholder="Not set" options={withCurrent(TEAM_SIZES, size)} onChange={(v) => store.patchLead(lead.id, { size: v })} width="100%" testId="opportunity-company-size" />
          </SideRow>
        </>
      ) : (
        <div className="cp-empty">No company yet.</div>
      )}
    </div>
  );
}

/** HQ, saved as it is typed; what's being typed isn't replaced by the saved value coming back. */
function HqInput({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  return (
    <input
      className="gs-input s"
      aria-label="HQ"
      placeholder="City or region"
      data-testid="opportunity-company-hq"
      value={draft}
      onFocus={() => (focused.current = true)}
      onBlur={() => (focused.current = false)}
      onChange={(e) => {
        setDraft(e.target.value);
        onSave(e.target.value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

/** "Change": the companies, searchable by name or company ID; a pick moves the opportunity to that company. */
function ChangeCompany({ lead, label }: { lead: Lead; label: string }) {
  const store = useStore();
  const { s } = store;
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
      <button ref={ref} type="button" className="cp-link" aria-haspopup="dialog" aria-expanded={open} data-testid="opportunity-company-change" onClick={() => (open ? close() : setOpen(true))}>
        {label}
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop" label="Pick the company" testId="opportunity-company-pop">
          <input className="gs-input s" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or company ID" aria-label="Search companies" data-testid="opportunity-company-search" autoFocus />
          <div className="nd-list">
            {shown.length === 0 && <div className="cp-empty">No company matches.</div>}
            {shown.map((o) => (
              <button
                key={o.id}
                type="button"
                className={'gs-opt' + (o.id === lead.companyId ? ' on' : '')}
                data-testid="opportunity-company-option"
                aria-current={o.id === lead.companyId}
                onClick={() => {
                  close();
                  ref.current?.focus();
                  if (o.id !== lead.companyId) store.patchLead(lead.id, { companyId: o.id });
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
