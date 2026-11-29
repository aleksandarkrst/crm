import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataActions } from '../components/DataActions';
import { FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { paths } from '../lib/paths';
import { matchesSearch } from '../store/companyList';
import { byCompanyThenName, compareColumn, contactSummary } from '../store/contactList';
import { contactsCsv } from '../store/exportCsv';
import { contactPageFields, filterPeople } from '../store/filterFields';
import { applyFilters, clearAll } from '../store/filters';
import { allPeople, companyIdOfPerson, companyOfPerson, EMPTY, initialsOf, memberName, todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { usePageFilters } from '../store/usePageFilters';

type Key = 'name' | 'title' | 'company' | 'role' | 'owner' | 'phone';
const COLUMNS: { key: Key; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'title', label: 'Job title' },
  { key: 'company', label: 'Company' },
  { key: 'role', label: 'Role in the decision' },
  { key: 'owner', label: 'Owner' },
  { key: 'phone', label: 'Phone' },
];

/** A value the store marks as missing with "—" (a deal's primary contact without a title, say) is empty here. */
const text = (v: string | undefined) => (v && v.trim() !== '—' ? v : '');

/**
 * Contacts (CD-537, board C-Contacts): every contact across companies with their role in the
 * decision, so the gaps show: an amber "Missing" tag where no role is picked. The pinned filters are
 * Company, Role in the decision and Owner (the contact's own owner, which starts as its company's
 * owner); "+ Filter" adds any other. The top bar search filters the table as you type. By default the
 * rows are by company, then name, contacts without a company last; a header sorts by its column.
 */
export function Contacts() {
  const { s, set, openContact, session } = useStore();
  const fields = useMemo(() => contactPageFields(s), [s]);
  const [filters, setFilters] = usePageFilters('contacts', clearAll(fields));
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 } | null>(null);
  // The search belongs to this page: leaving it clears the top bar.
  useEffect(() => () => set({ listSearch: '' }), [set]);

  const all = allPeople(s);
  const rows = applyFilters(all, fields, filters, { today: todayIso(s.workspace.timezone), fiscalMonth: s.workspace.fiscalMonth })
    .map((p) => {
      const companyId = companyIdOfPerson(s, p);
      const company = companyOfPerson(s, p);
      return {
        id: p.id,
        href: paths.contact(p.contactId ?? p.id),
        name: p.name,
        email: text(p.email),
        title: text(p.role),
        companyId,
        company: company && company !== '—' ? company : null,
        buyerRole: p.buyerRole ?? '',
        // The contact's own owner (from the contacts API), not the owner of a deal they are on.
        owner: p.ownerId ? memberName(s, p.ownerId, p.ownerName) : '',
        phone: text(p.phone),
      };
    })
    .filter((r) => matchesSearch(s.listSearch, [r.name, r.email, r.title, r.company, r.phone]));
  const value = (r: (typeof rows)[number], key: Key): string => (key === 'role' ? r.buyerRole : key === 'company' ? (r.company ?? '') : r[key]);
  rows.sort((a, b) => (sort ? compareColumn(value(a, sort.key), value(b, sort.key), sort.dir) : 0) || byCompanyThenName(a, b));
  const toggle = (key: Key) => setSort((cur) => (cur?.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const clear = () => {
    setFilters(clearAll(fields));
    set({ listSearch: '' });
  };
  const newContact = () => set({ contactOpen: true, contactDealId: '', contactCompanyId: null });
  const summary = contactSummary(all.map((p) => ({ companyId: companyIdOfPerson(s, p), buyerRole: p.buyerRole })));

  return (
    <Screen title="Contacts">
      <div className="kl-head">
        <span className="kl-summary" data-testid="contacts-summary">
          {summary}
        </span>
        <span className="cl-actions">
          <button type="button" className="gs-btn primary cl-new" data-testid="contacts-new" onClick={newContact}>
            New contact
          </button>
          <DataActions type="contacts" count={rows.length} exportCsv={() => contactsCsv(s, rows.map((r) => ({ id: r.id, company: r.company ?? '', companyId: r.companyId })))} />
        </span>
      </div>
      <div className="ov-fbar cl-bar">
        <FilterRow fields={fields} value={filters} onChange={setFilters} people={filterPeople(s, session.userId)} me={session.userId} />
        <span className="kl-count" data-testid="contacts-count">
          {rows.length} of {all.length} contacts
        </span>
      </div>

      <section className="gs-glass cl-card">
        {all.length === 0 ? (
          <div className="cl-empty" data-testid="contacts-empty">
            <span>No contacts yet. Add the first one.</span>
            <button type="button" className="gs-btn primary" onClick={newContact}>
              New contact
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="cl-empty" data-testid="contacts-no-match">
            <span>No contacts match these filters.</span>
            <button type="button" className="cl-link" onClick={clear}>
              Clear filters
            </button>
          </div>
        ) : (
          <div className="cl-scroll">
            <table className="cl-table" data-testid="contacts-table">
              <thead>
                <tr>
                  {COLUMNS.map((col) => {
                    const on = sort?.key === col.key;
                    return (
                      <th key={col.key} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                        <button type="button" className={'cl-sort' + (on ? ' on' : '')} onClick={() => toggle(col.key)}>
                          {col.label}
                          {on && <span aria-hidden="true">{sort.dir === 1 ? '↑' : '↓'}</span>}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="cl-row" data-testid="contact-row" onClick={() => openContact(r.id)}>
                    <td>
                      {/* The row opens the contact; the link is there for keyboards and a new tab. */}
                      <Link to={r.href} className="cl-co" onClick={(e) => e.stopPropagation()}>
                        <span className="gs-face soft" aria-hidden="true">
                          {initialsOf(r.name)}
                        </span>
                        <span className="cl-text">
                          <b>{r.name}</b>
                          {r.email && <span className="cl-sub">{r.email}</span>}
                        </span>
                      </Link>
                    </td>
                    <td>{r.title || EMPTY}</td>
                    <td>
                      {r.companyId && r.company ? (
                        <Link to={paths.company(r.companyId)} className="kl-company" data-testid="contact-row-company" onClick={(e) => e.stopPropagation()}>
                          {r.company}
                        </Link>
                      ) : (
                        (r.company ?? EMPTY)
                      )}
                    </td>
                    <td>
                      {r.buyerRole || (
                        <span className="gs-badge amber" data-testid="contact-row-missing">
                          Missing
                        </span>
                      )}
                    </td>
                    <td className="kl-nw">{r.owner || EMPTY}</td>
                    <td className="kl-nw kl-phone">{r.phone || EMPTY}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Screen>
  );
}
