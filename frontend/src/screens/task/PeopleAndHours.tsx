import { useState } from 'react';
import { Icon } from '../../components/icons';
import { type ApiHoursRow, type ApiTask, quarterHourError, taskId, tasksApi } from '../../lib/tasksApi';
import { projectError } from '../../store/projects';
import { EMPTY, initialsOf } from '../../store/selectors';
import { useStore } from '../../store/store';
import { limitsProblem, roomLeft } from '../../store/taskPage';
import { activeAssignees, useTaskHours } from '../../store/tasks';
import { useTerms } from '../../store/terms';
import { RemoveX } from '../settings/parts';

/** The Used bar's colours (spec §8): blue below 80 % (CD-566; grey before), amber from 80 %, red from 100 %. */
const LEVEL_CLASS = { neutral: '', amber: ' amber', red: ' red' } as const;
const h = (n: number | null) => (n == null ? EMPTY : `${Number(n.toFixed(2))} h`);

/**
 * People and hours (CD-147, spec §8; the glass tab since CD-566, board T-People): a row per person
 * (removed people who logged hours stay, "Not assigned any more") with their limit, logged, approved,
 * remaining ("2.5 h over" in red) and a Used bar; then the total. The lead, owners and admins edit
 * a limit inline (Enter saves, Escape cancels). Someone who only works on the task sees their own
 * hours and the others' names. "Add people" opens the assign dialog.
 */
export function PeopleAndHours({ task, onChange, onUnassign, onAdd }: { task: ApiTask; onChange: (t: ApiTask) => void; onUnassign: (employeeId: string, name: string) => void; onAdd: () => void }) {
  const { data, reload } = useTaskHours(task.id);
  const terms = useTerms();
  const canEdit = task.access === 'act';
  const head = (
    <div className="cp-card-head">
      <h2>People and hours</h2>
      {canEdit && (
        <button type="button" className="gs-btn small" data-testid="people-add" onClick={onAdd}>
          <Icon name="plus" size={13} />
          Add people
        </button>
      )}
    </div>
  );
  if (!data)
    return (
      <section className="gs-glass cp-card" data-testid="people-hours">
        {head}
        <div className="cp-empty">Loading</div>
      </section>
    );
  if (!data.rows.length)
    return (
      <section className="gs-glass cp-card" data-testid="people-hours">
        {head}
        <div className="cp-empty">No one is on this {terms.task} yet. Add people to give them hours on it.</div>
      </section>
    );
  const { total } = data;
  return (
    <div className="pj-tab">
      <section className="gs-glass cl-card" data-testid="people-hours">
        {head}
        <div className="cl-scroll">
          <table className="cl-table pj-table pj-hours">
            <thead>
              <tr>
                <th>Person</th>
                <th>Limit</th>
                <th className="num">Logged</th>
                <th className="num">Approved</th>
                <th className="num">Remaining</th>
                <th>Used</th>
                {canEdit && <th aria-label="Take off" />}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.employeeId} data-testid="hours-row" data-employee={r.employeeId}>
                  <td>
                    <span className="pj-person">
                      <span className="gs-face pj-face" aria-hidden="true">
                        {initialsOf(r.name)}
                      </span>
                      <span className="cp-contact-text">
                        <b className={r.active ? '' : 'pj-muted'}>
                          {r.name}
                          {r.formerMember && <span className="pj-muted"> (former member)</span>}
                        </b>
                        <span className="cp-sub">{r.active ? (r.jobTitle ?? '') : 'Not assigned any more'}</span>
                      </span>
                    </span>
                  </td>
                  <td>
                    <LimitCell
                      task={task}
                      row={r}
                      onSaved={(t) => {
                        onChange(t);
                        void reload();
                      }}
                    />
                  </td>
                  {r.visible ? (
                    <>
                      <td className="num">{h(r.logged)}</td>
                      <td className="num">{h(r.approved)}</td>
                      <td className={'num' + (r.over ? ' pj-red' : '')} data-testid="hours-remaining">
                        {r.remaining == null ? '' : r.remaining < 0 ? `${h(-r.remaining)} over` : h(r.remaining)}
                      </td>
                      <td>{r.level && <UsedBar percent={r.usedPercent ?? 0} level={r.level} />}</td>
                    </>
                  ) : (
                    <td colSpan={4} className="pj-muted hours-hidden" title="Only the lead and their managers see other people's hours">
                      Hours not shown
                    </td>
                  )}
                  {canEdit && <td className="pj-x-cell">{r.active && <RemoveX label={`Take ${r.name} off the ${terms.task}`} onClick={() => onUnassign(r.employeeId, r.name)} />}</td>}
                </tr>
              ))}
              <tr className="pj-total" data-testid="hours-total">
                <td>
                  <b>Total</b>
                </td>
                <td>{total.taskLimit != null ? h(total.taskLimit) : ''}</td>
                <td className="num">{h(total.logged)}</td>
                <td className="num">{h(total.approved)}</td>
                {total.someWithoutLimit ? (
                  <td colSpan={canEdit ? 3 : 2} className="pj-muted">
                    Some people have no limit
                  </td>
                ) : (
                  <>
                    <td className={'num' + (total.remaining != null && total.remaining < 0 ? ' pj-red' : '')}>{total.remaining == null ? '' : total.remaining < 0 ? `${h(-total.remaining)} over` : h(total.remaining)}</td>
                    <td colSpan={canEdit ? 2 : 1} />
                  </>
                )}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <p className="pj-foot">
        Each person logs their own time on {taskId(task)}; one person&apos;s hours never count toward another&apos;s limit. Logged hours come from the timesheets; approved hours are those on approved days.
      </p>
    </div>
  );
}

