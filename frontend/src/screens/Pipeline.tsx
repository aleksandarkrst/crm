import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { DataActions } from '../components/DataActions';
import { FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { PipelineChip } from '../components/PipelineChip';
import { paths } from '../lib/paths';
import { matchesSearch } from '../store/companyList';
import { dealsCsv } from '../store/exportCsv';
import { filterPeople, opportunityFields } from '../store/filterFields';
import { applyFilters, clearAll, type FilterValue } from '../store/filters';
import { conversionMetrics } from '../store/metrics';
import { bandShade } from '../store/overview';
import { compareRows, DEFAULT_SORT, DEFAULT_STATUS, firstDir, lateLabel, nextTodo, ownerLine, type Pill, pillsOf, type Pills, statusOfPills, type TableKey, type TableRow } from '../store/pipeline';
import { APPROVAL_LABELS, type ApprovalStatus, approvalStatusOf, EMPTY, funnelOptions, initialsOf, isoLabel, memberName, movePlanFor, opportunityName, ownerOf, taskOf, todayIso, todoItemsFor, valueNum, valueTotal } from '../store/selectors';
import { useStore } from '../store/store';
import type { Lead, Stage, State } from '../store/types';
import { useBoardView } from '../store/useBoardView';
import { usePageFilters } from '../store/usePageFilters';
import { Modal } from './settings/parts';

/** The column's dot: light green to green 700 over the working stages, lime for Won (Overview's shades). */
const dotOf = (i: number, n: number, won: boolean) => `var(--ov-shade-${bandShade(i, n, won).shade})`;
const APPROVAL_TONE: Record<ApprovalStatus, string> = { not_required: '', not_requested: '', pending: 'amber', approved: 'green' };
const APPROVAL_ORDER: Record<ApprovalStatus, number> = { not_required: 0, not_requested: 1, pending: 2, approved: 3 };
const PILLS: { key: Pill; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'won', label: 'Won' },
  { key: 'lost', label: 'Lost' },
];

/**
 * Pipeline (CD-535, board C-Pipeline): the opportunities of one funnel, as a Kanban by stage or a
 * flat table. One top row (Aleksandar, CD-538): the Pipeline chip (one funnel, required),
 * Salesperson and Closing date pinned, "+ Filter", then the Open, Won and Lost pills (Open and Won
 * on); on the right the Kanban / Table switch, New opportunity and ⋯. No summary line and no
 * cross-funnel hint. The top bar search narrows both views. Filters stay when switching views.
 *
 * A drag moves the opportunity: back always, forward only through the gate of the stage it leaves
 * (store/pipeline.ts, movePlanFor), and Won with no value asks first. "Moved to [stage]." has Undo.
 */
