import { useRef, useState } from 'react';
import { DateRangePicker } from '../components/DateRangePicker';
import { quarterHourError, taskId, tasksApi } from '../lib/tasksApi';
import { Dropdown, Modal } from '../screens/settings/parts';
import { PeoplePicker } from '../screens/task/parts';
import { projectError, useProjects } from '../store/projects';
import { todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { datesProblem } from '../store/taskBoard';
import { useTerms } from '../store/terms';

const req = (
  <span className="gs-req" aria-hidden="true">
    *
  </span>
);

/**
 * New task (CD-283; the glass sheet since CD-567, board T-New). Opened with `s.newTask`: from a
 * project's Plan tab the project is fixed; from the Tasks page, "+" or Ctrl/⌘K the person picks one of
 * the open projects ("[project], [company]"). Start, Due (dd.mm.yyyy; the due date can't be before the
 * start) and the estimate in one row; the people: the project team first, then others, the signed-in
 * person ticked to start with (Aleksandar, 6 Dec). The task goes into the project's plan at its
 * current stage; the dialog closes and the person stays where they were.
 */
export function NewTaskDialog() {
  const { s, set, session, flash } = useStore();
  const terms = useTerms();
  const seed = s.newTask ?? {};
  const { data: projects, error } = useProjects();
  const [projectId, setProjectId] = useState(seed.projectId ?? '');
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [estimate, setEstimate] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const close = () => set({ newTask: null });
  // The signed-in person: ticked once, when they are among the people who can take tasks.
  const me = s.team.find((m) => m.id === session.userId)?.employeeId ?? null;
  const [youListed, setYouListed] = useState(false);
  const ticked = useRef(false);
  const onLoaded = (ids: Set<string>) => {
    const listed = !!me && ids.has(me);
    setYouListed(listed);
    if (listed && !ticked.current) {
      ticked.current = true;
      setPicked((cur) => new Set([...cur, me!]));
    }
  };

  const open = (projects ?? []).filter((p) => p.status === 'open');
  const fixed = seed.projectId ? projects?.find((p) => p.id === seed.projectId) : undefined;
  const estimateError = estimate.trim() ? quarterHourError(Number(estimate)) : null;
  const blocked = !projectId ? `Pick the ${terms.project} the ${terms.task} belongs to.` : !name.trim() ? `Give the ${terms.task} a name.` : (estimateError ?? datesProblem(startDate, dueDate));
  const month = todayIso(s.workspace.timezone).slice(0, 7);

  const create = async () => {
    if (blocked || saving) return;
    setSaving(true);
    try {
      const task = await tasksApi.create({
        projectId,
        name: name.trim(),
        startDate: startDate || null,
        dueDate: dueDate || null,
        estimateHours: estimate.trim() ? Number(estimate) : null,
        assigneeIds: [...picked],
      });
      flash(`${taskId(task)} ${task.name} added to ${task.projectName}`);
      close();
    } catch (err) {
      flash(projectError(err), 7000, true);
      setSaving(false);
    }
  };

  return (
    <Modal title={`New ${terms.task}`} desc={`Office work on ${terms.aProject}: quotes, calls, admin, follow-ups. It goes into the ${terms.project} plan at its current stage.`} onClose={close} wide testId="new-task-dialog">
      <label className="gs-label">
        <span>
          {terms.Task}
          {req}
        </span>
        <input className="gs-input" autoFocus data-testid="task-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="e.g. Survey report and unit sizing" />
      </label>
      <div className="gs-label">
        <span>
          {terms.Project}
          {req}
        </span>
        {seed.projectId ? (
          <input className="gs-input" value={fixed ? `${fixed.name}, ${fixed.companyName}` : ''} disabled aria-label={terms.Project} data-testid="task-project-fixed" />
        ) : (
          <Dropdown
            label={terms.Project}
            value={projectId}
            width="100%"
            testId="task-project"
            placeholder={error ? `Couldn't load ${terms.projects}: ${error}` : `Pick ${terms.aProject}`}
            options={open.map((p) => ({ value: p.id, label: `${p.name}, ${p.companyName}` }))}
            onChange={(id) => {
              setProjectId(id);
              // Another project: the others' ticks go; the signed-in person's tick stays as they left it.
              setPicked((cur) => new Set([...cur].filter((x) => x === me)));
            }}
          />
        )}
      </div>
      <div className="np-row three">
        <div className="gs-label">
          <span>Start</span>
          <DateRangePicker glass single label="Start" value={startDate ? { from: startDate, to: startDate } : null} month={(startDate || month).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setStartDate(r.from)} onClear={() => setStartDate('')} testId="task-start-input" />
        </div>
        <div className="gs-label">
          <span>Due</span>
          <DateRangePicker glass single label="Due" value={dueDate ? { from: dueDate, to: dueDate } : null} month={(dueDate || startDate || month).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setDueDate(r.from)} onClear={() => setDueDate('')} testId="task-due-input" />
        </div>
        <label className="gs-label">
          <span>Estimate, h</span>
          <input className="gs-input" type="number" min={0.25} step={0.25} data-testid="task-estimate-input" aria-invalid={!!estimateError} value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="Optional" />
          {estimateError && <span className="gs-error">{estimateError}</span>}
        </label>
      </div>
      <div className="gs-label">
        <span>Assignees{picked.size ? `, ${picked.size}` : ''}</span>
        {projectId ? (
          <>
            <PeoplePicker
              projectId={projectId}
              taken={new Set()}
              picked={picked}
              you={me}
              onLoaded={onLoaded}
              onToggle={(id) =>
                setPicked((cur) => {
                  const next = new Set(cur);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
            />
            <span className="gs-sub">{youListed ? 'You are ticked by default. People with an account get an email.' : 'People with an account get an email.'}</span>
          </>
        ) : (
          <span className="gs-sub">Pick {terms.aProject} first: its team is listed first.</span>
        )}
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        {/* A disabled button shows no tooltip in every browser: the reason sits on its wrapper. */}
        <span title={blocked ?? undefined}>
          <button type="button" className="gs-btn primary" disabled={!!blocked || saving} data-testid="create-task-submit" onClick={() => void create()}>
            {saving ? 'Adding…' : `Add ${terms.task}`}
          </button>
        </span>
      </div>
    </Modal>
  );
}
