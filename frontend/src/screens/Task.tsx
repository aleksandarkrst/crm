import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChangeHistory } from '../components/ChangeHistory';
import { DateRangePicker } from '../components/DateRangePicker';
import { GlassMenu } from '../components/GlassMenu';
import { RecordTabs } from '../components/GlassRecord';
import { Icon } from '../components/icons';
import { Screen } from '../components/Layout';
import { ApiError } from '../lib/api';
import { menuItems } from '../lib/menuGroups';
import { paths } from '../lib/paths';
import { type ApiTask, quarterHourError, TASK_STATUSES, taskId, type TaskPatch, tasksApi } from '../lib/tasksApi';
import { STATUS_TAG_TONE, statusTagText } from '../store/companyPage';
import { projectError, useProject, useProjects, useProjectTypes } from '../store/projects';
import { curOf, EMPTY, initialsOf, todayIso as todayInZone } from '../store/selectors';
import { useStore } from '../store/store';
import { activeAssignees, isLate, useTask } from '../store/tasks';
import { estimateProblem, limitsProblem, roomLeft, type TaskTab, taskTabOf } from '../store/taskPage';
import { useTaskTime } from '../store/timesheet';
import { useTerms } from '../store/terms';
import { NumberField, TextField } from './project/fields';
import { Confirm, Dropdown, Modal, RemoveX } from './settings/parts';
import { assignedMessage, PeoplePicker, useTaskUpdate } from './task/parts';
import { PeopleAndHours } from './task/PeopleAndHours';
import { TaskChecklist, TaskComments, TaskFiles } from './task/TaskNotes';
import { TimeCard } from './timesheet/TimeCard';

// CD-566: task dependencies are hidden until they are built (Aleksandar, 6 Dec). The Dependencies card, the
// Details "Waits for" select and the `siblings` read that fed it are commented out, not deleted; the data
// (`waitsForTaskId`, `dependencies`) and the API stay. They were:
//
//   const { data: siblings } = useTasks({ projectId: task?.projectId }, !!task?.projectId);
//   <Row label="Waits for">
//     <select aria-label="Waits for" data-testid="task-waits-for" value={task.waitsForTaskId ?? ''} disabled={!canEdit}
//       onChange={(e) => void update({ waitsForTaskId: e.target.value || null }, (t) => (t.waitsFor ? `${taskId(t)} waits for ${taskId(t.waitsFor)}` : `${taskId(t)} waits for nothing`))}>
//       <option value="">—</option>{…the project's other tasks, "T-n · name"…}
//     </select>
//   </Row>
//   <Dependencies task={task} />
//
//   /** Design v2 §4: what this task waits for and what waits for it; each row opens that task. */
//   function Dependencies({ task }: { task: ApiTask }) {
//     const deps = task.dependencies ?? { waitsFor: null, blocks: [] };
//     // a card "Dependencies": "Waits for" (deps.waitsFor, or "Nothing. This task can start any time.")
//     // and "Blocks" (deps.blocks, or "No tasks wait for this one."); each row (`dep-row`: status dot,
//     // T-n, name, due label or status) opens that task.
//   }

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'people', label: 'People and hours' },
  { key: 'time', label: 'Time' },
  { key: 'files', label: 'Files' },
  { key: 'comments', label: 'Comments' },
  { key: 'activity', label: 'Activity' },
] as const;

/**
 * A task's page (CD-283; the glass page since CD-566, boards T-Task, T-People, T-Time, T-Files,
 * T-Comments, T-Activity, T-AddPeople, T-Move, T-Delete), laid out as the Project page:
 * - "Tasks / [Project] / T-6", the name (inline), the project, the status and due tags; Mark done or
 *   Reopen and ⋯ (Move to another project, Delete task: the lead, owners and admins);
 * - the status card: To do / In progress / On hold / Done (On hold asks why first, then shows the
 *   reason in a red box);
 * - the tabs (kept in `?tab=`): Overview (Description, Checklist), People and hours, Time, Files,
 *   Comments, Activity; on the right Details, Project and Company.
 * Indirect managers see it read-only (`access: 'read'`); the API agrees.
 */
