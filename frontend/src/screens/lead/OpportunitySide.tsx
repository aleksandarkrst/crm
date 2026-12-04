import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CustomFieldRows } from '../../components/CustomFields';
import { PROJECT_TAG } from '../../components/GlassRecord';
import { Icon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { DateRangePicker } from '../../components/DateRangePicker';
import { paths } from '../../lib/paths';
import type { ApiProject } from '../../lib/projectsApi';
import { longDate } from '../../store/companyTabs';
import { contactLine, sponsorTag } from '../../store/opportunityPage';
import { fold, foldIncludes } from '../../store/search';
import { SALE_TYPES, SOURCES } from '../../store/seed';
import { allPeople, closeIsoOf, companyOfPerson, contactsForLead, EMPTY, funnelOptions, initialsOf, memberLabels, memberName, todayIso } from '../../store/selectors';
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
 * date, funnel, source, projects, created, custom fields) and Contacts. Everything saves as it is picked.
 */
export function OpportunitySide({ lead, value, projects, created }: { lead: Lead; value: string; projects: ApiProject[] | null; created: { at: string; by: string | null } | null }) {
  const store = useStore();
  const { s } = store;
  const tz = s.workspace.timezone;
  const company = s.extraCompanies.find((c) => c.id === lead.companyId);
  const ownerOptions: Opt[] = [...memberLabels(s)].map(([v, label]) => ({ value: v, label, icon: face(label) }));
  if (lead.ownerId && !ownerOptions.some((o) => o.value === lead.ownerId)) ownerOptions.push({ value: lead.ownerId, label: memberName(s, lead.ownerId, lead.owner), icon: face(memberName(s, lead.ownerId, lead.owner)) });
  const companyOwner = company?.ownerId ? memberName(s, company.ownerId, company.owner) : null;
  const sources = [...new Set([...SOURCES, ...(lead.source ? [lead.source] : [])])].map((v) => ({ value: v, label: v }));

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
          <Dropdown label="Source" value={lead.source} placeholder="Not set" options={sources} onChange={(v) => store.patchLead(lead.id, { source: v })} width="100%" testId="deal-source" />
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
