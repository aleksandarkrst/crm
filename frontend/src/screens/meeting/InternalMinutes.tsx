import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Popover } from '../../components/Popover';
import { RichText } from '../../components/RichText';
import { DateRangePicker } from '../../components/DateRangePicker';
import { CheckIcon, XIcon } from '../../components/ui';
import { dmy } from '../../store/meetingPage';
import { Dropdown } from '../settings/parts';
import type { ApiInternalMinutes, ApiMeeting, ApiMeetingNextStep, InternalMinutesInput } from '../../lib/api';
import { initialsOf, memberName } from '../../store/selectors';
import { useStore } from '../../store/store';
import { todayIn } from '../../store/time';
import { useGlassAsk } from './useGlassAsk';

/** Limits of the minutes (spec 6.1; the API checks them too). */
const SUMMARY_MAX = 10_000;
const AGREEMENTS_MAX = 5_000;
const STEP_MAX = 500;
const STEPS_MAX = 50;
/** Typing is saved after this pause, like the other fields. */
const SAVE_DELAY = 700;

type Part = 'summary' | 'agreements' | 'nextSteps';
interface Draft {
  summary: string;
  agreements: string;
  nextSteps: ApiMeetingNextStep[];
}
const toDraft = (m: ApiInternalMinutes): Draft => ({ summary: m.summary, agreements: m.agreements, nextSteps: m.nextSteps });

/**
 * The internal minutes of a meeting (CD-132): summary, agreements and next steps, for the team
 * only (never in an email to the customer). Everyone reads them; the organizer, internal
 * participants, admins and owners write them while the meeting is planned or held. Changes save
 * themselves after a pause; a change someone else made to the same part meanwhile is refused with
 * the usual conflict message, and the minutes are read again.
 */
