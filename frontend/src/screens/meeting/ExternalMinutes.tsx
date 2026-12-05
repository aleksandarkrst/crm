import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiCustomerEmailLanguage, ApiExternalMinutes, ApiMeeting, ApiMinutesEmail, MinutesEmailInput } from '../../lib/api';
import { deliveryLine, dmy, pdfFileName } from '../../store/meetingPage';
import { XIcon } from '../../components/ui';
import { type MenuItem, Modal, RowMenu, Segmented } from '../settings/parts';
import { hasEmail } from '../../store/meetings';
import { useStore } from '../../store/store';
import { dateLabel, instantToZoned } from '../../store/time';
import { RichField } from './InternalMinutes';
import { useGlassAsk } from './useGlassAsk';

/** Limits of the external minutes (spec 7.1; the API checks them too). */
const BODY_MAX = 10_000;
const SUBJECT_MAX = 300;
/** Typing is saved after this pause, like the internal minutes. */
const SAVE_DELAY = 700;

type Part = 'subject' | 'body';
interface Draft {
  subject: string;
  body: string;
}

/** "Mon 5 Oct 2026, 10:42" in the workspace zone. */
export const sentLabel = (at: string, tz: string) => {
  const z = instantToZoned(at, tz);
  return `${dateLabel(z.date, { year: true })}, ${z.time}`;
};

/**
 * The external minutes (CD-133): a text for the customer, separate from the internal minutes.
 * The first time someone who may edit it opens it once the meeting is held, it is filled in from a template (the meeting, both sides, the
 * agreements); after that only "Copy from internal minutes" copies anything. The internal minutes'
 * next steps, with owner and due date, are shown under the text and added after it when it is
 * sent, as they are then (CD-374). It saves itself like the internal minutes. Once the meeting is held, the people who
 * may change it send it by email: To lists the customer's people (those with an email), Cc the members
 * added; × takes someone off and "+ Add" puts them on. Preview the exact email, send. Below: who it was last sent to, each recipient's delivery
 * and Retry for the failed ones, and "Changed since last send".
 */
