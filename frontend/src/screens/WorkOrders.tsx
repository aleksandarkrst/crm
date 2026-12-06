import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { paths } from '../lib/paths';
import { type ApiWorkOrder, WORK_ORDER_HOLD_REASONS, WORK_ORDER_STATUSES, WORK_ORDER_TYPE_LABEL, type WorkOrderPatch, workOrderId, workOrdersApi, workOrderStatusLabel, type WorkOrderStatus } from '../lib/workOrdersApi';
import { applyFilters } from '../store/filters';
import { projectError } from '../store/projects';
import { todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { useTerms } from '../store/terms';
import { usePageFilters } from '../store/usePageFilters';
import { countText, technicianPeople, totalDuration, WO_DOT, WORK_ORDER_FILTERS, workOrderCompanies, workOrderFields } from '../store/workOrderBoard';
import { scheduledText, useWorkOrders } from '../store/workOrders';
import { Faces } from './project/glass';
import { Modal } from './settings/parts';

/** A column's width (the Tasks page's) and the gap between columns. */
const COL = 280;
const COL_GAP = 12;

/**
 * Work orders (CD-265; the glass Kanban since CD-568, board W-Kanban): every work order by status
 * (Unscheduled, Scheduled, In progress, On hold, Completed). Kanban only (Aleksandar, 6 Dec): the Table
 * and its view switch went. One toolbar row: Technician ("Me") and Type pinned, Priority and Company
 * with + Filter (remembered per person and workspace), the count, and New work order. Dragging a card
 * changes its status (On hold asks why; the API's rules stay); a click opens the work order.
 */
export function WorkOrders() {
  const { s, set, session, flash } = useStore();
  const terms = useTerms();
  const { data: orders, error, set: setOrders } = useWorkOrders();
  const [holding, setHolding] = useState<ApiWorkOrder | null>(null);
  const all = useMemo(() => orders ?? [], [orders]);
  const fields = useMemo(() => workOrderFields(workOrderCompanies(all)), [all]);
  const [filters, setFilters] = usePageFilters('work-orders', WORK_ORDER_FILTERS);
  // "Me" is the signed-in person's employee record, offered only when they have one (as before).
  const meMember = s.team.find((m) => m.id === session.userId);
  const me = meMember?.employeeId ?? undefined;
  const people = useMemo(() => {
    const list = technicianPeople(all);
    return me && !list.some((p) => p.id === me) ? [{ id: me, name: meMember?.name ?? 'Me', sub: '' }, ...list] : list;
  }, [all, me, meMember?.name]);
  const shown = applyFilters(all, fields, filters, { today: todayIso(s.workspace.timezone) });

  const save = async (order: ApiWorkOrder, patch: WorkOrderPatch, message: (w: ApiWorkOrder) => string): Promise<boolean> => {
    try {
      const saved = await workOrdersApi.update(order.id, patch);
      setOrders((orders ?? []).map((x) => (x.id === saved.id ? saved : x)));
      flash(message(saved));
      return true;
    } catch (err) {
      flash(projectError(err), 7000, true);
      return false;
    }
  };
  const setStatus = (order: ApiWorkOrder, status: WorkOrderStatus) => {
    if (status === order.status) return;
    if (!order.canSetStatus) return flash(`Only the technicians, the ${terms.project} lead, owners and admins change the status`, 7000, true);
    if (status === 'on_hold') return setHolding(order);
    void save(order, { status }, (w) => `${workOrderId(w)} moved to ${workOrderStatusLabel(status)}`);
  };

  return (
    <Screen title="Work orders">
      <div className="ov-fbar top cl-bar pl-bar pj-toolbar">
        <div className="pl-filters">
          <FilterRow fields={fields} value={filters} onChange={setFilters} people={people} me={me} />
          {orders && (
            <span className="pj-count" data-testid="work-orders-count">
              {countText(shown)}
            </span>
          )}
        </div>
        <span className="cl-actions">
          <button type="button" className="gs-btn primary cl-new" data-testid="work-orders-new" onClick={() => set({ newWorkOrder: {} })}>
            New work order
          </button>
        </span>
      </div>
      {!orders ? (
        <section className="gs-glass cl-card">
          <div className="cl-empty">{error ? `Couldn't load work orders: ${error}` : 'Loading work orders'}</div>
        </section>
      ) : (
        <>
          <WorkOrderBoard orders={shown} onDrop={setStatus} />
          <p className="pj-foot">Drag a work order to change its status; On hold asks why. Set technicians and a time on the work order to schedule it.</p>
        </>
      )}
      {holding && (
        <HoldDialog
          order={holding}
          onClose={() => setHolding(null)}
          onHold={async (reason) => {
            if (await save(holding, { status: 'on_hold', holdReason: reason }, (w) => `${workOrderId(w)} on hold, ${reason}`)) setHolding(null);
          }}
        />
      )}
    </Screen>
  );
}

/** The Kanban: one glass column per status; drag a card you may change to another column. */
function WorkOrderBoard({ orders, onDrop }: { orders: ApiWorkOrder[]; onDrop: (w: ApiWorkOrder, status: WorkOrderStatus) => void }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="pl-board-scroll">
      <div className="pl-board pj-board" data-testid="work-order-board" style={{ gridTemplateColumns: `repeat(${WORK_ORDER_STATUSES.length}, ${COL}px)`, minWidth: WORK_ORDER_STATUSES.length * (COL + COL_GAP) - COL_GAP }}>
        {WORK_ORDER_STATUSES.map((col) => {
          // The API's order, as before.
          const cards = orders.filter((w) => w.status === col.id);
          const total = totalDuration(cards);
          return (
            <section
              key={col.id}
              aria-label={col.label}
              className={'pl-col pj-tcol' + (over === col.id ? ' over' : '')}
              data-testid="work-order-column"
              data-column={col.label}
              onDragOver={(e) => {
                e.preventDefault();
                if (over !== col.id) setOver(col.id);
              }}
              onDragLeave={(e) => {
                if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
                if (over === col.id) setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || dragId;
                setDragId(null);
                setOver(null);
                const w = orders.find((x) => x.id === id);
                if (w && w.status !== col.id) onDrop(w, col.id);
              }}
            >
              <div className="pl-colhead">
                <span className={'pl-dot pj-sdot ' + WO_DOT[col.id]} aria-hidden="true" />
                <span className="pl-colname">{col.label}</span>
                <span className="pl-count">{cards.length}</span>
              </div>
              <div className="pl-colsub">
                <span className="pl-colline">{cards.length === 1 ? '1 work order' : `${cards.length} work orders`}</span>
                {total && <b>{total}</b>}
              </div>
              {cards.map((w) => (
                <WorkOrderCard
                  key={w.id}
                  order={w}
                  dragging={dragId === w.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', w.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragId(w.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOver(null);
                  }}
                />
              ))}
              {cards.length === 0 && <div className="pl-empty">No work orders</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A card: the company and Urgent, "WO-n, title", the site, the type and project tags, the hold reason, then the technicians and the scheduled time. */
function WorkOrderCard({ order: w, dragging, onDragStart, onDragEnd }: { order: ApiWorkOrder; dragging: boolean; onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void }) {
  const when = scheduledText(w);
  return (
    <Link
      to={paths.workOrder(w.id)}
      className={'pl-card pj-card pj-tcard' + (dragging ? ' dragging' : '') + (w.canSetStatus ? '' : ' closed')}
      data-testid="work-order-card"
      data-work-order={workOrderId(w)}
      draggable={w.canSetStatus}
      onDragStart={w.canSetStatus ? onDragStart : (e) => e.preventDefault()}
      onDragEnd={onDragEnd}
      aria-label={`${workOrderId(w)}, ${w.title}, ${w.companyName}`}
    >
      <span className="pl-card-top">
        <span className="pl-card-co pj-card-co">{w.companyName}</span>
        {w.priority === 'urgent' && (
          <span className="gs-badge red" data-testid="urgent-badge">
            Urgent
          </span>
        )}
      </span>
      <b className="pl-card-name">
        <span className="pj-code">{workOrderId(w)}, </span>
        {w.title}
      </b>
      {w.location && (
        <span className="pj-tproject">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
          </svg>
          <span>{w.location}</span>
        </span>
      )}
      <span className="pl-tags">
        <span className="gs-badge">{WORK_ORDER_TYPE_LABEL[w.type]}</span>
        {w.projectName && <span className="gs-badge blue">{w.projectName}</span>}
      </span>
      {w.status === 'on_hold' && w.holdReason && <span className="pj-hold-reason">{w.holdReason}</span>}
      <span className="pl-card-foot">
        <Faces names={w.technicians.map((t) => t.name)} empty="Assign later" />
        {when && <span className="pl-card-close">{when}</span>}
      </span>
    </Link>
  );
}

/** "Put WO-1043 on hold" (glass since CD-568, boards W-Kanban, W-Hold; also on the work order page): the reason presets or the person's own words; the picked one blue (W-Hold, CD-569). */
export function HoldDialog({ order, onClose, onHold }: { order: ApiWorkOrder; onClose: () => void; onHold: (reason: string) => Promise<void> }) {
  const [preset, setPreset] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const [saving, setSaving] = useState(false);
  const reason = preset === 'Other' ? other.trim() : preset;
  return (
    <Modal title={`Put ${workOrderId(order)} on hold`} desc="The work order stays with its technician. Tell the team why the work is paused." onClose={onClose} testId="hold-dialog">
      <span className="pj-pills" data-testid="hold-reasons" role="radiogroup" aria-label="Reason">
        {[...WORK_ORDER_HOLD_REASONS, 'Other'].map((r) => (
          <button key={r} type="button" role="radio" className={'pj-pill' + (preset === r ? ' on' : '')} aria-checked={preset === r} aria-pressed={preset === r} onClick={() => setPreset(r)}>
            {r}
          </button>
        ))}
      </span>
      {preset === 'Other' && <input className="gs-input" autoFocus maxLength={200} placeholder="Why is the work paused?" aria-label="Why is the work paused?" value={other} onChange={(e) => setOther(e.target.value)} data-testid="hold-other" />}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="gs-btn primary"
          disabled={!reason || saving}
          data-testid="confirm-hold"
          onClick={async () => {
            if (!reason) return;
            setSaving(true);
            await onHold(reason);
            setSaving(false);
          }}
        >
          Put on hold
        </button>
      </div>
    </Modal>
  );
}