export function Task() {
  const { id = '' } = useParams();
  const { s, session, flash } = useStore();
  const terms = useTerms();
  const navigate = useNavigate();
  const { data: task, error, set } = useTask(id);
  const { data: project } = useProject(task?.projectId);
  const { data: types } = useProjectTypes();
  const { save, setStatus, dialog } = useTaskUpdate(set);
  const time = useTaskTime(id);
  const [params, setParams] = useSearchParams();
  const tab = taskTabOf(params.get('tab'));
  const setTab = (next: TaskTab) => setParams(next === 'overview' ? {} : { tab: next }, { replace: true });
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState<null | 'ask' | { keep: string }>(null);

  if (!task) {
    return (
      <Screen title={terms.Tasks} parent={{ label: terms.Tasks, to: paths.tasks }}>
        <section className="gs-glass cl-card">
          <div className="cl-empty">{error ? `Couldn't load this ${terms.task}: ${error}` : `Loading the ${terms.task}`}</div>
        </section>
      </Screen>
    );
  }

  const canEdit = task.access === 'act';
  const stages = types?.find((t) => t.id === project?.projectTypeId)?.stages ?? [];
  const people = activeAssignees(task);
  const today = todayInZone(s.workspace.timezone);
  const late = isLate(task, today);
  const me = s.team.find((m) => m.id === session.userId)?.employeeId ?? null;
  const update = (patch: TaskPatch, message?: (t: ApiTask) => string) => save(task, patch, message);

  const assign = async (ids: string[], hourLimits?: Record<string, number>) => {
    try {
      const saved = await tasksApi.assign(task.id, ids, hourLimits);
      set(saved);
      const added = saved.assignees.filter((a) => ids.includes(a.employeeId)).map((a) => ({ name: a.name, hasAccount: a.hasAccount, me: a.employeeId === me }));
      flash(assignedMessage(saved, added));
      setAdding(false);
    } catch (err) {
      flash(projectError(err), 7000, true);
    }
  };
  const unassign = async (employeeId: string, name: string) => {
    try {
      const saved = await tasksApi.unassign(task.id, employeeId);
      flash(`${name} is off ${taskId(saved)}`);
      set(saved);
    } catch (err) {
      flash(projectError(err), 7000, true);
    }
  };
  // The API keeps a task with time logged on it (409, time_entries_task_fk): say so, and offer Mark done (CD-493).
  const keep = (message: string) => {
    // Already done: nothing to choose, so just say why.
    if (task.status === 'done') return flash(`${taskId(task)} can't be deleted. ${message}`, 7000);
    setDeleting({ keep: message });
  };
  const askDelete = () => {
    if ((time.data?.loggedMinutes ?? 0) > 0) return keep(`Hours are logged on ${task.name}, so it stays for the timesheets and reports.`);
    setDeleting('ask');
  };
  const remove = async () => {
    setDeleting(null);
    try {
      await tasksApi.remove(task.id);
      flash(`${taskId(task)} deleted`);
      navigate(paths.project(task.projectId));
    } catch (err) {
      // Time logged since the page loaded: the same answer as above, in the API's words.
      if (err instanceof ApiError && err.status === 409) return keep(projectError(err));
      flash(projectError(err), 7000, true);
    }
  };

  const company = s.extraCompanies.find((c) => c.id === task.companyId);
  const companyLine = [company?.industry, company?.city].filter((x) => x && x !== '—').join(', ');
  const at = TASK_STATUSES.findIndex((x) => x.id === task.status);
  return (
    <Screen title={terms.Tasks} parent={{ label: terms.Tasks, to: paths.tasks }}>
      <div className="cp op pj-page" data-testid="task-page">
        <nav aria-label="Breadcrumb" className="cp-crumb">
          {/* "Tasks / T-6": the project is on the Project card (Aleksandar's local check). */}
          <Link to={paths.tasks}>{terms.Tasks}</Link>
          <span aria-hidden="true">/</span>
          <span className="cp-crumb-here">{taskId(task)}</span>
        </nav>

        <header className="cp-head">
          <div className="cp-title">
            <TextField className="pj-title" testId="task-title" label={`${terms.Task} name`} value={task.name} disabled={!canEdit} required maxLength={200} onSave={(name) => update({ name })} />
            {/* No meta line under the name (Aleksandar's local check, round 2): the project is on the Project card,
                the status in the status bar and the due date in Details. */}
          </div>
          <span className="cp-actions op-actions">
            {canEdit &&
              (task.status === 'done' ? (
                <button type="button" className="gs-btn" data-testid="reopen-task" onClick={() => setStatus(task, 'in_progress')}>
                  Reopen
                </button>
              ) : (
                <button type="button" className="gs-btn primary" data-testid="mark-done" onClick={() => setStatus(task, 'done')}>
                  <Icon name="check" size={13} />
                  Mark done
                </button>
              ))}
            {/* ⋯ for the lead, owners and admins (Aleksandar's local check): the CRM's glass dropdown, Move to another
                project, a divider, then Delete task in red. */}
            {task.canManage && (
              <GlassMenu
                label="More actions"
                testId="task-menu"
                menuTestId="task-menu-sheet"
                items={menuItems([
                  [{ label: `Move to another ${terms.project}`, onClick: () => setMoving(true), testId: 'move-task' }],
                  [{ label: `Delete ${terms.task}`, danger: true, onClick: askDelete, testId: 'delete-task' }],
                ])}
              />
            )}
          </span>
        </header>

        <section className="gs-glass cp-card op-stagecard" aria-label="Status">
          <ol className="op-stages" data-testid="task-status-bar" aria-label="Status">
            {TASK_STATUSES.map((st, i) => {
              const current = i === at;
              return (
                <li key={st.id}>
                  <button
                    type="button"
                    className={'op-stg ' + (current ? 'current' : i < at ? 'done' : '')}
                    title={current ? `${st.label} (current status)` : `Move to ${st.label}`}
                    aria-current={current ? 'step' : undefined}
                    disabled={current || !canEdit}
                    onClick={() => setStatus(task, st.id)}
                  >
                    {st.label}
                  </button>
                </li>
              );
            })}
          </ol>
          {task.status === 'on_hold' && (
            <div className="pj-hold" data-testid="hold-box">
              <b>On hold</b>
              <TextField className="gs-input s pj-hold-input" label="Why the work is paused" value={task.onHoldReason ?? ''} disabled={!canEdit} required maxLength={200} onSave={(onHoldReason) => update({ onHoldReason }, (t) => `${taskId(t)} on hold, ${onHoldReason}`)} />
            </div>
          )}
        </section>

        <div className="op-grid pj-grid">
          <section className="op-main" aria-label={terms.Task}>
            <RecordTabs label={terms.Task} tabs={TABS} tab={tab} counts={{}} onTab={setTab} testPrefix="task-tab-" />
            <div role="tabpanel" data-testid="task-panel">
              {tab === 'overview' ? (
                <div className="pj-tab">
                  <section className="gs-glass cp-card" data-testid="task-description-card">
                    <div className="cp-card-head">
                      <h2>Description</h2>
                    </div>
                    <div className="cp-row pj-desc-row">
                      <TextField multiline className="gs-input pj-desc" testId="task-description" label="Description" value={task.description ?? ''} disabled={!canEdit} placeholder="What needs doing, and what done looks like" maxLength={10000} onSave={(v) => update({ description: v || null })} />
                    </div>
                  </section>
                  <TaskChecklist task={task} />
                </div>
              ) : tab === 'people' ? (
                <PeopleAndHours task={task} onChange={set} onUnassign={(eid, name) => void unassign(eid, name)} onAdd={() => setAdding(true)} />
              ) : tab === 'time' ? (
                <div className="pj-tab">
                  <TimeCard glass kind="task" target={{ taskId: task.id }} code={taskId(task)} card={time.data} error={time.error} reload={time.reload} today={today} />
                  <p className="pj-foot">Each entry goes to the timesheet of the person who logs it. Draft and rejected days can be edited; submitted and approved ones are locked.</p>
                </div>
              ) : tab === 'files' ? (
                <TaskFiles task={task} />
              ) : tab === 'comments' ? (
                <TaskComments task={task} />
              ) : (
                <section className="gs-glass cp-card" data-testid="task-activity">
                  {/* Assignee and limit changes don't touch the task's version: they count as a change too. */}
                  <ChangeHistory glass system="System" hideFields={['waitsForTaskId']} entity="task" id={task.id} cur={curOf(s)} rev={`${task.version}:${task.assignees.map((a) => `${a.employeeId}${a.active}${a.hourLimit}`).join()}`} />
                </section>
              )}
            </div>
          </section>
          <aside className="op-side" aria-label={`${terms.Task} details`}>
            <div className="gs-glass cp-card" data-testid="task-details">
              <div className="cp-card-head">
                <h2>Details</h2>
              </div>
              <SideRow label="Status">
                <Dropdown label="Status" value={task.status} width="100%" disabled={!canEdit} testId="task-status-select" options={TASK_STATUSES.map((st) => ({ value: st.id, label: st.label }))} onChange={(v) => setStatus(task, v)} />
              </SideRow>
              <div className="cp-row pj-srow pj-assignees">
                <span className="op-slabel pj-slabel">Assignees</span>
                <span className="pj-chips" data-testid="task-assignees">
                  {people.map((a) => (
                    <span key={a.employeeId} className="pj-chip person-chip" data-employee={a.employeeId}>
                      <span className="gs-face pj-face" aria-hidden="true">
                        {initialsOf(a.name)}
                      </span>
                      {a.name}
                      {a.formerMember && <span className="pj-muted"> (former member)</span>}
                      {canEdit && <RemoveX label={`Take ${a.name} off the ${terms.task}`} onClick={() => void unassign(a.employeeId, a.name)} />}
                    </span>
                  ))}
                  {canEdit && (
                    <button type="button" className="cp-link pj-add-link" data-testid="add-assignee" onClick={() => setAdding(true)}>
                      <Icon name="plus" size={12} />
                      Add
                    </button>
                  )}
                  {!people.length && !canEdit && <span className="pj-muted">Unassigned</span>}
                </span>
              </div>
              <SideRow label="Stage">
                <Dropdown
                  label="Stage"
                  value={task.stageId ?? ''}
                  width="100%"
                  disabled={!canEdit || !stages.length}
                  testId="task-stage"
                  options={[{ value: '', label: 'No stage' }, ...stages.map((st) => ({ value: st.id, label: st.name })), ...(task.stageId && !stages.some((st) => st.id === task.stageId) ? [{ value: task.stageId, label: task.stageName ?? EMPTY }] : [])]}
                  onChange={(v) => void update({ stageId: v || null }, (t) => `${taskId(t)} moved to ${t.stageName ?? 'no stage'}`)}
                />
              </SideRow>
              <SideRow label="Start">
                {canEdit ? (
                  <DateRangePicker glass single label="Start" value={task.startDate ? { from: task.startDate, to: task.startDate } : null} month={(task.startDate ?? today).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => void update({ startDate: r.from })} onClear={() => void update({ startDate: null })} testId="task-start" />
                ) : (
                  <span>{task.startDate ?? EMPTY}</span>
                )}
              </SideRow>
              <SideRow label="Due">
                <span className={'pj-due-field' + (late ? ' late' : '')}>
                  {canEdit ? (
                    <DateRangePicker glass single label="Due" value={task.dueDate ? { from: task.dueDate, to: task.dueDate } : null} month={(task.dueDate ?? today).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => void update({ dueDate: r.from })} onClear={() => void update({ dueDate: null })} testId="task-due" />
                  ) : (
                    <span data-testid="task-due">{task.dueDate ?? EMPTY}</span>
                  )}
                </span>
              </SideRow>
              <SideRow label="Estimate, h">
                <NumberField className="gs-input s" label="Estimate in hours" testId="task-estimate" value={task.estimateHours == null ? null : String(task.estimateHours)} disabled={!canEdit} step={0.25} placeholder="Not set"
                  onSave={async (estimateHours) => {
                    const problem = estimateProblem(estimateHours, task.estimateHours, activeAssignees(task).map((a) => a.hourLimit));
                    if (problem) {
                      flash(problem, 7000, true);
                      return false;
                    }
                    return update({ estimateHours });
                  }}
                />
              </SideRow>
            </div>
            <div className="gs-glass cp-card" data-testid="task-project-card">
              <div className="cp-card-head">
                <h2>{terms.Project}</h2>
                <Link to={paths.project(task.projectId)} className="cp-link" data-testid="task-project-link">
                  Open
                </Link>
              </div>
              <div className="cp-row op-contact">
                {project?.leadName && (
                  <span className="gs-face pj-face" aria-hidden="true">
                    {initialsOf(project.leadName)}
                  </span>
                )}
                <span className="cp-contact-text">
                  <b>{task.projectName}</b>
                  {project && <span className="cp-sub">{project.leadName ? `${project.stageName} stage, ${project.leadName} leads it` : `${project.stageName} stage`}</span>}
                </span>
              </div>
            </div>
            <div className="gs-glass cp-card" data-testid="task-company-card">
              <div className="cp-card-head">
                <h2>Company</h2>
                <Link to={paths.company(task.companyId)} className="cp-link">
                  Open
                </Link>
              </div>
              <div className="cp-row op-contact">
                <span className="cp-contact-text">
                  <b>{task.companyName}</b>
                  {companyLine && <span className="cp-sub">{companyLine}</span>}
                </span>
                {company && <span className={'gs-badge ' + STATUS_TAG_TONE[company.status ?? 'lead']}>{statusTagText(company.status ?? 'lead', !!company.statusManual)}</span>}
              </div>
            </div>
          </aside>
        </div>
      </div>
      {dialog}
      {adding && <AssignDialog task={task} onClose={() => setAdding(false)} onAssign={assign} />}
      {moving && (
        <MoveDialog
          task={task}
          onClose={() => setMoving(false)}
          onMove={async (projectId) => {
            if (await update({ projectId }, (t) => `${taskId(t)} moved to ${t.projectName}`)) setMoving(false);
          }}
        />
      )}
      {deleting === 'ask' && (
        <Confirm
          title={`Delete ${taskId(task)}?`}
          text={`${task.name}, its checklist, comments, files and history are deleted. The ${terms.project} is kept. Only the ${terms.project} lead, owners and admins can delete ${terms.aTask}.`}
          confirmLabel={`Delete ${terms.task}`}
          onConfirm={() => void remove()}
          onCancel={() => setDeleting(null)}
          testId="glass-confirm"
        />
      )}
      {deleting && typeof deleting === 'object' && (
        <Modal title={`${taskId(task)} can't be deleted`} desc={`${deleting.keep} Marking it done closes it and keeps the hours.`} onClose={() => setDeleting(null)} testId="task-keep">
          <div className="gs-sheet-actions">
            <button type="button" className="gs-btn" onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="gs-btn primary"
              data-testid="task-keep-done"
              onClick={() => {
                setDeleting(null);
                setStatus(task, 'done');
              }}
            >
              Mark done
            </button>
          </div>
        </Modal>
      )}
    </Screen>
  );
}