export function Pipeline() {
  const store = useStore();
  const { s, set, session, refreshHistory, canEditWorkspace } = store;
  const navigate = useNavigate();
  // A card on Overview (CD-531) opens the Pipeline with Overview's filters. They are not saved until
  // the person changes one; that change becomes their saved Pipeline filter.
  const linked = (useLocation().state as { filters?: FilterValue } | null)?.filters;
  const [view, setView] = useBoardView('crm.pipelineView');
  const seg = s.segment;
  const stages = useMemo(() => s.funnels[seg]?.stages ?? [], [s.funnels, seg]);
  const me = session.userId;
  // The column headers' average days come from the stage history (CD-61), loaded here as on Overview.
  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);
  // The search belongs to this page: leaving it clears the top bar.
  useEffect(() => () => set({ listSearch: '' }), [set]);

  // Salesperson (me by default, owner's call) and Closing date are pinned; Status is kept with them
  // but shown as the pills, not as a chip.
  const fields = useMemo(() => opportunityFields(s, seg, ['owner', 'close']), [s, seg]);
  const rowFields = useMemo(() => fields.filter((f) => f.id !== 'status'), [fields]);
  const [filters, setFilters] = usePageFilters('pipeline', { order: ['owner', 'close'], f: { owner: { op: 'is', vals: [me] }, close: {}, status: DEFAULT_STATUS } }, linked);
  const pills = pillsOf(filters.f.status);
  const setPills = (next: Pills) => setFilters({ ...filters, f: { ...filters.f, status: statusOfPills(next) } });
  // The row's changes (Clear filters too) keep the pills as they are.
  const setRow = (v: FilterValue) => setFilters({ ...v, f: { ...v.f, status: filters.f.status ?? DEFAULT_STATUS } });
  const pickFunnel = (next: string | null) => {
    if (next && next !== seg && s.funnels[next]) set({ segment: next });
  };

  const inFunnel = useMemo(() => s.leads.filter((l) => l.segment === seg), [s.leads, seg]);
  const shown = applyFilters(inFunnel, rowFields, filters, { today: todayIso(s.workspace.timezone), fiscalMonth: s.workspace.fiscalMonth })
    .filter((l) => pills[l.outcome])
    .filter((l) => matchesSearch(s.listSearch, [opportunityName(l), l.company, l.contact]));
  const avgDays = useMemo(() => {
    if (!s.stageHistory) return new Map<string, number | null>();
    const m = conversionMetrics(stages, inFunnel, s.stageHistory);
    return new Map(m.stages.map((x) => [x.stage.id, x.avgDays]));
  }, [s.stageHistory, stages, inFunnel]);

  // New opportunity starts on the funnel on screen (board C-Pipeline, CD-556).
  const newOpportunity = () => set({ newLeadOpen: true, newLeadType: seg });
  const clear = () => {
    setRow(clearAll(rowFields));
    set({ listSearch: '' });
  };

  /** Won with no value asks first (the board's "Mark … as won?" sheet). */
  const [asking, setAsking] = useState<{ id: string; stageId: string; name: string; text: string } | null>(null);
  /** A card dropped on a column: refused with a toast, asked first (Won with no value), or moved with Undo. */
  const drop = (id: string, stageId: string) => {
    const lead = s.leads.find((l) => l.id === id);
    if (!lead) return;
    const plan = movePlanFor(s, lead, stageId);
    if (plan.kind === 'stay') return;
    if (plan.kind === 'refused') return store.flash(plan.message, 7000, true);
    if (plan.confirm) return setAsking({ id, stageId, name: opportunityName(lead), text: plan.confirm });
    store.moveLead(id, stageId, { undo: true });
  };

  return (
    <Screen title="Pipeline">
      <div className="ov-fbar top cl-bar pl-bar">
        <div className="pl-filters">
          <span className="pl-funnel">
            <PipelineChip value={seg} options={funnelOptions(s).map((o) => ({ id: o.value, name: o.label }))} onPick={pickFunnel} />
            {/* Workspace settings are for owners and admins (CD-523): no pencil for members. */}
            {canEditWorkspace && (
              <button type="button" className="gs-x plain" title="Edit funnel in Workspace settings" aria-label="Edit funnel" data-testid="pipeline-edit-funnel" onClick={() => navigate(paths.settings('funnel'))}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
                </svg>
              </button>
            )}
          </span>
          <FilterRow fields={rowFields} value={filters} onChange={setRow} people={filterPeople(s, me)} me={me} onClearAll={() => set({ listSearch: '' })} />
          <span className="pl-pills" role="group" aria-label="Status">
            {PILLS.map((p) => (
              <button key={p.key} type="button" className={'pl-pill' + (pills[p.key] ? ' on' : '')} data-testid={'pipeline-pill-' + p.key} aria-pressed={pills[p.key]} onClick={() => setPills({ ...pills, [p.key]: !pills[p.key] })}>
                {p.label}
              </button>
            ))}
          </span>
        </div>
        <span className="cl-actions">
          <span className="gs-seg" role="group" aria-label="View" data-testid="pipeline-view">
            <button type="button" className={view === 'board' ? 'on' : ''} data-testid="pipeline-view-board" aria-pressed={view === 'board'} onClick={() => setView('board')}>
              Kanban
            </button>
            <button type="button" className={view === 'table' ? 'on' : ''} data-testid="pipeline-view-table" aria-pressed={view === 'table'} onClick={() => setView('table')}>
              Table
            </button>
          </span>
          <button type="button" className="gs-btn primary cl-new" data-testid="pipeline-new" onClick={newOpportunity}>
            New opportunity
          </button>
          <DataActions type="deals" count={shown.length} exportCsv={() => dealsCsv(s, shown)} />
        </span>
      </div>

      {s.leads.length === 0 ? (
        <section className="gs-glass cl-card">
          <div className="cl-empty" data-testid="pipeline-empty">
            <span>No opportunities yet. Add the first one.</span>
            <button type="button" className="gs-btn primary" onClick={newOpportunity}>
              New opportunity
            </button>
          </div>
        </section>
      ) : view === 'table' ? (
        <PipelineTable s={s} stages={stages} leads={shown} onClear={clear} />
      ) : inFunnel.length > 0 && shown.length === 0 ? (
        // The funnel has opportunities, the filters hide them all: say so, with the way back.
        <section className="gs-glass cl-card">
          <NoMatch onClear={clear} />
        </section>
      ) : (
        <PipelineBoard s={s} stages={stages} leads={shown} avgDays={avgDays} onDrop={drop} />
      )}

      {asking && (
        <Modal title={`Mark ${asking.name} as won?`} desc={asking.text} onClose={() => setAsking(null)} testId="pipeline-won-zero">
          <p className="gs-sub" style={{ margin: 0 }}>
            The company becomes a client and a project is created from this opportunity. You can undo this for a few seconds.
          </p>
          <div className="gs-sheet-actions">
            <button type="button" className="gs-btn" onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="gs-btn primary"
              data-testid="pipeline-won-confirm"
              onClick={() => {
                store.moveLead(asking.id, asking.stageId, { undo: true });
                setAsking(null);
              }}
            >
              Mark as won
            </button>
          </div>
        </Modal>
      )}
    </Screen>
  );
}