export function ExternalMinutes({ meeting, onSent }: { meeting: ApiMeeting; onSent?: () => void }) {
  const { meetings } = useStore();
  const [stored, setStored] = useState<ApiExternalMinutes | null>(null);
  const [failed, setFailed] = useState(false);
  const actions = useRef(meetings);
  actions.current = meetings;

  // Read when the tab opens, and again when the text (minutesUpdatedAt), a delivery (sendsUpdatedAt) or the
  // status changed: the template is filled in once the meeting is held, for someone who may edit it (CD-211).
  useEffect(() => {
    let alive = true;
    actions.current.loadExternal(meeting.id).then(
      (x) => {
        if (!alive) return;
        setStored(x);
        setFailed(false);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
    // The meeting's time, place and people too: the template follows them (CD-222).
  }, [meeting.id, meeting.status, meeting.minutesUpdatedAt, meeting.sendsUpdatedAt, meeting.startsAt, meeting.endsAt, meeting.location, meeting.participants.length]);

  if (!stored) {
    return (
      <section className="gs-glass cp-card">
        <p className="cp-empty mp-first" data-testid="external-minutes-loading">
          {failed ? "Couldn't load the external minutes. They will load when the connection is back." : 'Loading the external minutes'}
        </p>
      </section>
    );
  }
  return <ExternalEditor key={meeting.id} m={meeting} stored={stored} onStored={setStored} onSent={onSent} />;
}

function ExternalEditor({ m, stored, onStored, onSent }: { m: ApiMeeting; stored: ApiExternalMinutes; onStored: (x: ApiExternalMinutes) => void; onSent?: () => void }) {
  const { s, meetings } = useStore();
  const tz = s.workspace.timezone;
  const allowed = meetings.canEdit(m);
  const editable = allowed && m.status !== 'cancelled';
  const canSend = allowed && m.status === 'held';
  const [draft, setDraft] = useState<Draft>({ subject: stored.subject, body: stored.body });
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const actions = useRef(meetings);
  actions.current = meetings;
  const base = useRef(stored.updatedAt);
  const dirty = useRef(new Set<Part>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef(0);

  // Someone else's change was read: show it, unless this tab has edits not saved yet.
  useEffect(() => {
    if (dirty.current.size || timer.current || inFlight.current) return;
    setDraft({ subject: stored.subject, body: stored.body });
    base.current = stored.updatedAt;
  }, [stored]);

  /** Sends the parts changed since the last save, after the saves before it. */
  const flush = (): Promise<void> => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const parts = [...dirty.current];
    if (!parts.length) return chain.current;
    dirty.current.clear();
    const d = draftRef.current;
    const input: { subject?: string; body?: string } = {};
    if (parts.includes('subject')) input.subject = d.subject;
    if (parts.includes('body')) input.body = d.body;
    inFlight.current++;
    setState('saving');
    chain.current = chain.current.then(async () => {
      const res = await actions.current.saveExternal(m.id, input, base.current);
      inFlight.current--;
      const more = dirty.current.size > 0 || !!timer.current || inFlight.current > 0;
      if (res && 'saved' in res) {
        base.current = res.saved.updatedAt;
        onStored(res.saved);
        if (!more) setState('saved');
      } else if (res && 'conflict' in res) {
        clearTimeout(timer.current);
        timer.current = undefined;
        dirty.current.clear();
        if (res.conflict) {
          setDraft({ subject: res.conflict.subject, body: res.conflict.body });
          base.current = res.conflict.updatedAt;
          onStored(res.conflict);
        }
        setState('idle');
      } else {
        parts.forEach((p) => dirty.current.add(p));
        setState('error');
      }
    });
    return chain.current;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => void flushRef.current(), []);

  const change = (part: Part, value: string) => {
    setDraft((x) => {
      const d = { ...x, [part]: value };
      draftRef.current = d;
      return d;
    });
    dirty.current.add(part);
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), SAVE_DELAY);
  };

  const [copying, setCopying] = useState(false);
  const [ask, asking] = useGlassAsk();
  const [updating, setUpdating] = useState(false);
  /** "Update from meeting": after the edits waiting to be saved, so they are part of the text it updates. */
  const updateFromMeeting = async () => {
    setUpdating(true);
    await flush();
    const res = await actions.current.updateFromMeeting(m.id);
    setUpdating(false);
    if (!res) return;
    setDraft({ subject: res.subject, body: res.body });
    base.current = res.updatedAt;
    onStored(res);
  };

  const copy = async () => {
    setCopying(true);
    const text = await actions.current.copyInternal(m.id);
    setCopying(false);
    if (text === null) return;
    if (draftRef.current.body.trim() && !(await ask({ title: 'Replace the text for the client?', text: 'The internal minutes take its place. What is there now is lost.', confirmLabel: 'Replace', testId: 'external-replace-confirm' }))) return;
    change('body', text.slice(0, BODY_MAX));
  };

  // Recipient lists, like an email's address fields (Aleksandar, 5 Dec): only the people listed get the email.
  // To starts with the client's people who have an email; Cc starts empty. × takes someone off, "+ Add" puts them on.
  const external = m.participants.filter((p) => p.kind === 'external');
  const reachable = external.filter((p) => p.contactId && !p.deleted && hasEmail(p.email));
  const [to, setTo] = useState<Set<string>>(() => new Set(reachable.map((p) => p.contactId!)));
  const [cc, setCc] = useState<string[]>([]);
  const members = useMemo(() => s.team.filter((t) => t.status === 'Active'), [s.team]);
  const team = m.participants.flatMap((p) => (p.kind === 'internal' && p.userId && !p.deleted ? [members.find((x) => x.id === p.userId)].filter((x): x is (typeof members)[number] => !!x) : []));
  const toList = reachable.filter((p) => to.has(p.contactId!));
  const ccList = team.filter((x) => cc.includes(x.id));
  const setOnTo = (contactId: string, on: boolean) =>
    setTo((x) => {
      const next = new Set(x);
      if (on) next.add(contactId);
      else next.delete(contactId);
      return next;
    });
  // "+ Add" in To: the client's people not listed; those without an email or deleted say why and can't be picked.
  const toChoices: MenuItem[] = external
    .filter((p) => !toList.includes(p))
    .map((p) => {
      const ok = reachable.includes(p);
      return { label: ok ? p.name : `${p.name}${p.deleted ? ', deleted' : ', no email'}`, hint: ok ? p.email! : undefined, disabled: !ok, testId: 'external-to-option', onClick: () => setOnTo(p.contactId!, true) };
    });
  // "+ Add" in Cc: the team on the meeting not listed yet.
  const ccChoices: MenuItem[] = team.filter((x) => !cc.includes(x.id)).map((x) => ({ label: x.name, hint: x.email, testId: 'external-cc-option', onClick: () => setCc((c) => [...c, x.id]) }));
  const request = (): MinutesEmailInput => ({ subject: draftRef.current.subject, body: draftRef.current.body, toContactIds: toList.map((p) => p.contactId!), ccUserIds: ccList.map((x) => x.id) });

  // English or Srpski (CD-541): the email's fixed text and the PDF. A text nobody changed since the
  // template follows the language; the edits waiting to be saved go first.
  const [switching, setSwitching] = useState(false);
  const setLanguage = async (language: ApiCustomerEmailLanguage) => {
    if (language === stored.language) return;
    setSwitching(true);
    await flush();
    const res = await actions.current.saveExternal(m.id, { language }, base.current);
    setSwitching(false);
    if (res && 'saved' in res) {
      setDraft({ subject: res.saved.subject, body: res.saved.body });
      base.current = res.saved.updatedAt;
      onStored(res.saved);
    }
  };

  const [preview, setPreview] = useState<{ email: ApiMinutesEmail; input: MinutesEmailInput } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [sendError, setSendError] = useState('');
  const openPreview = async () => {
    setSendError('');
    setPreviewing(true);
    await flush();
    const input = request();
    try {
      setPreview({ email: await actions.current.previewMinutes(m.id, input), input });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : String(err));
    }
    setPreviewing(false);
  };
  const reload = () => void actions.current.loadExternal(m.id).then(onStored, () => undefined);
  // A send that failed for someone says so, with Retry for the failed ones (review on #267).
  const [retrying, setRetrying] = useState(false);
  const retry = async (sendId: string) => {
    setRetrying(true);
    await actions.current.retrySend(m.id, sendId);
    setRetrying(false);
    reload();
  };
  // The PDF of the saved text (CD-378): the edits waiting to be saved go first.
  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      await flush();
      // Edits that couldn't be saved ("Not saved" says so): a PDF of the older text would mislead.
      if (!dirty.current.size) await actions.current.downloadPdf(m.id);
    } catch {
      // The save itself threw: same as above, the status shows it.
    } finally {
      setPdfBusy(false);
    }
  };

  const last = stored.lastSend;
  const lastLine = last ? deliveryLine(last, sentLabel(last.createdAt, tz)) : null;
  // The server compares the saved text with the last send, next steps included (CD-374); an edit not saved yet counts as a change.
  const changed = !!last && (draft.subject === stored.subject && draft.body === stored.body ? stored.changedSinceLastSend : true);
  const stateText = state === 'saving' ? 'Saving' : state === 'saved' ? 'Saved' : state === 'error' ? 'Not saved' : '';
  const sendBlocked = !canSend ? (allowed ? 'Mark the meeting as held to send the minutes.' : null) : !toList.length ? 'Add at least one person to To.' : !draft.subject.trim() || !draft.body.trim() ? 'Write a subject and the minutes first.' : null;

  if (!m.companyId)
    return (
      <section className="gs-glass cp-card" data-testid="external-minutes">
        <div className="cp-card-head">
          <h2>External minutes</h2>
        </div>
        <p className="cp-empty" data-testid="external-internal-meeting">
          An internal meeting has no client to send minutes to.
        </p>
      </section>
    );

  return (
    <section className="gs-glass cp-card mp-external" data-testid="external-minutes" data-meeting={m.id} data-editable={editable ? 'true' : 'false'}>
      <div className="cp-card-head">
        <h2 className="cp-grow">External minutes</h2>
        <span className={'cp-sub mp-state' + (state === 'error' ? ' bad' : '')} data-testid="external-save-state" aria-live="polite">
          {stateText}
        </span>
        <Segmented
          label="Minutes language"
          value={stored.language}
          disabled={!editable || switching}
          testId="external-language"
          options={[
            { value: 'en', label: 'English', testId: 'external-language-en' },
            { value: 'sr', label: 'Srpski', testId: 'external-language-sr' },
          ]}
          onChange={(v) => void setLanguage(v)}
        />
      </div>
      {m.status === 'cancelled' && <p className="cp-empty">This meeting is cancelled, so its minutes are read-only. Restore it to change them.</p>}
      {!allowed && <p className="cp-empty">Only the organizer, the team on the meeting, owners and admins write and send the minutes for the client.</p>}
      {editable && stored.meetingChanged && (
        <p className="cp-empty mp-note" data-testid="external-meeting-changed">
          {stored.meetingChanged === 'time' ? 'The meeting time changed since this text was written.' : 'The meeting changed since this text was written.'}{' '}
          <button type="button" className="cp-link" data-testid="external-update-from-meeting" disabled={updating} onClick={() => void updateFromMeeting()}>
            {updating ? 'Updating' : 'Update from meeting'}
          </button>
        </p>
      )}

      <div className="cp-row" data-testid="external-recipients">
        <span className="cp-label narrow">To</span>
        <span className="mp-chips">
          {external.length === 0 && <span className="cp-sub">Add the client's people to the meeting to send them the minutes.</span>}
          {toList.map((p) => (
            <Recipient key={p.id} name={p.name} email={p.email!} field="To" testId="external-to" onRemove={canSend ? () => setOnTo(p.contactId!, false) : undefined} />
          ))}
          {canSend && <RowMenu label="Add a person to To" items={toChoices} testId="external-to-add" buttonClass="mp-chip mp-add" trigger="+ Add" align="start" />}
        </span>
      </div>
      {canSend && team.length > 0 && (
        <div className="cp-row" data-testid="external-cc-row">
          <span className="cp-label narrow">Cc</span>
          <span className="mp-chips">
            {ccList.map((x) => (
              <Recipient key={x.id} name={x.name} email={x.email} field="Cc" testId="external-cc" onRemove={() => setCc((c) => c.filter((y) => y !== x.id))} />
            ))}
            <RowMenu label="Add a person to Cc" items={ccChoices} testId="external-cc-add" buttonClass="mp-chip mp-add" trigger="+ Add" align="start" />
          </span>
        </div>
      )}
      <div className="cp-row">
        <span className="cp-label narrow">Subject</span>
        <span className="cp-control">
          {editable ? (
            <input className="gs-input s" data-testid="external-subject" aria-label="Subject" value={draft.subject} maxLength={SUBJECT_MAX} onChange={(e) => change('subject', e.target.value)} onBlur={() => void flush()} />
          ) : (
            <span className="cp-text">{draft.subject || <span className="cp-sub">No subject.</span>}</span>
          )}
        </span>
      </div>
      <div className="mp-fields">
        <RichField
          label="Minutes for the client"
          testId="external-body"
          value={draft.body}
          max={BODY_MAX}
          editable={editable}
          placeholder="What you want the client to read"
          onChange={(v) => change('body', v)}
          onBlur={() => void flush()}
          // On the label's line, right by the text it fills (Aleksandar, 5 Dec).
          action={
            editable && (
              <button type="button" className="cl-link mp-copy" data-testid="external-copy-internal" disabled={copying} onClick={() => void copy()}>
                {copying ? 'Copying' : 'Copy from internal minutes'}
              </button>
            )
          }
        />
        <div className="mp-steps-box" data-testid="external-next-steps">
          <b>Next steps</b> <span className="cp-sub">are added when the minutes are sent, from the internal minutes as they are then:</span>
          {stored.nextSteps.length ? (
            <ol data-testid="external-next-steps-view">
              {stored.nextSteps.map((x, i) => (
                <li key={i}>{[x.text, x.owner, x.dueDate ? dmy(x.dueDate) : null].filter(Boolean).join(', ')}</li>
              ))}
            </ol>
          ) : (
            <p className="cp-sub mp-none">None yet.</p>
          )}
        </div>
      </div>
      {lastLine && last && (
        <p className={'cp-empty mp-last-send' + (lastLine.tone === 'failed' ? ' bad' : '')} data-testid="external-last-send" data-status={lastLine.tone}>
          {lastLine.text}
          {lastLine.tone === 'failed' && allowed && (
            <button type="button" className="gs-btn small" data-testid="external-retry" disabled={retrying} onClick={() => void retry(last.id)}>
              {retrying ? 'Retrying' : 'Retry failed'}
            </button>
          )}
          {changed && (
            <span className="gs-badge amber" data-testid="external-changed">
              Changed since last send
            </span>
          )}
        </p>
      )}
      <div className="cp-row mp-send-row">
        <span className="cp-sub cp-grow" data-testid="external-pdf-name">
          A PDF in the agreed format is attached to the email: {pdfFileName(m.title, m.startsAt, tz)}
        </span>
        <button type="button" className="gs-btn small" data-testid="external-pdf" disabled={pdfBusy} title="The PDF the email attaches, from the saved text and the next steps as they are now" onClick={() => void downloadPdf()}>
          {pdfBusy ? 'Preparing' : 'Download PDF'}
        </button>
        {allowed && m.status !== 'cancelled' && (
          <button type="button" className="gs-btn small primary" data-testid="external-send" disabled={!!sendBlocked || previewing} title={sendBlocked ?? 'See the email, then send it'} onClick={() => void openPreview()}>
            {previewing ? 'Preparing' : 'Send minutes'}
          </button>
        )}
      </div>
      {allowed && m.status !== 'cancelled' && sendBlocked && (
        <p className="cp-empty mp-blocked" data-testid="external-send-hint">
          {sendBlocked}
        </p>
      )}
      {sendError && (
        <p className="gs-error mp-form-error" role="alert">
          {sendError}
        </p>
      )}

      {asking}
      {preview && (
        <PreviewDialog
          m={m}
          email={preview.email}
          input={preview.input}
          onClose={() => setPreview(null)}
          onSent={() => {
            setPreview(null);
            reload();
            onSent?.();
          }}
        />
      )}
    </section>
  );
}

