import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import { type ApiProjectFile, projectsApi } from '../../lib/projectsApi';
import { type ApiChecklistItem, type ApiTask, type ApiTaskComment, taskId, tasksApi } from '../../lib/tasksApi';
import { projectError, useProject, useProjectFiles } from '../../store/projects';
import { initialsOf } from '../../store/selectors';
import { useStore } from '../../store/store';
import { type AddBox, addQueue, putBack, textsToAdd } from '../../store/checklistAdds';
import { useChecklist, useComments } from '../../store/tasks';
import { useTerms } from '../../store/terms';
import { RemoveX } from '../settings/parts';
import { fileDay, fileExt, fileSize, useFileUpload } from '../project/ProjectDocuments';

/** Runs a change that answers with the whole list; a refusal is a toast. */
function useSave<T>(set: (data: T) => void) {
  const { flash } = useStore();
  return async (change: () => Promise<T>): Promise<boolean> => {
    try {
      set(await change());
      return true;
    } catch (err) {
      flash(projectError(err), 7000, true);
      return false;
    }
  };
}

/** The calls a checklist makes: a task's or a work order's (CD-266), each answering with the whole list. */
export interface ChecklistApi {
  add: (text: string) => Promise<ApiChecklistItem[]>;
  update: (itemId: string, patch: { text?: string; done?: boolean }) => Promise<ApiChecklistItem[]>;
  remove: (itemId: string) => Promise<ApiChecklistItem[]>;
}

/**
 * Checklist (CD-270; shared with work orders, CD-266; the glass card since CD-566, board T-Task):
 * "[done] of [all] done" with a 4 px blue bar; rows with a round check box (green when ticked), the
 * text (struck through when done, renamed inline) and ×; the last row "+ Add an item", where Enter adds.
 */
export function ChecklistCard({ items: data, set, canEdit, api }: { items: ApiChecklistItem[] | null; set: (items: ApiChecklistItem[]) => void; canEdit: boolean; api: ChecklistApi }) {
  const save = useSave<ApiChecklistItem[]>(set);
  // The field and the items not added yet (CD-569). The field clears at once on Enter, so what is typed next is the
  // next item, not more of this one (QA on staging). Adds go one after another; once one is refused, those queued
  // behind it are not sent, and all of them come back: the first in the field, the rest listed under it, and Enter
  // sends them again (the reviewer on #279).
  const [box, setBox] = useState<AddBox>({ draft: '', pending: [] });
  // The queue lives as long as the card; each add is sent with the api of the render it was typed in.
  const [queue] = useState(() => addQueue((lost) => setBox((cur) => putBack(cur, lost))));
  const items = data ?? [];
  const done = items.filter((i) => i.done).length;
  const add = () => {
    const texts = textsToAdd(box);
    if (!texts.length) return;
    setBox({ draft: '', pending: [] });
    void queue.push(texts, (text) => save(() => api.add(text)));
  };
  return (
    <section className="gs-glass cp-card" data-testid="checklist">
      <div className="cp-card-head">
        <h2>Checklist</h2>
        {items.length > 0 && (
          <span className="pj-muted pj-small" data-testid="checklist-count">
            {done} of {items.length} done
          </span>
        )}
      </div>
      {items.length > 0 && (
        <div className="pj-check-bar">
          <span className="pj-bar" aria-hidden="true">
            <span style={{ width: `${(done / items.length) * 100}%` }} />
          </span>
        </div>
      )}
      {items.map((item) => (
        <ChecklistRow key={item.id} item={item} canEdit={canEdit} onToggle={() => void save(() => api.update(item.id, { done: !item.done }))} onRename={(text) => save(() => api.update(item.id, { text }))} onRemove={() => void save(() => api.remove(item.id))} />
      ))}
      {canEdit && (
        <div className="cp-row pj-check-row pj-check-add">
          <span className="pj-add-icon" aria-hidden="true">
            <Icon name="plus" size={13} />
          </span>
          <input
            className="pj-check-text"
            placeholder="Add an item"
            aria-label="Add an item"
            maxLength={300}
            value={box.draft}
            data-testid="checklist-input"
            onChange={(e) => {
              const draft = e.target.value;
              setBox((cur) => ({ ...cur, draft }));
            }}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
        </div>
      )}
      {canEdit && box.pending.length > 0 && (
        <div className="cp-row pj-muted pj-small" data-testid="checklist-pending">
          Not added yet: {box.pending.map((t) => `“${t}”`).join(', ')}. Enter adds {box.pending.length === 1 ? 'it' : 'them'} after the item above.
        </div>
      )}
      {!canEdit && items.length === 0 && <div className="cp-empty">No checklist yet.</div>}
    </section>
  );
}

