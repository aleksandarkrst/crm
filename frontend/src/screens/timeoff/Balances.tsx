import { type MouseEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { downloadBlob } from '../../lib/csv';
import { paths } from '../../lib/paths';
import { type ApiBalanceRow, type ApiBalancesTable, type ApiTimeOffPolicy, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { balancesFilters, employeesCount, expiringLabel, managerOptions, rowSubLine, selectedShown, signedDays, sortByName } from '../../store/timeOffBalances';
import { Dropdown, Modal } from '../settings/parts';
import { AdjustBalanceDialog } from './AdjustBalanceDialog';
import { RowDots, ValueChip } from './parts';
import '../../styles/timeoff-balances.css';

/** The six figures under the name on a phone card, label over value (board TO-Balances-Phone). */
const FIGURES = ['Entitlement', 'Carried', 'Adjusted', 'Used', 'Scheduled', 'Pending'] as const;

/**
 * Time off → Balances (CD-579, boards TO-Balances, TO-ChangePolicy, TO-Recalculate, TO-AdjustBalance,
 * TO-Balances-Phone; spec 6.5 before): one row of the Year, Unit, Manager and Policy chips and Has
 * expiring days, with (Admins and the owner) Change policy, Recalculate and Export CSV on the right;
 * then everyone's figures for the year in a glass table, the note under it. Admins select rows for the
 * bulk actions and have a plain row ⋯ with Adjust balance; managers read their reports' rows only. A
 * row (outside its checkbox and ⋯) opens the employee card. At 600 px and below each row is a card.
 */
export function Balances({ params, go }: { params: URLSearchParams; go: (next: Partial<Record<string, string | null | undefined>>) => void }) {
  const { s, flash, employeeCard } = useStore();
  const navigate = useNavigate();
  const filters = balancesFilters(params);
  const key = JSON.stringify(filters);
  // Kept with the filters it was read for: while another filter's table loads, the one on screen is dimmed and can't be acted on.
  const { data: read, error, reload } = useProjectsRead<{ key: string; table: ApiBalancesTable }>(true, async () => ({ key, table: await timeOffApi.balances(filters) }), `timeoff:balances:${key}`, 'timeOffRev');
  const { data: policies } = useProjectsRead<ApiTimeOffPolicy[]>(true, () => timeOffApi.policies.list(), 'timeoff:policies', 'timeOffRev');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [adjusting, setAdjusting] = useState<ApiBalanceRow['employee'] | null>(null);
  const pickers = s.peoplePickers;
  const orgRev = s.orgRev;
  useEffect(() => {
    void employeeCard.ensurePickers();
  }, [employeeCard, orgRev]);
  if (error)
    return (
      <div className="gs-glass tog-card tog-problem">
        <h2>Balances could not be loaded</h2>
        <p>{error}</p>
      </div>
    );
  if (!read) return <p className="tog-help">Loading</p>;

  const data = read.table;
  const stale = read.key !== key;
  const year = data.year;
  const rows = sortByName(data.rows);
  const admin = data.canAdjust;
  const ids = selectedShown(selected, rows);
  const allSelected = rows.length > 0 && ids.length === rows.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.employee.id)));
  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const changePolicy = async (target: string) => {
    setBusy(true);
    try {
      const res = await timeOffApi.bulkPolicy(ids, target);
      flash(`${employeesCount(res.changed)} moved to ${policies?.find((p) => p.id === target)?.name ?? 'the policy'}. It applies from next year; Recalculate applies it to ${year}.`);
      setSelected(new Set());
      await reload();
    } catch (err) {
      flash(projectError(err), 6000, true);
    }
    setPicking(false);
    setBusy(false);
  };
  const recalculate = async () => {
    setBusy(true);
    try {
      const res = await timeOffApi.bulkRecalculate(ids, year);
      flash(res.changed ? `${res.changed} ${res.changed === 1 ? 'entitlement' : 'entitlements'} changed` : 'Nothing changed');
      setSelected(new Set());
      await reload();
    } catch (err) {
      flash(projectError(err), 6000, true);
    }
    setAsking(false);
    setBusy(false);
  };
  const exportCsv = async () => {
    setBusy(true);
    try {
      downloadBlob(`pultly-vacation-balances-${year}.csv`, await timeOffApi.balancesCsv(filters));
    } catch (err) {
      flash(projectError(err), 6000, true);
    }
    setBusy(false);
  };
  /** A row click opens the employee card, unless it was on the checkbox, the ⋯ (or its menu) or the name's link. */
  const openRow = (e: MouseEvent<HTMLElement>, id: string) => {
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target) || target.closest('input, button, a, label, .gs-dd')) return;
    navigate(paths.employee(id));
  };

  const units = pickers?.units ?? [];
  // Every manager, not only those of the rows shown (an empty or one-manager table kept the chip from naming its value).
  const managers = managerOptions(pickers?.employees ?? [], filters.managerId ?? null);
  // Newest first, as on My time off.
  const years = [data.currentYear + 1, data.currentYear, data.currentYear - 1];
  return (
    <div className="tog-page tob-page" data-testid="balances" data-admin={admin ? 'true' : 'false'}>
      <div className="tog-bar tob-bar">
        <div className="tob-chips">
          <ValueChip id="year" label="Year" value={String(filters.year ?? data.currentYear)} options={years.map((y) => ({ value: String(y), label: String(y) }))} onPick={(v) => go({ year: !v || Number(v) === data.currentYear ? null : v })} />
          <ValueChip id="unit" label="Unit" allLabel="All" value={filters.unitId ?? null} options={units.map((u) => ({ value: u.id, label: u.name }))} onPick={(v) => go({ unit: v })} />
          <ValueChip id="manager" label="Manager" allLabel="All" value={filters.managerId ?? null} options={managers} onPick={(v) => go({ manager: v })} />
          <ValueChip id="policy" label="Policy" allLabel="All" value={filters.policyId ?? null} options={(policies ?? []).map((p) => ({ value: p.id, label: p.name }))} onPick={(v) => go({ policy: v })} />
          <label className={'fr-chip tob-check' + (filters.expiring ? ' on' : '')} data-testid="filter-chip-expiring">
            <input type="checkbox" checked={!!filters.expiring} onChange={(e) => go({ expiring: e.target.checked ? '1' : null })} data-testid="balances-expiring" />
            Has expiring days
          </label>
        </div>
        {admin && (
          <div className="tob-actions">
            <button type="button" className="gs-btn tob-bulk" disabled={busy || stale || !ids.length || !policies?.length} onClick={() => setPicking(true)} data-testid="balances-change-policy">
              Change policy{ids.length ? ` (${ids.length})` : ''}
            </button>
            <button type="button" className="gs-btn tob-bulk" disabled={busy || stale || !ids.length} onClick={() => setAsking(true)} data-testid="balances-recalculate">
              Recalculate{ids.length ? ` (${ids.length})` : ''}
            </button>
            <button type="button" className="gs-btn tob-csv" disabled={busy || stale} onClick={() => void exportCsv()} data-testid="balances-csv">
              Export CSV
            </button>
          </div>
        )}
      </div>

      <section className={'gs-glass tog-card tob-card' + (stale ? ' loading' : '')} aria-busy={stale} data-loading={stale ? 'true' : undefined}>
        {rows.length === 0 ? (
          <p className="tog-card-empty tob-empty" data-testid="balances-empty">
            Nobody matches these filters.
          </p>
        ) : (
          <div className="tog-scroll">
            <table className={'tog-table tob-table' + (admin ? ' admin' : '')} data-testid="balances-table">
              <thead>
                <tr>
                  <th>
                    {admin ? (
                      <label className="tog-check tob-all">
                        <input type="checkbox" checked={allSelected} disabled={stale} onChange={toggleAll} aria-label="Select all" data-testid="balances-select-all" />
                        Employee
                      </label>
                    ) : (
                      'Employee'
                    )}
                  </th>
                  <th>Policy</th>
                  <th className="num">Entitlement</th>
                  <th className="num">Carried</th>
                  <th className="num">Adjusted</th>
                  <th className="num">Used</th>
                  <th className="num">Scheduled</th>
                  <th className="num">Pending</th>
                  <th className="num">Remaining</th>
                  <th className="num">Expiring 30 Jun</th>
                  <th>Two-week part</th>
                  {admin && (
                    <th className="end">
                      <span className="tog-hidden">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const f = r.figures;
                  const sub = rowSubLine(r);
                  const values = [f.entitlement, f.carriedOver, signedDays(f.adjustments), f.used, f.scheduled, f.pending];
                  return (
                    <tr key={r.employee.id} className="tob-row" data-testid="balance-row" data-employee={r.employee.id} aria-selected={admin ? selected.has(r.employee.id) : undefined} onClick={(e) => openRow(e, r.employee.id)}>
                      <td className="tob-who">
                        <span className="tob-who-in">
                          {admin && <input type="checkbox" className="tob-pick" checked={selected.has(r.employee.id)} disabled={stale} onChange={() => toggle(r.employee.id)} aria-label={`Select ${r.employee.fullName}`} data-testid="balance-select" />}
                          <span className="tog-cell2">
                            <Link className="tob-name" to={paths.employee(r.employee.id)}>
                              {r.employee.fullName}
                            </Link>
                            <span className="tog-sub tob-desk" data-testid="balance-sub">
                              {sub}
                            </span>
                            <span className="tog-sub tob-phone">{[sub, r.policy.name].filter(Boolean).join(', ')}</span>
                          </span>
                        </span>
                      </td>
                      <td className="tob-policy" title={r.policy.name}>
                        {r.policy.name}
                      </td>
                      {values.map((v, i) => (
                        <td key={FIGURES[i]} className="num tob-fig" data-label={FIGURES[i]}>
                          {v}
                        </td>
                      ))}
                      <td className="num tob-remaining" data-testid="balance-remaining">
                        <b>{f.remaining}</b>
                        <span className="tog-sub tob-phone">remaining</span>
                      </td>
                      <td className="num tob-expiring" data-testid="balance-expiring">
                        {expiringLabel(f.carryRemaining)}
                      </td>
                      <td className="tob-two">
                        <span className="tob-desk">{f.twoWeekPart ? 'Taken' : 'Not yet'}</span>
                        <span className="tog-sub tob-phone">Two-week part: {f.twoWeekPart ? 'taken' : 'not yet'}</span>
                      </td>
                      {admin && (
                        <td className="end tob-menu">
                          <RowDots label={`Actions for ${r.employee.fullName}`} items={[{ label: 'Adjust balance', onClick: () => setAdjusting(r.employee), testId: 'balance-adjust' }]} testId="balance-menu" />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="tob-note">Managers see their direct and indirect reports; Admins see everyone. A row opens the employee card.</p>

      {picking && policies && <ChangePolicyDialog policies={policies} count={ids.length} busy={busy} onClose={() => !busy && setPicking(false)} onPick={(id) => void changePolicy(id)} />}
      {asking && (
        <Modal title={`Recalculate ${year} for ${employeesCount(ids.length)}?`} desc="Each entitlement is computed again with the employee’s current policy, start date and prior experience. Years with approved days are recalculated too." onClose={() => !busy && setAsking(false)} narrow testId="glass-confirm">
          <div className="gs-sheet-actions">
            <button type="button" className="gs-btn" disabled={busy} onClick={() => setAsking(false)}>
              Back
            </button>
            <button type="button" className="gs-btn primary" disabled={busy} data-testid="gs-confirm" autoFocus onClick={() => void recalculate()}>
              Recalculate
            </button>
          </div>
        </Modal>
      )}
      {adjusting && (
        <AdjustBalanceDialog
          employee={adjusting}
          year={year}
          currentYear={data.currentYear}
          onClose={(saved) => {
            setAdjusting(null);
            if (saved) void reload();
          }}
        />
      )}
    </div>
  );
}

/** Change policy (board TO-ChangePolicy): the policies in a glass select, the default first picked and marked. */
function ChangePolicyDialog({ policies, count, busy, onClose, onPick }: { policies: ApiTimeOffPolicy[]; count: number; busy: boolean; onClose: () => void; onPick: (policyId: string) => void }) {
  const [policyId, setPolicyId] = useState(policies.find((p) => p.isDefault)?.id ?? policies[0]?.id ?? '');
  return (
    <Modal title="Change policy" desc={`${employeesCount(count)}. The new policy applies from next year; Recalculate applies it to this year.`} onClose={onClose} narrow testId="bulk-policy-dialog">
      <div className="tog-form tob-dialog">
        <div className="gs-label">
          <span>Policy</span>
          <Dropdown label="Policy" value={policyId} width="100%" testId="bulk-policy-select" options={policies.map((p) => ({ value: p.id, label: p.isDefault ? `${p.name} (default)` : p.name }))} onChange={setPolicyId} />
        </div>
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={onClose}>
          Back
        </button>
        <button type="button" className="gs-btn primary" disabled={busy || !policyId} onClick={() => onPick(policyId)} data-testid="bulk-policy-go">
          Change policy
        </button>
      </div>
    </Modal>
  );
}
