import type { TaskStatus } from '../../lib/tasksApi';
import { dueLabel, TASK_TAG } from '../../store/projectPage';
import { initialsOf } from '../../store/selectors';

// The glass parts the Projects pages share (CD-565, used again by the Task, Tasks and Work order pages):
// overlapping faces, the task status tag with its dot, the due label.

/** People as overlapping faces (the name on hover); `empty` when there is no one. */
export function Faces({ names, size = 22, max = 3, empty }: { names: string[]; size?: number; max?: number; empty?: string }) {
  if (!names.length) return empty ? <span className="pj-muted">{empty}</span> : null;
  return (
    <span className="pj-faces" title={names.join(', ')} aria-label={names.join(', ')}>
      {names.slice(0, max).map((n, i) => (
        <span key={n + i} className="gs-face pj-face" style={{ width: size, height: size, fontSize: size < 24 ? 9 : 10 }} aria-hidden="true">
          {initialsOf(n)}
        </span>
      ))}
      {names.length > max && <span className="pj-faces-more">+{names.length - max}</span>}
    </span>
  );
}

/** A task's status: To do (grey), In progress (blue), On hold (red), Done (green), with its dot. */
export function TaskTag({ status }: { status: TaskStatus }) {
  const tag = TASK_TAG[status];
  return (
    <span className={'gs-badge pj-tst ' + tag.tone} data-testid="task-status-tag">
      <span className="pj-tst-dot" aria-hidden="true" />
      {tag.label}
    </span>
  );
}

/** "Due 23 Oct", "Late, 25 Sep" in red, "No due date" in grey; on the Plan a done task reads "Done". */
export function DueTag({ task, today, done }: { task: { dueDate: string | null; status: TaskStatus }; today: string; done?: boolean }) {
  const d = dueLabel(task, today, done);
  return <span className={'pj-due' + (d.tone ? ' ' + d.tone : '')}>{d.text}</span>;
}