/** A task's checklist (CD-270). */
export function TaskChecklist({ task }: { task: ApiTask }) {
  const { data, set } = useChecklist(task.id);
  return (
    <ChecklistCard
      items={data}
      set={set}
      canEdit={task.access === 'act'}
      api={{ add: (text) => tasksApi.addItem(task.id, text), update: (itemId, patch) => tasksApi.updateItem(task.id, itemId, patch), remove: (itemId) => tasksApi.removeItem(task.id, itemId) }}
    />
  );
}

function ChecklistRow({ item, canEdit, onToggle, onRename, onRemove }: { item: ApiChecklistItem; canEdit: boolean; onToggle: () => void; onRename: (text: string) => Promise<boolean>; onRemove: () => void }) {
  const [text, setText] = useState(item.text);
  useEffect(() => setText(item.text), [item.text]);
  const commit = async () => {
    const next = text.trim();
    if (!next || next === item.text) return setText(item.text);
    if (!(await onRename(next))) setText(item.text);
  };
  return (
    <div className={'cp-row pj-check-row' + (item.done ? ' done' : '')} data-testid="checklist-item">
      <button type="button" className={'pj-round-check' + (item.done ? ' on' : '')} role="checkbox" aria-checked={item.done} aria-label={item.done ? `Mark "${item.text}" not done` : `Mark "${item.text}" done`} disabled={!canEdit} onClick={onToggle}>
        <Icon name="check" size={11} />
      </button>
      <input
        className="pj-check-text"
        aria-label="Checklist item"
        value={text}
        maxLength={300}
        disabled={!canEdit}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setText(item.text);
          }
        }}
      />
      {canEdit && <RemoveX label={`Remove "${item.text}"`} onClick={onRemove} />}
    </div>
  );
}

/** The extension tile's colours, by kind of file. */
const TILE: { test: RegExp; fg: string }[] = [
  { test: /^PDF$/, fg: '#B42318' },
  { test: /^(DOCX?|ODT|RTF|TXT)$/, fg: '#2F5BB7' },
  { test: /^(XLSX?|CSV|ODS)$/, fg: '#1E7A4C' },
  { test: /^(PNG|JPE?G|GIF|WEBP|SVG|HEIC)$/, fg: '#6B3FB0' },
];
const tileOf = (ext: string) => TILE.find((t) => t.test.test(ext)) ?? { fg: 'var(--gs-text-2)' };

/**
 * Files (CD-270; glass since CD-566, board T-Files): the project files added to this task, in the
 * project's Client material folder. "New file", Upload or a drop adds them; a name downloads one;
 * whoever added it, the project lead, owners and admins delete it. A deleted task's files go with it.
 */
