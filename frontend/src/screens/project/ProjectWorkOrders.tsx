import { Link } from 'react-router-dom';
import { paths } from '../../lib/paths';
import { durationText, WORK_ORDER_STATUSES, WORK_ORDER_TYPE_LABEL, workOrderId } from '../../lib/workOrdersApi';
import { EMPTY } from '../../store/selectors';
import { useStore } from '../../store/store';
import { scheduledText, useWorkOrders } from '../../store/workOrders';
import { Faces } from './glass';

/**
 * The project's work orders under its Plan (CD-263; the glass card since CD-565, board PR-Plan-Table):
 * ID, Work order (Urgent in red), Technician, Scheduled, Type and Status, and New work order on the
 * card's right while the project is open (Aleksandar's local check). The status changes on the work
 * order's page or the Work orders board.
 */
export function ProjectWorkOrders({ projectId, canAdd }: { projectId: string; canAdd: boolean }) {
  const { set } = useStore();
  const { data: orders, error } = useWorkOrders({ projectId });
  return (
    <section className="gs-glass cl-card" data-testid="project-work-orders">
      <div className="cp-card-head">
        {/* No count in the title (Aleksandar's local check, round 3). */}
        <h2>Work orders</h2>
        {canAdd && (
          <button type="button" className="gs-btn small" data-testid="project-new-work-order" onClick={() => set({ newWorkOrder: { projectId } })}>
            New work order
          </button>
        )}
      </div>
      {!orders ? (
        <div className="cp-empty">{error ? `Couldn't load work orders: ${error}` : 'Loading work orders'}</div>
      ) : orders.length === 0 ? (
        <div className="cp-empty">No work orders on this project yet.</div>
      ) : (
        <div className="cl-scroll pj-fit">
          <table className="cl-table pj-table pj-wo">
            <thead>
              <tr>
                <th>ID</th>
                <th>Work order</th>
                <th>Technician</th>
                <th>Scheduled</th>
                <th className="pj-c-type">Type</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((w) => {
                const status = WORK_ORDER_STATUSES.find((x) => x.id === w.status)!;
                const when = scheduledText(w);
                return (
                  <tr key={w.id} className="cl-row" data-testid="project-work-order-row" data-work-order={workOrderId(w)}>
                    <td className="pj-muted kl-nw">{workOrderId(w)}</td>
                    <td>
                      <Link to={paths.workOrder(w.id)} className="pj-strong-link">
                        {w.title}
                      </Link>
                      {w.priority === 'urgent' && <span className="pj-urgent">Urgent</span>}
                    </td>
                    <td>
                      <Faces names={w.technicians.map((t) => t.name)} empty="Assign later" />
                    </td>
                    <td className="pj-muted kl-nw">{when ? `${when}, ${durationText(w.durationHours)}` : EMPTY}</td>
                    <td className="pj-muted kl-nw pj-c-type">{WORK_ORDER_TYPE_LABEL[w.type]}</td>
                    <td className="kl-nw">
                      <span className="pj-wo-status">
                        <span className="pj-dot" style={{ background: status.dot }} aria-hidden="true" />
                        {status.label}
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
