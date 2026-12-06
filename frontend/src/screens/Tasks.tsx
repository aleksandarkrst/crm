import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { paths } from '../lib/paths';
import { type ApiTask, TASK_STATUSES, taskId, type TaskStatus } from '../lib/tasksApi';
import { applyFilters } from '../store/filters';
import { todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { assigneePeople, byDueThenNumber, cardDue, countText, estimateOf, STATUS_DOT, TASK_FILTERS, taskFields, taskProjects } from '../store/taskBoard';
import { activeAssignees, hours, useTasks } from '../store/tasks';
import { type Terms, useTerms } from '../store/terms';
import { Faces } from './project/glass';
import { useTaskUpdate } from './task/parts';

/** A column's width and the gap between columns (board G-MyTasks). */
const COL = 280;
const COL_GAP = 12;

/**
 * Tasks (CD-283; the glass Kanban since CD-567, board G-MyTasks): every task the person can see, by
 * status (To do, In progress, On hold, Done), like the Pipeline. One toolbar row (the app's list
 * rule, as on Projects): Project and Assignee ("Me" too) pinned, Due with + Filter, the count, and
 * New task on the right. Dragging a card changes its status (On hold asks why first); a click opens
 * the Task page. Kanban only (Aleksandar, 6 Dec): the Table view went. The filters last until the page
 * is left.
 */
export function Tasks() {
  const { s, set, session } = useStore();
  const terms = useTerms();
  const { data: tasks, error, set: setTasks } = useTasks();
  const replace = (t: ApiTask) => setTasks((tasks ?? []).map((x) => (x.id === t.id ? t : x)));
  const { setStatus, dialog } = useTaskUpdate(replace);
  const today = todayIso(s.workspace.timezone);
  const all = useMemo(() => tasks ?? [], [tasks]);
  const fields = useMemo(() => taskFields(taskProjects(all), today, terms.Project), [all, today, terms.Project]);
  const [filters, setFilters] = useState(TASK_FILTERS);
  // "Me" shows only with an employee record (as before): the Assignee chip's people are employees.
  const meMember = s.team.find((m) => m.id === session.userId);
  const me = meMember?.employeeId ?? undefined;
  const people = useMemo(() => {
    const list = assigneePeople(all);
    return me && !list.some((p) => p.id === me) ? [{ id: me, name: meMember?.name ?? 'Me', sub: '' }, ...list] : list;
  }, [all, me, meMember?.name]);
  const shown = applyFilters(all, fields, filters, { today });
  // New task starts in the filtered project only when the filter picks one ("is"), never the one left out ("is not"; Bugbot on #273).
  const projectFilter = (filters.f.project?.op ?? 'is') === 'is' ? (filters.f.project?.vals ?? []) : [];

  return (
    <Screen title={terms.Tasks}>
      <div className="ov-fbar top cl-bar pl-bar pj-toolbar">
        <div className="pl-filters">
          <FilterRow fields={fields} value={filters} onChange={setFilters} people={people} me={me} />
          {tasks && (
            <span className="pj-count" data-testid="tasks-count">
              {countText(shown, terms)}
            </span>
          )}
        </div>
        <span className="cl-actions">
          <button type="button" className="gs-btn primary cl-new" data-testid="tasks-new" onClick={() => set({ newTask: projectFilter.length === 1 ? { projectId: projectFilter[0] } : {} })}>
            New {terms.task}
          </button>
        </span>
      </div>

      {!tasks ? (
        <section className="gs-glass cl-card">
          <div className="cl-empty">{error ? `Couldn't load ${terms.tasks}: ${error}` : `Loading ${terms.tasks}`}</div>
        </section>
      ) : (
        <>
          <TasksBoard t={terms} tasks={shown} today={today} onDrop={(task, status) => setStatus(task, status)} />
          <p className="pj-foot">
            Drag {terms.aTask} to change its status; On hold asks why. Click {terms.aTask} to open it.
          </p>
        </>
      )}
      {dialog}
    </Screen>
  );
}

/** The Kanban: one glass column per status; drag a card you may change to another column. */
function TasksBoard({ t, tasks, today, onDrop }: { t: Terms; tasks: ApiTask[]; today: string; onDrop: (task: ApiTask, status: TaskStatus) => void }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="pl-board-scroll">
      <div className="pl-board pj-board" data-testid="task-board" style={{ gridTemplateColumns: `repeat(${TASK_STATUSES.length}, ${COL}px)`, minWidth: TASK_STATUSES.length * (COL + COL_GAP) - COL_GAP }}>
        {TASK_STATUSES.map((st) => {
          const cards = tasks.filter((x) => x.status === st.id).sort(byDueThenNumber);
          const est = estimateOf(cards);
          return (
            <section
              key={st.id}
              aria-label={st.label}
              className={'pl-col pj-tcol' + (over === st.id ? ' over' : '')}
              data-testid="task-column"
              data-column={st.label}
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
                const task = tasks.find((x) => x.id === id);
                if (task && task.status !== st.id) onDrop(task, st.id);
              }}
            >
              <div className="pl-colhead">
                <span className={'pl-dot pj-sdot ' + STATUS_DOT[st.id]} aria-hidden="true" />
                <span className="pl-colname">{st.label}</span>
                <span className="pl-count">{cards.length}</span>
              </div>
              <div className="pl-colsub">
                <span className="pl-colline">
                  {cards.length} {cards.length === 1 ? t.task : t.tasks}
                </span>
                {est > 0 && <b>{hours(est)}</b>}
              </div>
              {cards.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  today={today}
                  dragging={dragId === task.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', task.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragId(task.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOver(null);
                  }}
                />
              ))}
              {cards.length === 0 && <div className="pl-empty">No {t.tasks}</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A card: the ID and the due tag, the name, a blue dot with "[project], [company]", the on-hold reason, then the people and the estimate. One link to the Task page. */
function TaskCard({ task, today, dragging, onDragStart, onDragEnd }: { task: ApiTask; today: string; dragging: boolean; onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void }) {
  const canMove = task.access === 'act';
  const due = cardDue(task, today);
  return (
    <Link
      to={paths.task(task.id)}
      className={'pl-card pj-card pj-tcard' + (dragging ? ' dragging' : '') + (canMove ? '' : ' closed')}
      data-testid="task-card"
      data-task={taskId(task)}
      draggable={canMove}
      onDragStart={canMove ? onDragStart : (e) => e.preventDefault()}
      onDragEnd={onDragEnd}
      aria-label={`${taskId(task)}, ${task.name}, ${task.projectName}`}
    >
      <span className="pl-card-top">
        <span className="pj-tid">{taskId(task)}</span>
        {due && (
          <span className={'gs-badge' + (due.late ? ' red' : '')} data-testid="card-due">
            {due.text}
          </span>
        )}
      </span>
      <b className="pl-card-name">{task.name}</b>
      <span className="pj-tproject">
        <span className="pj-dot pj-blue" aria-hidden="true" />
        <span>
          {task.projectName}, {task.companyName}
        </span>
      </span>
      {task.status === 'on_hold' && task.onHoldReason && <span className="pj-hold-reason">{task.onHoldReason}</span>}
      <span className="pl-card-foot">
        <Faces names={activeAssignees(task).map((a) => a.name)} empty="Unassigned" />
        <span className="pl-card-close">{hours(task.estimateHours) ?? ''}</span>
      </span>
    </Link>
  );
}
