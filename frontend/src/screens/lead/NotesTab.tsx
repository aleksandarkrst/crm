import { useState } from 'react';
import { whenText } from '../../store/companyHistory';
import { isNote } from '../../store/dealHistory';
import { initialsOf, timelineFor } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { Lead, LogEntry } from '../../store/types';
import { Confirm } from '../settings/parts';

/** One note: who and when, Edit and Delete for its writer, owners and admins; Edit turns it into a field. */
function Note({ lead, note }: { lead: Lead; note: LogEntry }) {
  const { s, session, canDelete, editNote, deleteNote } = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Notes read from the API have their id; one just written gets it with the next read.
  const mine = !!note.id && (note.actorId === session.userId || canDelete);
  const save = async () => {
    if (!note.id || !draft?.trim()) return;
    setBusy(true);
    if (await editNote(lead.id, note.id, draft)) setDraft(null);
    setBusy(false);
  };
  return (
    <div className="gs-glass cp-card op-note" data-testid="note">
      <span className="op-note-head">
        <span className="gs-face soft cp-face-sm" aria-hidden="true">
          {note.actor ? initialsOf(note.actor) : 'P'}
        </span>
        <b>{note.actor ?? 'System'}</b>
        <span className="cp-sub">{whenText(note.at ?? '', s.workspace.timezone) || note.date}</span>
        <span className="op-note-gap" />
        {mine && draft === null && (
          <>
            <button type="button" className="cl-link" data-testid="note-edit" onClick={() => setDraft(note.detail)}>
              Edit
            </button>
            <button type="button" className="cl-link danger" data-testid="note-delete" onClick={() => setDeleting(true)}>
              Delete
            </button>
          </>
        )}
      </span>
      {draft === null ? (
        <span className="op-note-text">{note.detail}</span>
      ) : (
        <>
          <textarea className="gs-input op-note-input" aria-label="Note" rows={3} maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
          <span className="op-note-actions">
            <button type="button" className="gs-btn small" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button type="button" className="gs-btn primary small" data-testid="note-save-edit" disabled={busy || !draft.trim()} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </span>
        </>
      )}
      {deleting && (
        <Confirm
          title="Delete this note?"
          text="It is removed from the opportunity for everyone."
          confirmLabel="Delete"
          onConfirm={() => {
            setDeleting(false);
            if (note.id) void deleteNote(lead.id, note.id);
          }}
          onCancel={() => setDeleting(false)}
          testId="glass-confirm"
        />
      )}
    </div>
  );
}

/**
 * The Notes tab (CD-558, board C-Opportunity): write a note for the team (Save note is off while it
 * is empty), then the opportunity's notes, newest first, each with who and when. Who wrote a note,
 * owners and admins change it in place or delete it, after a confirm.
 */
export function NotesTab({ lead }: { lead: Lead }) {
  const { s, addNote } = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  // Notes someone wrote; the system's entries on the note channel are on Activity only.
  const notes = timelineFor(s, lead.id).filter(isNote);
  const save = async () => {
    if (!text.trim()) return;
    setBusy(true);
    // What was typed stays when the save fails.
    if (await addNote(lead.id, text)) setText('');
    setBusy(false);
  };
  return (
    <div className="op-notes" data-testid="notes">
      <div className="gs-glass cp-card op-note-new">
        <textarea className="gs-input op-note-input" aria-label="New note" rows={3} maxLength={5000} placeholder="Write a note for the team" value={text} onChange={(e) => setText(e.target.value)} data-testid="note-input" />
        <span className="op-note-actions">
          <button type="button" className="gs-btn primary small" data-testid="note-save" disabled={busy || !text.trim()} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save note'}
          </button>
        </span>
      </div>
      {notes.map((n, i) => (
        <Note key={n.id ?? 'new-' + i} lead={lead} note={n} />
      ))}
      {notes.length === 0 && <div className="cp-sub op-notes-empty">No notes yet.</div>}
    </div>
  );
}
