import { Link, useNavigate } from 'react-router-dom';
import { paths } from '../../lib/paths';
import { type ApiTask, taskId } from '../../lib/tasksApi';
import { comingUp, comingUpSub, countLine, planBands, planHeadline } from '../../store/projectPage';
import type { ApiProjectStage } from '../../lib/projectsApi';
import { useStore } from '../../store/store';
import { EMPTY } from '../../store/selectors';
import { activeAssignees, dueText } from '../../store/tasks';
import { useTerms } from '../../store/terms';
import { DueTag, Faces, TaskTag } from './glass';

/**
 * A project's Plan tab (CD-283; the glass table since CD-565, board PR-Plan-Table): "[N] tasks, [H] h
 * estimated", New work order and New task (the shared dialogs with the project locked), then one
 * table of the tasks grouped in stage bands (the type's order, "No stage" last), by number inside a
 * band. A row opens the Task page. The Plan is a table only (Aleksandar, 6 Dec): no view switch.
 *
 * CD-565: the Kanban (by task status or by project stage, with its "Columns" select) and the Gantt
 * (ProjectGantt.tsx) are commented out, not deleted (Aleksandar, 6 Dec), and so is the Depends on
 * column (task dependencies are hidden, CD-566). They were:
 *
 *   {view === 'gantt' ? (
 *     <ProjectGantt tasks={all} bands={stageColumns.map((c) => ({ ...c, tasks: all.filter((t) => (t.stageId ?? NO_STAGE) === c.id) })).filter((b) => b.tasks.length)} />
 *   ) : view === 'kanban' ? (
 *     by === 'status' ? (
 *       <TaskBoard tasks={all} columns={TASK_STATUSES} columnOf={(t) => t.status} onDrop={(t, status) => setStatus(t, status as TaskStatus)} showProject={false} />
 *     ) : (
 *       <TaskBoard tasks={all} columns={stageColumns} columnOf={(t) => t.stageId ?? NO_STAGE}
 *         onDrop={(t, stageId) => void save(t, { stageId: stageId === NO_STAGE ? null : stageId }, (x) => `${taskId(x)} moved to ${x.stageName ?? 'no stage'}`)} showProject={false} />
 *     )
 *   ) : ( …the table… )}
 *   // the view switch: Table / Kanban / Gantt (`plan-view-*`), and in Kanban the select `plan-columns`
 *   //   ("By task status", "By project stage"); `useTaskUpdate` saved the drops.
 *   // the Depends on cell: <span data-testid="plan-depends">{t.waitsFor ? taskId(t.waitsFor) : '—'}</span>
 */
export function ProjectPlan({ projectId, tasks, stages, today, canAddTasks, canAddOrders }: { projectId: string; tasks: ApiTask[] | null; stages: ApiProjectStage[]; today: string; canAddTasks: boolean; canAddOrders: boolean }) {
  const { set } = useStore();
  const terms = useTerms();
  const navigate = useNavigate();
  const bands = planBands(tasks ?? [], stages);
  return (
    <div className="pj-tab" data-testid="project-plan">
      <div className="pj-toolrow">
        <span className="pj-muted" data-testid="plan-headline">
          {tasks ? planHeadline(tasks, terms) : ''}
        </span>
        <span className="pj-toolrow-actions">
          {canAddOrders && (
            <button type="button" className="gs-btn" data-testid="project-new-work-order" onClick={() => set({ newWorkOrder: { projectId } })}>
              New work order
            </button>
          )}
          {canAddTasks && (
            <button type="button" className="gs-btn primary" data-testid="plan-new-task" onClick={() => set({ newTask: { projectId } })}>
              New {terms.task}
            </button>
          )}
        </span>
      </div>
      <section className="gs-glass cl-card">
        {!tasks ? (
          <div className="cl-empty">Loading {terms.tasks}</div>
        ) : tasks.length === 0 ? (
          <div className="cl-empty" data-testid="plan-empty">
            No {terms.tasks} yet. Add the first one with New {terms.task}.
          </div>
        ) : (
          <div className="cl-scroll">
            <table className="cl-table pj-table pj-plan" data-testid="plan-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>{terms.Task}</th>
                  <th>Assignees</th>
                  <th className="num">Est. h</th>
                  <th>Start</th>
                  <th>Due</th>
                  <th>Status</th>
                </tr>
              </thead>
              {bands.map((b) => (
                <tbody key={b.id} data-testid="plan-band" data-stage={b.label}>
                  <tr className="pj-band">
                    <td colSpan={7}>
                      <b>{b.label}</b> <span className="pj-muted">{countLine(b.tasks.length, b.estimate, terms)}</span>
                    </td>
                  </tr>
                  {b.tasks.map((t) => (
                    <tr key={t.id} className="cl-row" data-testid="plan-row" onClick={() => navigate(paths.task(t.id))}>
                      <td className="pj-muted kl-nw">{taskId(t)}</td>
                      <td>
                        {/* The row opens the task; the link is there for keyboards and a new tab. */}
                        <Link to={paths.task(t.id)} className="pj-strong-link" onClick={(e) => e.stopPropagation()}>
                          {t.name}
                        </Link>
                      </td>
                      <td>
                        <Faces names={activeAssignees(t).map((a) => a.name)} empty="-" />
                      </td>
                      <td className="num">{t.estimateHours ?? EMPTY}</td>
                      <td className="pj-muted kl-nw">{dueText(t.startDate) ?? EMPTY}</td>
                      <td className="kl-nw">{t.dueDate || t.status === 'done' ? <DueTag task={t} today={today} done /> : <span className="pj-muted">{EMPTY}</span>}</td>
                      <td className="kl-nw">
                        <TaskTag status={t.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** The Overview's "Coming up" (CD-565, board PR-Overview): up to five open tasks by due date (undated last), a row opens the Task page. */
export function ComingUp({ tasks, today }: { tasks: ApiTask[] | null; today: string }) {
  const terms = useTerms();
  const navigate = useNavigate();
  const next = comingUp(tasks ?? []);
  return (
    <section className="gs-glass cp-card" data-testid="coming-up">
      <div className="cp-card-head">
        <h2>Coming up</h2>
        <span className="pj-muted">The next open {terms.tasks} by due date</span>
      </div>
      {!tasks ? (
        <div className="cp-empty">Loading {terms.tasks}</div>
      ) : next.length === 0 ? (
        <div className="cp-empty">No open {terms.tasks}. Add them on the Plan tab.</div>
      ) : (
        next.map((t) => (
          <button key={t.id} type="button" className="cp-row pj-coming" data-testid="coming-up-row" onClick={() => navigate(paths.task(t.id))}>
            <span className="cp-contact-text">
              <b>
                {taskId(t)}, {t.name}
              </b>
              <span className="cp-sub">{comingUpSub(t)}</span>
            </span>
            <Faces names={activeAssignees(t).map((a) => a.name)} />
            <span className="pj-coming-due">
              <DueTag task={t} today={today} />
            </span>
          </button>
        ))
      )}
    </section>
  );
}