function UsedBar({ percent, level }: { percent: number; level: keyof typeof LEVEL_CLASS }) {
  return (
    <span className={'pj-meter pj-used' + LEVEL_CLASS[level]} data-testid="used-bar" data-level={level}>
      <span className="pj-bar" aria-hidden="true">
        <span style={{ width: `${Math.min(percent, 100)}%` }} />
      </span>
      <span>{percent}%</span>
    </span>
  );
}

/** The limit: "8 h" / "No limit"; the lead, owners and admins click to edit (Enter saves, Escape cancels). */
function LimitCell({ task, row, onSaved }: { task: ApiTask; row: ApiHoursRow; onSaved: (t: ApiTask) => void }) {
  const { flash } = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const label = row.hourLimit == null ? 'No limit' : h(row.hourLimit);
  if (!task.canManage || !row.active) return <span className={row.hourLimit == null ? 'pj-muted' : ''}>{label}</span>;
  if (draft === null)
    return (
      <button type="button" className="pj-limit" data-testid="limit-edit" onClick={() => setDraft(row.hourLimit == null ? '' : String(row.hourLimit))}>
        {label}
      </button>
    );
  // The limits can't add up to more than the estimate (CD-566).
  const others = activeAssignees(task).filter((a) => a.employeeId !== row.employeeId).map((a) => a.hourLimit);
  const next = draft.trim() && !quarterHourError(Number(draft)) ? Number(draft) : null;
  const error = (draft.trim() ? quarterHourError(Number(draft)) : null) ?? limitsProblem(task.estimateHours, [...others, row.hourLimit], [...others, next]);
  const room = roomLeft(task.estimateHours, [...others, next]);
  const save = async () => {
    if (error) return;
    const next = draft.trim() ? Number(draft) : null;
    if (next === row.hourLimit) return setDraft(null);
    try {
      const saved = await tasksApi.setHourLimit(task.id, row.employeeId, next);
      setDraft(null);
      onSaved(saved);
      flash(next == null ? `${row.name} has no limit on ${taskId(task)}` : `${row.name}'s limit on ${taskId(task)} is ${h(next)}`);
    } catch (err) {
      flash(projectError(err), 7000, true);
    }
  };
  return (
    <span className="pj-limit-edit">
      <input
        className="gs-input s"
        type="number"
        min={0.25}
        step={0.25}
        autoFocus
        aria-label={`Hour limit for ${row.name}`}
        aria-invalid={!!error}
        data-testid="limit-input"
        value={draft}
        placeholder="No limit"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
      {error ? (
        <span className="gs-error" data-testid="limit-error">{error}</span>
      ) : (
        room && <span className="gs-sub">{room}</span>
      )}
    </span>
  );
}