export function TaskFiles({ task }: { task: ApiTask }) {
  const { session, flash } = useStore();
  const terms = useTerms();
  const { data, set } = useProjectFiles(task.projectId);
  const { data: project } = useProject(task.projectId);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const upload = useFileUpload(task.projectId, (f) => set([f, ...(data ?? [])]), task.id);
  const files = (data ?? []).filter((f) => f.taskId === task.id);
  const canAct = task.access === 'act';
  const isAdmin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const canDelete = (f: ApiProjectFile) => isAdmin || f.addedByUserId === session.userId || project?.leadUserId === session.userId;
  const remove = async (f: ApiProjectFile) => {
    try {
      await projectsApi.deleteFile(task.projectId, f.id);
      set((data ?? []).filter((x) => x.id !== f.id));
      flash(`${f.name} deleted`);
    } catch (err) {
      flash(projectError(err), 7000, true);
    }
  };
  return (
    <div className="pj-tab">
      <section className="gs-glass cp-card" data-testid="task-files">
        <div className="cp-card-head">
          <h2>{files.length ? `Files, ${files.length}` : 'Files'}</h2>
          {canAct && (
            <>
              <button type="button" className="gs-btn small" data-testid="task-new-file" disabled={upload.busy} onClick={() => input.current?.click()}>
                <Icon name="plus" size={13} />
                {upload.busy ? 'Adding…' : 'New file'}
              </button>
              <input
                ref={input}
                type="file"
                multiple
                hidden
                data-testid="task-file-input"
                onChange={(e) => {
                  if (e.target.files?.length) void upload.add(e.target.files, 'Client material');
                  e.target.value = '';
                }}
              />
            </>
          )}
        </div>
        {files.length === 0 ? (
          <div className="cp-empty">No files yet. Files you add here also appear in the {terms.project}&apos;s Documents.</div>
        ) : (
          files.map((f) => {
            const ext = fileExt(f.name);
            return (
              <div key={f.id} className="cp-row pj-file" data-testid="task-file">
                <span className="file-tile pj-file-tile" style={{ color: tileOf(ext).fg }}>
                  {ext}
                </span>
                <button type="button" className="pj-file-name" title="Download" onClick={() => void projectsApi.downloadFile(task.projectId, f).catch((err: unknown) => flash(projectError(err), 7000, true))}>
                  <b>{f.name}</b>
                  <span className="cp-sub">{[f.addedByName, fileDay(f.createdAt), fileSize(f.sizeBytes)].filter(Boolean).join(', ')}</span>
                </button>
                {canAct && canDelete(f) && <RemoveX label={`Delete ${f.name}`} onClick={() => void remove(f)} />}
              </div>
            );
          })
        )}
      </section>
      {canAct && (
        <div
          className={'pj-drop' + (over ? ' over' : '')}
          data-testid="task-files-drop"
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (e.dataTransfer.files.length) void upload.add(e.dataTransfer.files, 'Client material');
          }}
        >
          <span>Drop files here to add them to {taskId(task)}, or</span>
          <button type="button" className="gs-btn small" disabled={upload.busy} onClick={() => input.current?.click()}>
            Upload
          </button>
        </div>
      )}
      <p className="pj-foot">Files up to 25 MB. Whoever added a file, the {terms.project} lead, owners and admins can delete it.</p>
    </div>
  );
}

/**
 * Comments (CD-270; glass since CD-566, board T-Comments): the conversation on the task, oldest first,
 * visible to everyone who can see it; the author (or an owner or admin) deletes their comment.
 */
export function TaskComments({ task }: { task: ApiTask }) {
  const { s, session } = useStore();
  const { data, set } = useComments(task.id);
  const save = useSave<ApiTaskComment[]>(set);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const isAdmin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const comments = data ?? [];
  const canAct = task.access === 'act';
  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    if (await save(() => tasksApi.addComment(task.id, body))) setDraft('');
    setSending(false);
  };
  const tz = s.workspace.timezone;
  const when = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz || undefined }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString('en-GB');
    }
  };
  return (
    <section className="gs-glass cp-card" data-testid="task-comments">
      <div className="cp-card-head">
        <h2>{comments.length ? `Comments, ${comments.length}` : 'Comments'}</h2>
      </div>
      {comments.length === 0 ? (
        <div className="cp-empty">{canAct ? 'No comments yet.' : 'No comments yet. Comments are visible to everyone on the project team.'}</div>
      ) : (
        comments.map((c) => (
          <div key={c.id} className="cp-row cp-hist" data-testid="task-comment">
            <span className="gs-face pj-face" aria-hidden="true">
              {initialsOf(c.authorName ?? '?')}
            </span>
            <span className="cp-hist-text">
              <span>
                <b>{c.authorName ?? 'A former member'}</b> <span className="cp-sub">{when(c.createdAt)}</span>
              </span>
              <span className="pj-comment-body">{c.body}</span>
            </span>
            {(c.authorUserId === session.userId || isAdmin) && <RemoveX label="Delete comment" onClick={() => void save(() => tasksApi.removeComment(task.id, c.id))} />}
          </div>
        ))
      )}
      {canAct && (
        <div className="cp-row pj-comment-add">
          <textarea className="gs-input" rows={3} maxLength={5000} placeholder="Write a comment" aria-label="Write a comment" value={draft} data-testid="comment-input" onChange={(e) => setDraft(e.target.value)} />
          <span className="pj-comment-foot">
            <span className="pj-muted">Comments are visible to everyone on the project team.</span>
            <button type="button" className="gs-btn primary" disabled={!draft.trim() || sending} data-testid="comment-send" onClick={() => void send()}>
              {sending ? 'Posting…' : 'Comment'}
            </button>
          </span>
        </div>
      )}
    </section>
  );
}