/** A Kanban column's narrowest width and the gap between columns (wider since Aleksandar's check, 4 Dec: more of a card fits). */
const COL_MIN = 260;
const COL_GAP = 12;

/** The Kanban: one glass column per stage; drag a card to move the opportunity there. The board scrolls sideways when the columns don't fit. */
function PipelineBoard({ s, stages, leads, avgDays, onDrop }: { s: State; stages: Stage[]; leads: Lead[]; avgDays: Map<string, number | null>; onDrop: (id: string, stageId: string) => void }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const today = todayIso(s.workspace.timezone);
  return (
    <div className="pl-board-scroll">
      <div className="pl-board" data-testid="pipeline-board" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(${COL_MIN}px, 1fr))`, minWidth: stages.length * (COL_MIN + COL_GAP) - COL_GAP }}>
        {stages.map((st, i) => {
          const cards = leads.filter((l) => l.stage === st.id);
          const live = cards.filter((l) => l.outcome !== 'lost');
          const owner = st.ownerId ? memberName(s, st.ownerId) : null;
          const line = ownerLine(owner, st.won ? null : (avgDays.get(st.id) ?? null));
          return (
            <section
              key={st.id}
              aria-label={st.name}
              className={'pl-col' + (over === st.id ? ' over' : '')}
              data-testid="pipeline-column"
              onDragOver={(e) => {
                e.preventDefault();
                if (over !== st.id) setOver(st.id);
              }}
              onDragLeave={(e) => {
                if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
                if (over === st.id) setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || dragId;
                setDragId(null);
                setOver(null);
                if (id) onDrop(id, st.id);
              }}
            >
              <div className="pl-colhead">
                <span className="pl-dot" style={{ background: dotOf(i, stages.length, !!st.won) }} aria-hidden="true" />
                <span className="pl-colname">{st.name}</span>
                <span className="pl-count">{cards.length}</span>
              </div>
              <div className="pl-colsub" data-testid="pipeline-column-owner">
                {owner && (
                  <span className="gs-face soft pl-face-xs" title={'Stage owner: ' + owner} aria-hidden="true">
                    {initialsOf(owner)}
                  </span>
                )}
                <span className="pl-colline">{line || EMPTY}</span>
                {live.length > 0 && <b>{valueTotal(s, live, true)}</b>}
              </div>
              {cards.map((l) => (
                <PipelineCard
                  key={l.id}
                  s={s}
                  lead={l}
                  today={today}
                  dragging={dragId === l.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', l.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragId(l.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOver(null);
                  }}
                />
              ))}
              {cards.length === 0 && <div className="pl-empty">{dragId ? 'Drop here' : 'Nothing in this stage'}</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A card: company (with the red late tag), name, next to-do (two lines), tags, then the owner's face and name, value and closing date. */
function PipelineCard({ s, lead: l, today, dragging, onDragStart, onDragEnd }: { s: State; lead: Lead; today: string; dragging: boolean; onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void }) {
  const open = l.outcome === 'open';
  const lost = l.outcome === 'lost';
  const name = opportunityName(l);
  const approval = approvalStatusOf(s, l);
  const stageTodos = todoItemsFor(s, l, l.stage).filter((_it, idx) => !taskOf(s, l.id, l.stage, idx).done);
  const tasks = s.leadTasks.filter((t) => t.leadId === l.id);
  const openCount = stageTodos.length + tasks.filter((t) => !t.done).length;
  const next = open ? nextTodo(tasks, stageTodos.map((t) => t.label), today) : null;
  const owner = ownerOf(s, l);
  return (
    <Link
      to={paths.lead(l.id)}
      className={'pl-card' + (dragging ? ' dragging' : '') + (lost ? ' lost' : '')}
      data-testid="pipeline-card"
      data-lost={lost || undefined}
      draggable={!lost}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-label={`${name}, ${l.company || EMPTY}, ${l.value || EMPTY}`}
    >
      <span className="pl-card-top">
        <span className="pl-card-co">{l.company || EMPTY}</span>
        {open && l.lateDays > 0 && (
          <span className="gs-badge red" data-testid="card-late">
            {lateLabel(l.lateDays)}
          </span>
        )}
      </span>
      <b className="pl-card-name" data-testid="card-title">
        {name}
      </b>
      {next && (
        <span className={'pl-card-next' + (next.late ? ' late' : '')} data-testid="card-next">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="4" width="16" height="16" rx="4" />
          </svg>
          <span>{[next.text, next.due].filter(Boolean).join(', ')}</span>
        </span>
      )}
      {(lost || (open && (openCount > 0 || !!l.qualifiedAt || approval === 'approved')) || approval === 'pending') && (
        <span className="pl-tags">
          {lost && <span className="gs-badge red">Lost{l.lostReason ? `: ${l.lostReason}` : ''}</span>}
          {open && openCount > 0 && <span className="gs-badge">{openCount === 1 ? '1 to-do' : `${openCount} to-dos`}</span>}
          {open && l.qualifiedAt && <span className="gs-badge green">Qualified</span>}
          {approval === 'pending' && <span className="gs-badge amber">Pending approval</span>}
          {open && approval === 'approved' && <span className="gs-badge green">Approved</span>}
        </span>
      )}
      <span className="pl-card-foot">
        <span className="gs-face pl-face-sm" title={'Opportunity owner: ' + owner} aria-hidden="true">
          {initialsOf(owner)}
        </span>
        {/* The wider card has room for the owner's name (4 Dec). */}
        <span className="pl-card-owner">{owner}</span>
        <b>{l.value || EMPTY}</b>
        <span className="pl-card-close">{l.closeDate ? isoLabel(l.closeDate) : EMPTY}</span>
      </span>
    </Link>
  );
}

/** Nothing passes the filters, pills and search (both views); Clear filters is the way back. */
function NoMatch({ onClear }: { onClear: () => void }) {
  return (
    <div className="cl-empty" data-testid="pipeline-no-match">
      <span>No opportunities match these filters.</span>
      <button type="button" className="cl-link" onClick={onClear}>
        Clear filters
      </button>
    </div>
  );
}

const COLUMNS: { key: TableKey; label: string; className?: string }[] = [
  { key: 'name', label: 'Opportunity' },
  { key: 'stage', label: 'Stage' },
  { key: 'owner', label: 'Owner' },
  { key: 'value', label: 'Value', className: 'num' },
  { key: 'close', label: 'Closing date' },
  { key: 'approval', label: 'Approval' },
  { key: 'qualified', label: 'Qualified', className: 'pl-center' },
];

/** The table (CD-535): flat, value high to low by default, every header sorts; a row opens the opportunity. */
function PipelineTable({ s, stages, leads, onClear }: { s: State; stages: Stage[]; leads: Lead[]; onClear: () => void }) {
  const { openLead } = useStore();
  const [sort, setSort] = useState(DEFAULT_SORT);
  const order = new Map(stages.map((st, i) => [st.id, i]));
  const rows = leads.map((l) => {
    const approval = approvalStatusOf(s, l);
    const row: TableRow = {
      name: opportunityName(l),
      company: l.company,
      stage: l.outcome === 'lost' ? stages.length : (order.get(l.stage) ?? stages.length),
      owner: ownerOf(s, l),
      value: valueNum(l.value),
      close: l.closeDate || '',
      approval: APPROVAL_ORDER[approval],
      qualified: !!l.qualifiedAt,
    };
    return { l, row, approval };
  });
  rows.sort((a, b) => compareRows(a.row, b.row, sort.key, sort.dir) || b.row.value - a.row.value || a.row.name.localeCompare(b.row.name));
  const toggle = (key: TableKey) => setSort((cur) => (cur.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: firstDir(key) }));

  return (
    <section className="gs-glass cl-card">
      {rows.length === 0 ? (
        <NoMatch onClear={onClear} />
      ) : (
        <div className="cl-scroll">
          <table className="cl-table pl-table" data-testid="pipeline-table">
            <thead>
              <tr>
                {COLUMNS.map((col) => {
                  const on = sort.key === col.key;
                  return (
                    <th key={col.key} className={col.className} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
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
              {rows.map(({ l, row, approval }) => {
                const st = stages.find((x) => x.id === l.stage);
                const i = st ? stages.indexOf(st) : 0;
                const lost = l.outcome === 'lost';
                return (
                  <tr key={l.id} className="cl-row" data-testid="pipeline-table-row" data-lost={lost || undefined} onClick={() => openLead(l.id)}>
                    <td>
                      {/* The row opens the opportunity; the link is there for keyboards and a new tab. */}
                      <Link to={paths.lead(l.id)} className="cl-co" onClick={(e) => e.stopPropagation()}>
                        <span className="cl-text">
                          <b>{row.name}</b>
                          {row.name !== l.company && <span className="cl-sub">{l.company}</span>}
                        </span>
                      </Link>
                    </td>
                    <td className="kl-nw">
                      <span className="cl-status">
                        <span className="pl-dot" style={{ background: lost ? 'var(--gs-danger)' : dotOf(i, stages.length, !!st?.won) }} aria-hidden="true" />
                        {lost ? 'Lost' : (st?.name ?? EMPTY)}
                        {l.outcome === 'open' && l.lateDays > 0 && <span className="gs-badge red">{lateLabel(l.lateDays, true)}</span>}
                      </span>
                    </td>
                    <td>
                      <span className="cl-owner">
                        <span className="gs-face soft pl-face-sm" aria-hidden="true">
                          {initialsOf(row.owner)}
                        </span>
                        {row.owner || EMPTY}
                      </span>
                    </td>
                    <td className="num">
                      <b>{l.value || EMPTY}</b>
                    </td>
                    <td className="kl-nw">{l.closeDate ? isoLabel(l.closeDate) : EMPTY}</td>
                    <td>
                      <span className={'gs-badge ' + APPROVAL_TONE[approval]}>{APPROVAL_LABELS[approval]}</span>
                    </td>
                    <td className="pl-center">
                      <span className={'pl-mk' + (row.qualified ? ' on' : '')} role="img" aria-label={row.qualified ? 'Qualified' : 'Not qualified'}>
                        {row.qualified && (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="m5 12.5 4.5 4.5L19 7.5" />
                          </svg>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
