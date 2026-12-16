import { type ReactNode, useRef, useState } from 'react';
import { Popover } from '../../components/Popover';
import type { ApiEmployeeStatus } from '../../lib/api';
import { fold, foldIncludes } from '../../store/filters';
import { ACCOUNT_LABEL, DEFAULT_STATUSES, ISSUE_FILTERS, type PeopleFilters, STATUS_LABEL } from '../../store/people';

type Opt = { value: string; label: string; sub?: string };

const tick = (on: boolean) => (
  <span className={'emg-tick' + (on ? ' on' : '')} aria-hidden>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  </span>
);

/**
 * One filter chip (the Employees chips, CD-590): the label, what is picked ("Any" when nothing), and a
 * menu of ticked rows. `single` picks one (or "Any"); `min1` keeps one ticked (Status); a long list gets a
 * search. `extra` sits under the rows (the Manager's reports).
 */
function Chip({ testId, label, options, value, onChange, single, min1, set, text, extra, search }: { testId: string; label: string; options: Opt[]; value: readonly string[]; onChange: (v: string[]) => void; single?: boolean; min1?: boolean; set: boolean; text?: string; extra?: ReactNode; search?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLButtonElement>(null);
  const query = fold(q.trim());
  const shown = query ? options.filter((o) => foldIncludes(`${o.label} ${o.sub ?? ''}`, query)) : options;
  const close = () => {
    setOpen(false);
    setQ('');
  };
  const current = text ?? (value.length ? options.filter((o) => value.includes(o.value)).map((o) => o.label).join(', ') : 'Any');
  return (
    <>
      <button ref={ref} type="button" className={'fr-chip tog-chip emo-chip' + (set ? ' on' : '')} data-testid={testId} aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <span className="fr-chip-label">{label}</span>
        <span className="fr-chip-val">{current}</span>
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} label={label} className="fr-pop emg-chip-pop emo-chip-pop" testId={`${testId}-pop`} keepOnScroll>
          {search && (
            <div className="fr-search">
              <input className="fr-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} autoFocus />
            </div>
          )}
          <div className="fr-list">
            {!min1 && !query && (
              <button type="button" className="fr-opt" data-testid="filter-option" data-value="" aria-pressed={!value.length} onClick={() => onChange([])}>
                <span className="fr-opt-text">Any</span>
                {tick(!value.length)}
              </button>
            )}
            {shown.map((o) => {
              const on = value.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  className="fr-opt"
                  data-testid="filter-option"
                  data-value={o.value}
                  aria-pressed={on}
                  disabled={min1 && on && value.length === 1}
                  onClick={() => onChange(single ? (on ? [] : [o.value]) : on ? value.filter((v) => v !== o.value) : options.filter((x) => x.value === o.value || value.includes(x.value)).map((x) => x.value))}
                >
                  <span className="fr-opt-text">
                    {o.label}
                    {o.sub && <span className="fr-sub">{o.sub}</span>}
                  </span>
                  {tick(on)}
                </button>
              );
            })}
            {!shown.length && <span className="fr-none">No matches.</span>}
          </div>
          {extra}
        </Popover>
      )}
    </>
  );
}

type Key = 'unit' | 'manager' | 'account' | 'issues';
const ADD_LABEL: Record<Key, string> = { unit: 'Unit', manager: 'Manager', account: 'Account', issues: 'Data issues' };

/**
 * The Org chart's filters (board HRM-Org): Unit, Manager and Status pinned; Account and Data issues
 * for Admins under "+ Filter"; Clear when anything differs from the default. Phones show Status only,
 * the rest under "+ Filter". Everything lives in the URL.
 */