/** A Details row: the label (120 px, grey) and the field. */
function SideRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="cp-row op-srow pj-srow">
      {/* The label is a text node of its span: the e2e harness finds a field by the span that reads its label. */}
      <span className="op-slabel pj-slabel">{label}</span>
      <span className="op-sval pj-sval">{children}</span>
    </div>
  );
}

/**
 * "Assign people to T-6" (glass since CD-566, board T-AddPeople): the project team first, then others;
 * several at once. The lead, owners and admins give each one an hour limit too (CD-147; empty is no limit).
 */
function AssignDialog({ task, onClose, onAssign }: { task: ApiTask; onClose: () => void; onAssign: (ids: string[], hourLimits?: Record<string, number>) => Promise<void> }) {
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const taken = new Set(activeAssignees(task).map((a) => a.employeeId));
  const picked = new Set(names.keys());
  const errors = Object.fromEntries([...names.keys()].map((id) => [id, limits[id]?.trim() ? quarterHourError(Number(limits[id])) : null]));
  const before = activeAssignees(task).map((a) => a.hourLimit);
  const typed = [...names.keys()].map((id) => (limits[id]?.trim() && !errors[id] ? Number(limits[id]) : null));
  const overEstimate = limitsProblem(task.estimateHours, before, [...before, ...typed]);
  const room = roomLeft(task.estimateHours, [...before, ...typed]);
  const invalid = Object.values(errors).some(Boolean) || !!overEstimate;
  const terms = useTerms();
  return (
    <Modal title={`Assign people to ${taskId(task)}`} desc={`People with an account get an email. Everyone assigned can log time on the ${terms.task}.`} onClose={onClose} wide testId="assign-dialog">
      <PeoplePicker
        projectId={task.projectId}
        taken={taken}
        picked={picked}
        onToggle={(id, name) =>
          setNames((cur) => {
            const next = new Map(cur);
            if (next.has(id)) next.delete(id);
            else next.set(id, name);
            return next;
          })
        }
      />
      {task.canManage && names.size > 0 && (
        <div className="pj-limits" data-testid="assign-limits">
          {[...names].map(([id, name]) => (
            <label key={id} className="gs-label">
              <span>Hour limit for {name}</span>
              <input className="gs-input" type="number" min={0.25} step={0.25} placeholder="No limit" aria-invalid={!!errors[id] || !!(overEstimate && limits[id]?.trim())} value={limits[id] ?? ''} onChange={(e) => setLimits((cur) => ({ ...cur, [id]: e.target.value }))} data-testid="assign-limit" />
              <span className={errors[id] || (overEstimate && limits[id]?.trim()) ? 'gs-error' : 'gs-sub'} data-testid="assign-limit-help">
                {errors[id] ?? (overEstimate && limits[id]?.trim() ? overEstimate : 'Empty means no limit. Use quarter hours, for example 7.5 or 7.25.')}
              </span>
            </label>
          ))}
          {room && !overEstimate && (
            <span className="gs-sub" data-testid="assign-room">
              {room}
            </span>
          )}
        </div>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="gs-btn primary"
          disabled={!picked.size || saving || invalid}
          data-testid="assign-submit"
          onClick={async () => {
            setSaving(true);
            const set = Object.fromEntries([...names.keys()].filter((id) => limits[id]?.trim()).map((id) => [id, Number(limits[id])]));
            await onAssign([...picked], Object.keys(set).length ? set : undefined);
            setSaving(false);
          }}
        >
          {picked.size > 1 ? `Assign ${picked.size} people` : 'Assign'}
        </button>
      </div>
    </Modal>
  );
}

/** "Move T-6" (glass since CD-566, board T-Move): another open project; the task lands at its current stage. */
function MoveDialog({ task, onClose, onMove }: { task: ApiTask; onClose: () => void; onMove: (projectId: string) => Promise<void> }) {
  const { data: projects } = useProjects();
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const options = (projects ?? []).filter((p) => p.status === 'open' && p.id !== task.projectId);
  const terms = useTerms();
  return (
    <Modal title={`Move ${taskId(task)}`} desc={`It goes to the other ${terms.project}'s current stage. Its people, dates and history come along.`} onClose={onClose} testId="move-dialog">
      <div className="gs-label">
        <span>{terms.Project}</span>
        <Dropdown label={terms.Project} value={target} placeholder={`Pick ${terms.aProject}`} width="100%" testId="move-target" options={options.map((p) => ({ value: p.id, label: `${p.name}, ${p.companyName}` }))} onChange={setTarget} />
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="gs-btn primary"
          disabled={!target || saving}
          data-testid="move-submit"
          onClick={async () => {
            setSaving(true);
            await onMove(target);
            setSaving(false);
          }}
        >
          Move {terms.task}
        </button>
      </div>
    </Modal>
  );
}