/** Someone who gets the email, in To or Cc: their name, and an × that takes them off while the minutes can be sent. */
function Recipient({ name, email, field, testId, onRemove }: { name: string; email: string; field: 'To' | 'Cc'; testId: string; onRemove?: () => void }) {
  return (
    <span className={'mp-chip mp-rcpt' + (onRemove ? '' : ' fixed')} title={`${name} <${email}>`} data-testid={testId}>
      <span className="mp-rcpt-name">{name}</span>
      {onRemove && (
        <button type="button" aria-label={`Remove ${name} from ${field}`} data-testid={`${testId}-remove`} onClick={onRemove}>
          <XIcon size={12} />
        </button>
      )}
    </span>
  );
}

/** The exact email before it goes (glass, CD-541): from, reply-to, to, cc, subject and the email itself. Send sends it. */
function PreviewDialog({ m, email, input, onClose, onSent }: { m: ApiMeeting; email: ApiMinutesEmail; input: MinutesEmailInput; onClose: () => void; onSent: () => void }) {
  const { meetings } = useStore();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const people = (list: { name: string; email: string }[]) => list.map((p) => `${p.name} <${p.email}>`).join(', ');
  return (
    <Modal title="Send the minutes?" desc={`${m.title}. This is exactly what the client gets, with the PDF.`} onClose={busy ? () => undefined : onClose} wide testId="send-preview">
      <dl className="mp-preview-head" data-testid="preview-head">
        <dt>From</dt>
        <dd data-testid="preview-from">{email.from}</dd>
        <dt>Reply to</dt>
        <dd data-testid="preview-reply-to">{email.replyTo}</dd>
        <dt>To</dt>
        <dd data-testid="preview-to">{people(email.to)}</dd>
        {email.cc.length > 0 && (
          <>
            <dt>Cc</dt>
            <dd data-testid="preview-cc">{people(email.cc)}</dd>
          </>
        )}
        <dt>Subject</dt>
        <dd data-testid="preview-subject">{email.subject}</dd>
      </dl>
      {/* The email's own HTML, in a sandbox without scripts. */}
      <iframe className="mp-preview-body" title="Email preview" sandbox="" srcDoc={email.html} data-testid="preview-body" />
      {failure && (
        <p className="gs-error" role="alert">
          Not sent: {failure}
        </p>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={onClose}>
          Back to editing
        </button>
        <button
          type="button"
          className="gs-btn primary"
          data-testid="preview-send"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await meetings.sendMinutes(m.id, input);
              onSent();
            } catch (err) {
              setFailure(err instanceof Error ? err.message : String(err));
              setBusy(false);
            }
          }}
        >
          {busy ? 'Sending' : 'Send minutes'}
        </button>
      </div>
    </Modal>
  );
}