export function OrgFilters({
  filters,
  update,
  admin,
  phone,
  units,
  managers,
  me,
}: {
  filters: PeopleFilters;
  update: (patch: Record<string, string | null>) => void;
  admin: boolean;
  phone: boolean;
  /** Every unit by path, top-down. */
  units: Opt[];
  /** People someone reports to (and the picked one). */
  managers: { id: string; fullName: string; jobTitle: string | null }[];
  me: string | null;
}) {
  const [added, setAdded] = useState<Key[]>([]);
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);

  const isSet: Record<Key, boolean> = { unit: filters.unitIds.length > 0, manager: !!filters.managerId, account: filters.accounts.length > 0, issues: filters.issues.length > 0 };
  const optional: Key[] = [...(phone ? (['unit', 'manager'] as Key[]) : []), ...(admin ? (['account', 'issues'] as Key[]) : [])];
  const shows = (k: Key) => !optional.includes(k) || isSet[k] || added.includes(k);
  const hidden = optional.filter((k) => !shows(k));
  const statusChoices: ApiEmployeeStatus[] = admin ? ['active', 'leaving', 'inactive'] : ['active', 'leaving'];
  const statusDefault = filters.statuses.length === DEFAULT_STATUSES.length && DEFAULT_STATUSES.every((st) => filters.statuses.includes(st));
  const dirty = Object.values(isSet).some(Boolean) || !statusDefault;
  const clear = () => {
    setAdded([]);
    update({ unit: null, dept: null, team: null, manager: null, scope: null, status: null, account: null, issues: null });
  };

  const manager = managers.find((m) => m.id === filters.managerId);
  const managerText = manager ? (filters.managerScope === 'indirect' ? `${manager.fullName}, all reports` : manager.fullName) : 'Any';
  const scopeRow = (scope: 'direct' | 'indirect', label: string) => {
    const on = filters.managerScope === scope;
    return (
      <button type="button" className="fr-opt" data-value={scope} aria-pressed={on} onClick={() => update({ scope: scope === 'indirect' ? 'indirect' : null })}>
        <span className="fr-opt-text">{label}</span>
        {tick(on)}
      </button>
    );
  };

  return (
    <div className="emo-filters" data-testid="org-filters">
      {shows('unit') && <Chip testId="org-filter-unit" label="Unit" options={units} value={filters.unitIds} set={isSet.unit} search={units.length > 7} onChange={(ids) => update({ unit: ids.join(',') || null, dept: null, team: null })} />}
      {shows('manager') && (
        <Chip
          testId="org-filter-manager"
          label="Manager"
          single
          search
          set={isSet.manager}
          text={managerText}
          options={managers.map((m) => ({ value: m.id, label: m.id === me ? `${m.fullName} (you)` : m.fullName, sub: m.jobTitle ?? undefined }))}
          value={filters.managerId ? [filters.managerId] : []}
          onChange={(v) => update({ manager: v[0] ?? null, ...(v[0] ? {} : { scope: null }) })}
          extra={
            filters.managerId && (
              <div className="fr-list emo-scope" role="group" aria-label="Reports" data-testid="org-filter-scope">
                {scopeRow('direct', 'Direct reports only')}
                {scopeRow('indirect', 'Including indirect reports')}
              </div>
            )
          }
        />
      )}
      <Chip
        testId="org-filter-status"
        label="Status"
        min1
        set={!statusDefault}
        options={statusChoices.map((st) => ({ value: st, label: STATUS_LABEL[st] }))}
        value={filters.statuses}
        onChange={(v) => {
          const next = statusChoices.filter((st) => v.includes(st));
          update({ status: next.join(',') === DEFAULT_STATUSES.join(',') ? null : next.join(',') });
        }}
      />
      {shows('account') && admin && <Chip testId="org-filter-account" label="Account" options={(['linked', 'invited', 'none'] as const).map((a) => ({ value: a, label: ACCOUNT_LABEL[a] }))} value={filters.accounts} set={isSet.account} onChange={(v) => update({ account: v.join(',') || null })} />}
      {shows('issues') && admin && <Chip testId="org-filter-issues" label="Data issues" options={ISSUE_FILTERS} value={filters.issues} set={isSet.issues} onChange={(v) => update({ issues: v.join(',') || null })} />}
      {hidden.length > 0 && (
        <>
          <button ref={addRef} type="button" className="fr-add" data-testid="org-filter-add" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>Filter</span>
          </button>
          {adding && (
            <Popover anchor={addRef} onClose={() => setAdding(false)} label="Add a filter" className="fr-pop emg-chip-pop" testId="org-filter-add-pop" keepOnScroll>
              <div className="fr-list">
                {hidden.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="fr-opt"
                    data-testid={`org-filter-add-${k}`}
                    onClick={() => {
                      setAdding(false);
                      setAdded((a) => [...a, k]);
                    }}
                  >
                    <span className="fr-opt-text">{ADD_LABEL[k]}</span>
                  </button>
                ))}
              </div>
            </Popover>
          )}
        </>
      )}
      {dirty && (
        <button type="button" className="fr-clear" data-testid="org-filter-clear" onClick={clear}>
          Clear
        </button>
      )}
    </div>
  );
}
