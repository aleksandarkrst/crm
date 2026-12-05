import { useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import { leftOpenMeta, openLine, todoMeta } from '../../store/opportunityPage';
import { RemoveX } from '../settings/parts';
import { CHANNEL_LABELS, SCRIPTS } from '../../store/seed';
import { EMPTY, memberName, momentLabel, script, stageOf, stageOwnerId, stagesFor, taskOf, todayIso, todoItemsFor } from '../../store/selectors';
import { useStore } from '../../store/store';
import { dueTag } from '../../store/today';
import type { Lead, LeadTask, State } from '../../store/types';

const OUTCOMES = ['Sent', 'Replied', 'No answer', 'Rescheduled'];
const TONE = { late: 'red', today: 'green', later: '', done: '' } as const;

/** The deal's to-dos by stage: the playbook's, the off-playbook ones and the tasks from "New task". */
export function todosOf(s: State, lead: Lead) {
  const stages = stagesFor(s, lead.segment);
  const current = stageOf(s, lead);
  const idx = stages.indexOf(current);
  const reached = new Set(stages.slice(0, idx + 1).map((st) => st.id));
  const byStage = stages.slice(0, idx + 1).map((st) => {
    const items = todoItemsFor(s, lead, st.id).map((item, i) => ({ item, i, t: taskOf(s, lead.id, st.id, i) }));
    // A task on a later stage (or one the funnel no longer has) shows under the current stage.
    const tasks = s.leadTasks.filter((t) => t.leadId === lead.id && (t.stageId === st.id || (st.id === current.id && !reached.has(t.stageId))));
    return { st, items, tasks };
  });
  const now = byStage[byStage.length - 1]!;
  const open = now.items.filter((x) => !x.t.done).length + now.tasks.filter((t) => !t.done).length;
  const earlier = byStage.slice(0, -1).flatMap(({ st, items, tasks }) => [
    ...items.filter((x) => !x.t.done).map((x) => ({ kind: 'item' as const, st, ...x })),
    ...tasks.filter((t) => !t.done).map((t) => ({ kind: 'task' as const, st, task: t })),
  ]);
  return { current, now, open, earlier };
}

/**
 * The To-do tab (CD-536, board C-Opportunity): the current stage's card (its playbook, the to-dos with
 * a round tick, the "Documentation complete" gate row, an add row), then what was left open earlier.
 */
export function TodoTab({ lead }: { lead: Lead }) {
  const store = useStore();
  const { s } = store;
  const today = todayIso(s.workspace.timezone);
  const { current, now, open, earlier } = todosOf(s, lead);
  const ownerId = stageOwnerId(s, lead);
  // Nobody: the line leaves the owner out rather than show a dash in it.
  const owner = ownerId ? memberName(s, ownerId) : null;
  const docs = lead.docsComplete[current.id];
  const [expanded, setExpanded] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const type = CHANNEL_LABELS[current.channel] || current.channel;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || adding) return;
    setAdding(true);
    const saved = await store.addTodo(lead.id, current.id, draft);
    setAdding(false);
    // A refused save keeps what was typed (the store says why).
    if (saved) setDraft('');
  };

  return (
    <div className="op-todo" role="tabpanel" data-testid="panel-todo">
      <div className="gs-glass cp-card" data-testid="todo-current">
        <div className="cp-card-head op-todo-head">
          <span className="op-todo-title">
            <h2>
              {current.name} <span className="gs-badge green">Current stage</span>
            </h2>
            {current.activity && <span className="cp-sub">Playbook: {current.activity}</span>}
          </span>
          <span className="cp-sub" data-testid="todo-open">
            {openLine(open)}
          </span>
        </div>

        {now.items.map(({ item, i, t }) => (
          <div key={i}>
            <div className="cp-row cp-task" data-testid="todo-row">
              <Tick done={!!t.done} label={item.label || 'New to-do'} onClick={() => store.completeTask(lead, current.id, i, item.label)} />
              <span className="cp-contact-text">
                {item.offPlaybook ? <ExtraName lead={lead} stageId={current.id} extraIdx={item.extraIdx!} taskIdx={i} label={item.label} done={!!t.done} /> : (
                  <button type="button" className={'cp-task-title' + (t.done ? ' done' : '')} aria-expanded={expanded === i} onClick={() => setExpanded((x) => (x === i ? null : i))}>
                    {item.label}
                  </button>
                )}
                <span className="cp-sub">{t.done && t.by ? todoMeta(type, ['done', t.at, 'by', t.by].filter(Boolean).join(' ')) : todoMeta(type, owner)}</span>
              </span>
              <span className={'gs-badge ' + (t.done ? '' : 'green')}>{t.done ? 'Done' : 'Today'}</span>
              {item.offPlaybook && (
                <RemoveX label={`Remove ${item.label || 'this to-do'}`} onClick={() => store.removeExtra(lead.id, current.id, item.extraIdx!, i)} />
              )}
            </div>
            {expanded === i && !item.offPlaybook && <TodoMore lead={lead} stageId={current.id} idx={i} activity={current.activity} channel={type} />}
          </div>
        ))}

        {now.tasks.map((t) => (
          <TaskRow key={t.id} t={t} today={today} />
        ))}

        {current.gateDocs && (
          // "Documentation complete, ready to send" (CD-363): the stage's gate, amber until it is ticked.
          <div className={'cp-row cp-task op-gate' + (docs ? ' on' : '')} data-testid="docs-complete" data-done={docs ? true : undefined}>
            <Tick done={!!docs} label="Documentation complete" onClick={() => store.setDocsComplete(lead.id, current.id, !docs)} />
            <span className="cp-contact-text">
              <b>Documentation complete, ready to send</b>
              <span className="cp-sub">{docs ? `Ticked${docs.by ? ' by ' + memberName(s, docs.by) : ''}${docs.at ? ' on ' + momentLabel(docs.at, s.workspace.timezone) : ''}` : 'Tick when the proposal and its attachments are final. Needed to advance.'}</span>
            </span>
            <span className="gs-badge amber">Stage gate</span>
          </div>
        )}

        <form className="cp-row op-add" onSubmit={(e) => void add(e)}>
          <span className="op-add-icon" aria-hidden="true">
            <Icon name="plus" size={13} />
          </span>
          <input className="op-add-input" aria-label="Add a to-do for this stage" placeholder="Add a to-do for this stage" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} data-testid="todo-add-input" />
          {draft.trim() && (
            <button type="submit" className="gs-btn small" disabled={adding} data-testid="todo-add">
              Add
            </button>
          )}
        </form>
      </div>

      {earlier.length > 0 && (
        // Dismiss all and Complete all are a follow-up (Aleksandar, 29 Nov): each one is ticked here for now.
        <div className="gs-glass cp-card" data-testid="todo-left-open">
          <div className="cp-card-head">
            <h2>Left open in earlier stages</h2>
          </div>
          {earlier.map((x) =>
            x.kind === 'item' ? (
              <div key={x.st.id + ':' + x.i} className="cp-row cp-task" data-testid="todo-left-row">
                <Tick done={false} label={x.item.label || 'To-do'} onClick={() => store.completeTask(lead, x.st.id, x.i, x.item.label)} />
                <span className="cp-contact-text">
                  <span className="op-todo-text">{x.item.label || EMPTY}</span>
                  <span className="cp-sub">{leftOpenMeta(x.st.name)}</span>
                </span>
              </div>
            ) : (
              <TaskRow key={x.task.id} t={x.task} today={today} meta={leftOpenMeta(x.st.name)} />
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** The round tick of a to-do row. */
function Tick({ done, label, onClick }: { done: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={label} className={'cp-chk' + (done ? ' on' : '')} onClick={onClick}>
      <Icon name="check" size={12} />
    </button>
  );
}

/** A task from "New task": its own owner and due date; it doesn't gate the stage. Edit and remove stay. */
function TaskRow({ t, today, meta }: { t: LeadTask; today: string; meta?: string }) {
  const { s, set, toggleLeadTask, removeLeadTask } = useStore();
  const tag = t.due ? dueTag(t.due, today, t.done) : t.done ? { text: 'Done', tone: 'done' as const } : { text: 'No date', tone: 'later' as const };
  return (
    <div className="cp-row cp-task" data-lead-task={t.id} data-overdue={tag.tone === 'late' || undefined}>
      <Tick done={t.done} label={t.title} onClick={() => toggleLeadTask(t.id)} />
      <span className="cp-contact-text">
        <span className={'op-todo-text' + (t.done ? ' done' : '')}>{t.title}</span>
        <span className="cp-sub">{meta ?? todoMeta(CHANNEL_LABELS[t.channel] || t.channel, t.ownerId ? memberName(s, t.ownerId, t.ownerName) : null)}</span>
      </span>
      <span className={'gs-badge ' + TONE[tag.tone]}>{tag.text}</span>
      <button type="button" className="gs-x plain" aria-label={`Edit ${t.title}`} title="Edit this task" onClick={() => set({ taskOpen: true, taskEditId: t.id })}>
        <Icon name="pencil" size={13} />
      </button>
      <RemoveX label={`Remove ${t.title}`} onClick={() => removeLeadTask(t.id)} />
    </div>
  );
}

/**
 * An off-playbook to-do's name, typed in place (CD-477): a new blank one goes if it is left blank, a
 * named one that was cleared gets its name back (remove is ×).
 */
function ExtraName({ lead, stageId, extraIdx, taskIdx, label, done }: { lead: Lead; stageId: string; extraIdx: number; taskIdx: number; label: string; done: boolean }) {
  const store = useStore();
  const named = useRef('');
  return (
    <input
      className={'op-todo-name' + (done ? ' done' : '')}
      value={label}
      placeholder="Name this to-do"
      aria-label="To-do name"
      onFocus={(e) => {
        named.current = e.currentTarget.value.trim();
      }}
      onBlur={(e) => {
        if (e.currentTarget.value.trim()) return;
        if (!named.current) store.removeExtra(lead.id, stageId, extraIdx, taskIdx);
        else store.renameExtra(lead.id, stageId, extraIdx, named.current);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onChange={(e) => store.renameExtra(lead.id, stageId, extraIdx, e.target.value)}
    />
  );
}

/** A playbook to-do opened: the stage's script, the outcome, what happened, and Skip with reason. */
function TodoMore({ lead, stageId, idx, activity, channel }: { lead: Lead; stageId: string; idx: number; activity: string; channel: string }) {
  const store = useStore();
  const t = taskOf(store.s, lead.id, stageId, idx);
  return (
    <div className="op-todo-more" data-testid="todo-more">
      {!!SCRIPTS[activity] && (
        <div className="op-script">
          <span className="cp-sub">Script, {channel}</span>
          <span>{script(activity, lead)}</span>
        </div>
      )}
      <div className="op-outcomes" role="group" aria-label="Outcome">
        {OUTCOMES.map((o) => (
          <button key={o} type="button" className={'op-pill' + (t.outcome === o ? ' on' : '')} aria-pressed={t.outcome === o} onClick={() => store.patchTask(lead.id, stageId, idx, { outcome: o })}>
            {o}
          </button>
        ))}
      </div>
      <textarea className="gs-input" rows={2} aria-label="What happened" value={t.note || ''} placeholder="One line. This becomes the activity entry." onChange={(e) => store.patchTask(lead.id, stageId, idx, { note: e.target.value })} />
      <span>
        <button
          type="button"
          className="gs-btn small"
          onClick={() => {
            store.patchTask(lead.id, stageId, idx, { done: true, outcome: 'Skipped' });
            store.flash('Skipped. The reason is in the activity.');
          }}
        >
          Skip with reason
        </button>
      </span>
    </div>
  );
}