export function InternalMinutes({ meeting }: { meeting: ApiMeeting }) {
  const { s, meetings } = useStore();
  const stored = s.meetingMinutes[meeting.id];
  const [failed, setFailed] = useState(false);
  const actions = useRef(meetings);
  actions.current = meetings;
  const storedVersion = useRef(stored?.updatedAt);
  storedVersion.current = stored?.updatedAt;
  const loaded = !!stored;

  // Read when the tab opens, and again when someone else changed them (the meeting's minutesUpdatedAt moved).
  useEffect(() => {
    if (loaded && storedVersion.current === meeting.minutesUpdatedAt) return;
    let alive = true;
    actions.current.loadMinutes(meeting.id).then(
      () => alive && setFailed(false),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [meeting.id, meeting.minutesUpdatedAt, loaded]);

  if (!stored) {
    return (
      <section className="gs-glass cp-card">
        <p className="cp-empty mp-first" data-testid="internal-minutes-loading">
          {failed ? "Couldn't load the minutes. They will load when the connection is back." : 'Loading the minutes'}
        </p>
      </section>
    );
  }
  return <MinutesEditor key={meeting.id} m={meeting} stored={stored} />;
}

function MinutesEditor({ m, stored }: { m: ApiMeeting; stored: ApiInternalMinutes }) {
  const { s, meetings } = useStore();
  const allowed = meetings.canEdit(m);
  const editable = allowed && m.status !== 'cancelled';
  const [draft, setDraft] = useState<Draft>(() => toDraft(stored));
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [ask, asking] = useGlassAsk();
  const [focusStep, setFocusStep] = useState<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const actions = useRef(meetings);
  actions.current = meetings;
  /** The version the draft is based on (If-Match). */
  const base = useRef(stored.updatedAt);
  /** The server's last version: a step with a task keeps its saved text while its text is blank (CD-479 QA). */
  const server = useRef(stored);
  const dirty = useRef(new Set<Part>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef(0);

  // Someone else's change was read: show it, unless this tab has edits not saved yet.
  useEffect(() => {
    // Our own save (already in the draft) is skipped, so a blank step being typed isn't wiped.
    if (dirty.current.size || timer.current || inFlight.current || stored.updatedAt === base.current) return;
    setDraft(toDraft(stored));
    base.current = stored.updatedAt;
    server.current = stored;
  }, [stored]);

  /** Taking the server's steps' task links into the draft (the browser never sets them). */
  const withTasks = (d: Draft, from: ApiInternalMinutes): Draft => ({
    ...d,
    nextSteps: d.nextSteps.map((st) => ({ ...st, taskId: from.nextSteps.find((x) => x.id === st.id)?.taskId ?? null })),
  });

  /** Sends the parts changed since the last save, after the saves before it. */
  const flush = (): Promise<void> => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const parts = [...dirty.current];
    if (!parts.length) return chain.current;
    dirty.current.clear();
    const d = draftRef.current;
    const input: InternalMinutesInput = {};
    if (parts.includes('summary')) input.summary = d.summary;
    if (parts.includes('agreements')) input.agreements = d.agreements;
    // A blank step stays on screen while it's typed but isn't saved (CD-479). One with a task keeps
    // its link and its saved text: the blank text is refused with a message under the step.
    if (parts.includes('nextSteps'))
      input.nextSteps = d.nextSteps
        .filter((st) => st.text.trim() || st.taskId)
        .map(({ id, text, ownerUserId, ownerContactId, dueDate }) => ({ id, text: text.trim() ? text : (server.current.nextSteps.find((x) => x.id === id)?.text ?? text), ownerUserId, ownerContactId: ownerContactId ?? null, dueDate }));
    inFlight.current++;
    setState('saving');
    chain.current = chain.current.then(async () => {
      const res = await actions.current.saveMinutes(m.id, input, base.current);
      inFlight.current--;
      const more = dirty.current.size > 0 || !!timer.current || inFlight.current > 0;
      if (res && 'saved' in res) {
        base.current = res.saved.updatedAt;
        server.current = res.saved;
        setDraft((x) => withTasks(x, res.saved));
        if (!more) setState('saved');
      } else if (res && 'conflict' in res) {
        // Their version wins: show it (this tab's edits to that part are dropped, as the message says).
        clearTimeout(timer.current);
        timer.current = undefined;
        dirty.current.clear();
        if (res.conflict) {
          setDraft(toDraft(res.conflict));
          base.current = res.conflict.updatedAt;
          server.current = res.conflict;
        }
        setState('idle');
      } else {
        // Shown by the store; the next change tries these parts again.
        parts.forEach((p) => dirty.current.add(p));
        setState('error');
      }
    });
    return chain.current;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  // Leaving the page saves what was typed.
  useEffect(() => () => void flushRef.current(), []);

  const change = (part: Part, next: Partial<Draft>) => {
    setDraft((x) => {
      const d = { ...x, ...next };
      draftRef.current = d;
      return d;
    });
    dirty.current.add(part);
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), SAVE_DELAY);
  };
  const setStep = (id: string, patch: Partial<ApiMeetingNextStep>) => change('nextSteps', { nextSteps: draftRef.current.nextSteps.map((st) => (st.id === id ? { ...st, ...patch } : st)) });
  const addStep = () => {
    const id = crypto.randomUUID();
    change('nextSteps', { nextSteps: [...draftRef.current.nextSteps, { id, text: '', ownerUserId: null, dueDate: null, taskId: null }] });
    setFocusStep(id);
  };
  const createTask = async (stepId: string) => {
    // A due date in the past makes the task overdue at once: ask first (CD-222; the API allows it).
    const due = draftRef.current.nextSteps.find((x) => x.id === stepId)?.dueDate;
    if (due && due < todayIn(s.workspace.timezone) && !(await ask({ title: 'This date is in the past', text: 'The task will be overdue as soon as it is saved.', confirmLabel: 'Save anyway', icon: 'clock', testId: 'step-past-confirm' }))) return;
    setBusyStep(stepId);
    await flush();
    const res = await actions.current.createStepTask(m.id, stepId);
    if (res) {
      base.current = res.minutes.updatedAt;
      setDraft((x) => withTasks(x, res.minutes));
    }
    setBusyStep(null);
  };

  const members = s.team.filter((t) => t.status === 'Active');
  // Owners (CD-541): the team, then the meeting's client participants.
  const clients = m.participants.filter((p) => p.kind === 'external' && p.contactId);
  const face = (name: string) => (
    <span className="gs-face soft cp-face-sm" aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
  const ownerOptions = (st: ApiMeetingNextStep) => {
    const opts = [
      { value: '', label: 'No owner' },
      ...members.map((x) => ({ value: 'u:' + x.id, label: x.name, icon: face(x.name) })),
      ...clients.map((p) => ({ value: 'c:' + p.contactId, label: `${p.name}${m.companyName ? `, ${m.companyName}` : ''}`, icon: face(p.name) })),
    ];
    // An owner who left (or was taken off the meeting) still shows.
    if (st.ownerUserId && !opts.some((o) => o.value === 'u:' + st.ownerUserId)) opts.push({ value: 'u:' + st.ownerUserId, label: memberName(s, st.ownerUserId), icon: face(memberName(s, st.ownerUserId)) });
    if (st.ownerContactId && !opts.some((o) => o.value === 'c:' + st.ownerContactId)) opts.push({ value: 'c:' + st.ownerContactId, label: 'Former participant', icon: face('?') });
    return opts;
  };
  const ownerValue = (st: ApiMeetingNextStep) => (st.ownerUserId ? 'u:' + st.ownerUserId : st.ownerContactId ? 'c:' + st.ownerContactId : '');
  const ownerName = (st: ApiMeetingNextStep) => ownerOptions(st).find((o) => o.value === ownerValue(st))?.label ?? 'No owner';
  const setOwner = (id: string, v: string) => setStep(id, { ownerUserId: v.startsWith('u:') ? v.slice(2) : null, ownerContactId: v.startsWith('c:') ? v.slice(2) : null });
  const stateText = state === 'saving' ? 'Saving' : state === 'saved' ? 'Saved' : state === 'error' ? 'Not saved' : '';
  const month = todayIn(s.workspace.timezone).slice(0, 7);

  return (
    <div className="cp-dcol mp-minutes" data-testid="internal-minutes" data-meeting={m.id} data-editable={editable ? 'true' : 'false'}>
      <section className="gs-glass cp-card">
        <div className="cp-card-head">
          <h2 className="cp-grow">Internal minutes</h2>
          <span className={'cp-sub mp-state' + (state === 'error' ? ' bad' : '')} data-testid="minutes-save-state" aria-live="polite">
            {stateText}
          </span>
          <span className="cp-sub">Only your team sees these</span>
        </div>
        {m.status === 'cancelled' && <p className="cp-empty">This meeting is cancelled, so its minutes are read-only. Restore it to change them.</p>}
        {!allowed && <p className="cp-empty">Only the organizer, the team on the meeting, owners and admins write the minutes.</p>}
        <div className="mp-fields">
          <RichField label="Summary" testId="minutes-summary" value={draft.summary} max={SUMMARY_MAX} editable={editable} placeholder="What was discussed" onChange={(v) => change('summary', { summary: v })} onBlur={() => void flush()} />
          <RichField
            label="Agreements and decisions"
            testId="minutes-agreements"
            value={draft.agreements}
            max={AGREEMENTS_MAX}
            editable={editable}
            placeholder="What was agreed or decided"
            onChange={(v) => change('agreements', { agreements: v })}
            onBlur={() => void flush()}
          />
        </div>
        {stored.updatedByName && stored.updatedAt && <p className="cp-empty mp-last">Last changed by {stored.updatedByName}.</p>}
      </section>

      <section className="gs-glass cp-card" data-testid="minutes-next-steps">
        <div className="cp-card-head">
          <h2 className="cp-grow">Next steps</h2>
          {m.dealId && editable && <span className="cp-sub">The green tick saves a step as a task on the opportunity</span>}
        </div>
        {draft.nextSteps.length === 0 && !editable && <p className="cp-empty">No next steps.</p>}
        {draft.nextSteps.length > 0 && (
          <div className="cl-scroll">
            <table className="cl-table mp-steps" data-testid="minutes-steps">
              <thead>
                <tr>
                  <th>Next step</th>
                  <th>Owner</th>
                  <th>Due date</th>
                  {editable && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {draft.nextSteps.map((st) => {
                  const needsText = editable && !!st.taskId && !st.text.trim();
                  return (
                    <Fragment key={st.id}>
                      <tr className="mp-step" data-testid="minutes-step">
                        {editable ? (
                          <>
                            <td>
                              <input
                                className="gs-input s mp-step-text"
                                data-testid="step-text"
                                value={st.text}
                                maxLength={STEP_MAX}
                                placeholder="What happens next"
                                aria-label="Next step"
                                aria-invalid={needsText || undefined}
                                autoFocus={focusStep === st.id}
                                onChange={(e) => setStep(st.id, { text: e.target.value })}
                                onBlur={() => void flush()}
                              />
                            </td>
                            <td className="mp-owner">
                              <Dropdown label="Owner" value={ownerValue(st)} options={ownerOptions(st)} width="100%" testId="step-owner" onChange={(v) => setOwner(st.id, v)} />
                            </td>
                            <td className="mp-due">
                              {/* One X per row, the step's (Aleksandar, 5 Dec): the date is taken away in its calendar, "No date". */}
                              <DateRangePicker
                                glass
                                single
                                label="Due date"
                                placeholder="No date"
                                testId="step-due"
                                month={st.dueDate?.slice(0, 7) ?? month}
                                value={st.dueDate ? { from: st.dueDate, to: st.dueDate } : null}
                                onChange={(r) => setStep(st.id, { dueDate: r.from })}
                                onClear={() => setStep(st.id, { dueDate: null })}
                                clearLabel="No date"
                              />
                            </td>
                            <td className="mp-step-actions">
                              {m.dealId && <StepTask st={st} busy={busyStep === st.id} onSave={() => void createTask(st.id)} />}
                              <button type="button" className="gs-x" aria-label="Remove the next step" data-testid="step-remove" onClick={() => change('nextSteps', { nextSteps: draftRef.current.nextSteps.filter((x) => x.id !== st.id) })}>
                                <XIcon size={12} />
                              </button>
                            </td>
                          </>
                        ) : (
                          <>
                            <td>{st.text || <span className="cp-sub">(empty)</span>}</td>
                            <td className="cp-nw">{ownerName(st)}</td>
                            <td className="cp-nw">{st.dueDate ? dmy(st.dueDate) : <span className="cp-sub">No date</span>}</td>
                          </>
                        )}
                      </tr>
                      {needsText && (
                        <tr>
                          <td colSpan={4}>
                            <span className="gs-error" role="alert" data-testid="step-error">
                              A next step needs text. Its task keeps the saved text until you type one.
                            </span>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {editable && draft.nextSteps.length < STEPS_MAX && (
          <div className="cp-row mp-add-row">
            <button type="button" className="gs-btn small" data-testid="minutes-add-step" onClick={addStep}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Next step
            </button>
          </div>
        )}
      </section>
      {asking}
    </div>
  );
}

/**
 * Saving a next step as a task (the meeting has an opportunity): the round green tick puts it on
 * the opportunity, and so on Today, without leaving the meeting. Once saved it is a "Task saved" tag.
 */
function StepTask({ st, busy, onSave }: { st: ApiMeetingNextStep; busy: boolean; onSave: () => void }) {
  if (st.taskId)
    return (
      <span className="gs-badge green cp-nw" data-testid="step-task-saved">
        Task saved
      </span>
    );
  const text = !!st.text.trim();
  return (
    <button type="button" className="mp-tick" data-testid="step-create-task" aria-label="Save as a task" title={text ? 'Save as a task on the opportunity and on Today' : 'Write the step first'} disabled={busy || !text} onClick={onSave}>
      <CheckIcon />
    </button>
  );
}

/** Where the selection is, and the text with a change made around it. */
interface Edit {
  text: string;
  start: number;
  end: number;
}

/** How many `*` stand right before `a` (2 or 3: bold; 1 or 3: italic). */
const starsBefore = (v: string, a: number) => {
  let n = 0;
  while (n < a && v[a - 1 - n] === '*') n++;
  return n;
};

/**
 * `marker` around the selection (a placeholder to type over without one), or off again when the
 * selection already has it: `**` bold, `*` italic, `__` underline. Spaces at the selection's ends
 * stay outside, since the formatting needs text right inside its markers.
 */
function wrap(marker: string, placeholder: string) {
  return (v: string, a: number, b: number): Edit => {
    while (a < b && /\s/.test(v[a]!)) a++;
    while (b > a && /\s/.test(v[b - 1]!)) b--;
    const n = marker.length;
    const stars = starsBefore(v, a);
    const has =
      v.slice(a - n, a) === marker &&
      v.slice(b, b + n) === marker &&
      (marker === '**' ? stars === 2 || stars === 3 : marker === '*' ? stars === 1 || stars === 3 : true);
    if (has) return { text: v.slice(0, a - n) + v.slice(a, b) + v.slice(b + n), start: a - n, end: b - n };
    const inner = v.slice(a, b) || placeholder;
    return { text: v.slice(0, a) + marker + inner + marker + v.slice(b), start: a + n, end: a + n + inner.length };
  };
}
const bold = wrap('**', 'bold text');
const italic = wrap('*', 'italic text');
const underline = wrap('__', 'underlined text');

/** "- " in front of each selected line, or off again when they all have it. */
function bullets(v: string, a: number, b: number): Edit {
  const from = v.lastIndexOf('\n', a - 1) + 1;
  const nl = v.indexOf('\n', b);
  const to = nl === -1 ? v.length : nl;
  const lines = v.slice(from, to).split('\n');
  const all = lines.every((l) => /^\s*[-*]\s/.test(l));
  const next = lines.map((l) => (all ? l.replace(/^(\s*)[-*]\s/, '$1') : (l.trim() || lines.length === 1) ? '- ' + l : l)).join('\n');
  return { text: v.slice(0, from) + next + v.slice(to), start: from + (lines.length === 1 ? next.length : 0), end: from + next.length };
}

/** `[label](https://…)` from the selection and an address. */
function link(v: string, a: number, b: number, url: string): Edit {
  const label = v.slice(a, b).trim() || url;
  const md = `[${label}](${url})`;
  return { text: v.slice(0, a) + md + v.slice(b), start: a + md.length, end: a + md.length };
}

/**
 * A text with the minutes' formatting (bold, italic, underline, bullet lists, links; see RichText).
 * For someone who may edit it: the toolbar always, and in the same frame the textarea while it has
 * the focus (Ctrl+B, Ctrl+I and Ctrl+U format the selection), else the formatted text, which a
 * click turns back into the textarea (CD-378). Everyone else sees the formatted text.
 */
export function RichField({
  label,
  testId,
  value,
  max,
  editable,
  placeholder,
  onChange,
  onBlur,
  action,
}: {
  label: string;
  testId: string;
  value: string;
  max: number;
  editable: boolean;
  placeholder: string;
  onChange: (v: string) => void;
  onBlur: () => void;
  /** An action on the label's line, by the field it acts on ("Copy from internal minutes"). */
  action?: ReactNode;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);
  // The frame keeps its height between the text and the formatted view, so nothing jumps.
  const [height, setHeight] = useState<number | undefined>(undefined);
  const caret = useRef<number | null>(null);
  /** The selection a toolbar button or shortcut made, put back once its text has rendered. */
  const selection = useRef<{ start: number; end: number } | null>(null);
  const writing = editable && (focused || !value.trim());

  // The textarea grows with its text, so the page is the only thing that scrolls and the toolbar
  // (sticky under the screen header) stays usable on long minutes (CD-378 QA, round 2). Measuring
  // needs height auto for a moment, which can make the page shorter: the scroll position stays.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!writing || !el) return;
    const y = window.scrollY;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    if (window.scrollY !== y) window.scrollTo(window.scrollX, y);
  }, [value, writing]);

  useEffect(() => {
    const el = ref.current;
    if (!focused || !el || caret.current === null) return;
    el.focus();
    el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [focused]);

  /** From the formatted view to the textarea, the caret at the end. */
  const open = (frame?: HTMLElement) => {
    if (frame) setHeight(frame.offsetHeight);
    caret.current = value.length;
    setFocused(true);
  };
  const apply = (make: (v: string, a: number, b: number) => Edit | null) => {
    const el = ref.current;
    if (!el) return;
    const r = make(el.value, el.selectionStart, el.selectionEnd);
    if (!r || r.text.length > max) return;
    selection.current = { start: r.start, end: r.end };
    onChange(r.text);
    setFocused(true);
  };
  // The new text replaces the textarea's value, which puts the caret at the end; the selection goes
  // back before the browser handles the next key, so Ctrl+B then Ctrl+I format the same text (CD-378 QA).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !selection.current) return;
    el.focus();
    el.setSelectionRange(selection.current.start, selection.current.end);
    selection.current = null;
  }, [value, focused]);
  // The address is asked in a popover by the Link button, not the browser's prompt (CD-490); the selection waits for it.
  const linkBtn = useRef<HTMLButtonElement>(null);
  const [linkAt, setLinkAt] = useState<{ a: number; b: number } | null>(null);
  const askLink = (_v: string, a: number, b: number) => {
    setLinkAt({ a, b });
    return null;
  };
  // Cancelled with Escape (the Popover has put the focus on Link): back to the text with the selection as it was.
  // A click elsewhere leaves the focus where it went.
  const cancelLink = () => {
    const at = linkAt;
    setLinkAt(null);
    if (!at || document.activeElement !== linkBtn.current) return;
    selection.current = { start: at.a, end: at.b };
    setFocused(true);
  };
  const insertLink = (input: string) => {
    const at = linkAt;
    setLinkAt(null);
    const raw = input.trim();
    if (!at || !raw || raw === 'https://') return;
    const r = link(value, at.a, at.b, /^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (r.text.length > max) return;
    selection.current = { start: r.start, end: r.end };
    onChange(r.text);
    setFocused(true);
  };
  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const make = { b: bold, i: italic, u: underline }[e.key.toLowerCase()];
    if (!make) return;
    e.preventDefault();
    apply(make);
  };
  // Toolbar buttons keep the focus in the text (mouse down would move it); on the formatted view
  // they bring the textarea back first, so the format lands at the end of the text.
  const keep = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!writing) open((e.currentTarget as HTMLElement).closest('.mp-field')?.querySelector<HTMLElement>('.mp-view') ?? undefined);
  };
  const tools: [string, React.ReactNode, string, (v: string, a: number, b: number) => Edit | null][] = [
    ['Bold (Ctrl+B)', <b key="b">B</b>, 'bold', bold],
    ['Italic (Ctrl+I)', <i key="i">I</i>, 'italic', italic],
    ['Underline (Ctrl+U)', <u key="u">U</u>, 'underline', underline],
    ['Bullet list', '•', 'bullets', bullets],
    ['Link', 'Link', 'link', askLink],
  ];

  return (
    <div className="mp-field">
      <span className="mp-field-head">
        <span className="mp-field-label">{label}</span>
        {action}
      </span>
      <div className="mp-rich">
        {editable && (
          <span className="mp-toolbar" role="toolbar" aria-label={`Format ${label.toLowerCase()}`}>
            {tools.map(([title, face, id, make]) => (
              <button key={id} ref={id === 'link' ? linkBtn : undefined} type="button" className="mp-tbb" title={title} aria-label={title.replace(/ (.*)$/, '')} data-testid={`${testId}-${id}`} onMouseDown={keep} onClick={() => apply(make)}>
                {face}
              </button>
            ))}
          </span>
        )}
        {linkAt && (
          <Popover anchor={linkBtn} onClose={cancelLink} className="gs-tokens nd-pop" label="Link address" testId={`${testId}-link-pop`}>
            <form
              className="mp-link-form"
              onSubmit={(e) => {
                e.preventDefault();
                insertLink(String(new FormData(e.currentTarget).get('url') ?? ''));
              }}
            >
              <input name="url" className="gs-input s" aria-label="Link address" defaultValue="https://" autoFocus />
              <button type="submit" className="gs-btn small primary">
                Insert
              </button>
            </form>
          </Popover>
        )}
        {writing ? (
          <>
            <textarea
              ref={ref}
              className="mp-text"
              data-testid={testId}
              rows={value.split('\n').length > 4 ? 8 : 4}
              style={height ? { minHeight: height } : undefined}
              maxLength={max}
              placeholder={placeholder}
              value={value}
              onFocus={() => setFocused(true)}
              onKeyDown={keys}
              onBlur={(e) => {
                setHeight(e.currentTarget.offsetHeight);
                setFocused(false);
                onBlur();
              }}
              onChange={(e) => onChange(e.target.value)}
            />
            {value.length > max * 0.9 && (
              <span className="cp-sub mp-count">
                {value.length} / {max}
              </span>
            )}
          </>
        ) : editable ? (
          <div
            className="mp-text mp-view"
            data-testid={testId + '-view'}
            role="textbox"
            aria-label={label}
            tabIndex={0}
            style={height ? { minHeight: height } : undefined}
            // A link in it opens as a link; anywhere else the click (or Tab) starts editing.
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest('a')) e.preventDefault();
            }}
            onFocus={(e) => open(e.currentTarget)}
          >
            <RichText text={value} />
          </div>
        ) : value.trim() ? (
          <div className="mp-text mp-read" data-testid={testId + '-view'}>
            <RichText text={value} />
          </div>
        ) : (
          <div className="mp-text mp-read cp-sub" data-testid={testId + '-view'}>
            Nothing written yet.
          </div>
        )}
      </div>
    </div>
  );
}
