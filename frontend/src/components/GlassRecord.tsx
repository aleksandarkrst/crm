import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ApiMeeting } from '../lib/api';
import { paths } from '../lib/paths';
import type { ApiProject } from '../lib/projectsApi';
import { type historyRows, whenText } from '../store/companyHistory';
import type { companyTasks } from '../store/companyTabs';
import { initialsOf, isoLabel, memberName, orEmpty, stageOf } from '../store/selectors';
import { useStore } from '../store/store';
import { instantToZoned } from '../store/time';
import { dueTag } from '../store/today';
import { Icon } from './icons';

// The glass record page's shared parts (CD-534's Company page, shared with the Contact page in
// CD-538 and the Opportunity page in CD-536): breadcrumb, KPI row, tab bar with counts, card rows,
// the History list, meeting and project rows, and the Tasks tab. Styles: `.cp-*` in global.css.

/** "Companies / Acme d.o.o.": the list it belongs to, then the record. */
export function RecordCrumb({ parent, name }: { parent: { label: string; to: string }; name: string }) {
  return (
    <nav aria-label="Breadcrumb" className="cp-crumb">
      <Link to={parent.to}>{parent.label}</Link>
      <span aria-hidden="true">/</span>
      <span className="cp-crumb-here">{name}</span>
    </nav>
  );
}

export interface Kpi {
  label: string;
  value: string;
  sub: string;
  red?: boolean;
  /** The value itself in a tag colour (the Project page, CD-565: hours over budget in red, the health tile). */
  valueTone?: 'ok' | 'amber' | 'red';
  testId: string;
}

/** The figures over the tabs, one glass card each (five on a company, three on a contact). */
export function RecordKpis({ kpis, testId, className = '' }: { kpis: Kpi[]; testId: string; className?: string }) {
  return (
    <div className={'cp-kpis' + (className ? ' ' + className : '')} data-testid={testId}>
      {kpis.map((k) => (
        <div key={k.label} className="gs-glass cp-kpi" data-testid={k.testId}>
          <span className="cp-kpi-label">{k.label}</span>
          <b className={'cp-kpi-value' + (k.valueTone ? ' ' + k.valueTone : '')}>{k.value}</b>
          <span className={'cp-sub cp-kpi-sub' + (k.red ? ' red' : '')}>{k.sub}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * The tab bar; a list tab shows its count ("50+" while more pages wait). Where the bar scrolls sideways (the
 * Opportunity page, CD-536), the selected tab is scrolled into it, on opening and on every change; only the bar
 * scrolls, never the page.
 */
export function RecordTabs<T extends string>({ label, tabs, tab, counts, onTab, testPrefix = 'tab-' }: { label: string; tabs: readonly { key: T; label: string }[]; tab: T; counts: Partial<Record<T, string>>; onTab: (t: T) => void; /** The tabs' test ids (the Project page keeps its `project-tab-`, CD-565). */ testPrefix?: string }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !on) return;
    const b = el.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    if (r.left < b.left) el.scrollLeft -= b.left - r.left;
    else if (r.right > b.right) el.scrollLeft += r.right - b.right;
  }, [tab]);
  return (
    <div ref={bar} className="gs-seg cp-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} data-testid={`${testPrefix}${t.key}`} onClick={() => onTab(t.key)}>
          {t.label}
          {counts[t.key] !== undefined && <span className="cp-tab-n">{counts[t.key]}</span>}
        </button>
      ))}
    </div>
  );
}

/** A row of a glass card: the label on the left (150 px, `narrow` 96 px), the control on the right, an optional link after it. */
export function Row({ label, hint, link, top, narrow, error, children }: { label: string; hint?: string; link?: { href: string; label: string; text?: string }; top?: boolean; narrow?: boolean; error?: string | null; children: ReactNode }) {
  return (
    <div className={'cp-row' + (top ? ' top' : '')}>
      {/* The label is a text node of its span: the e2e harness finds a field by the span that reads its label. */}
      <span className={'cp-label' + (narrow ? ' narrow' : '')}>
        {label}
        {hint && <span className="cp-hint">{hint}</span>}
      </span>
      <span className="cp-control">
        {children}
        {error && (
          <span className="gs-error" role="alert" data-testid="field-problem">
            {error}
          </span>
        )}
      </span>
      {link && (
        <a className="cp-link" href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label}>
          {link.text ?? link.label}
        </a>
      )}
    </div>
  );
}

/** The History tab (CD-534): one list as sentences, four rows, then "Show more" and "Show less". */
export function HistoryList({ rows, more, failed, loaded, tz, onMore }: { rows: ReturnType<typeof historyRows>; more: boolean; failed: boolean; loaded: boolean; tz?: string; onMore: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? rows : rows.slice(0, 4);
  return (
    <div data-testid="change-history">
      {visible.map((r) => (
        <div key={r.key} className="cp-row cp-hist" data-testid="history-row">
          <span className="gs-face soft cp-face-sm" aria-hidden="true">
            {r.actor ? initialsOf(r.actor) : 'P'}
          </span>
          <span className="cp-hist-text">
            <span>{r.text}</span>
            <span className="cp-sub">{whenText(r.at, tz)}</span>
          </span>
        </div>
      ))}
      {rows.length === 0 && (loaded || failed) && <div className="cp-empty">{failed ? "Couldn't load the history. It loads when the connection is back." : 'Nothing here yet.'}</div>}
      {(!expanded && rows.length > 4) || (expanded && more) ? (
        <div className="cp-row cp-more">
          <button
            type="button"
            className="cp-link"
            data-testid="history-more"
            onClick={() => {
              setExpanded(true);
              if (expanded && more) onMore();
            }}
          >
            Show more
          </button>
        </div>
      ) : null}
      {expanded && rows.length > 4 && (
        <div className="cp-row cp-more">
          <button type="button" className="cp-link" data-testid="history-less" onClick={() => setExpanded(false)}>
            Show less
          </button>
        </div>
      )}
    </div>
  );
}

/** A meeting's tag: Held, Planned or Cancelled. */
export const meetingTag = (status: ApiMeeting['status']): { label: string; tone: string } => (status === 'held' ? { label: 'Held', tone: 'green' } : status === 'planned' ? { label: 'Planned', tone: 'blue' } : { label: 'Cancelled', tone: '' });

/** A meeting in a Meetings tab: the day block, the title with `sub` under it, the tag; links to the meeting. */
export function MeetingRow({ m, tz, sub, testId }: { m: ApiMeeting; tz: string; sub: string; testId: string }) {
  const a = instantToZoned(m.startsAt, tz);
  const tag = meetingTag(m.status);
  return (
    <Link to={paths.meeting(m.id)} className="cp-row cp-mrow" data-testid={testId}>
      <span className="cp-dblk" aria-hidden="true">
        <b>{Number(a.date.slice(8, 10))}</b>
        <span>{isoLabel(a.date).split(' ')[1]}</span>
      </span>
      <span className="cp-contact-text">
        <b>{m.title}</b>
        <span className="cp-sub">{sub}</span>
      </span>
      <span className={'gs-badge ' + tag.tone}>{tag.label}</span>
    </Link>
  );
}

export const PROJECT_TAG: Record<ApiProject['status'], { label: string; tone: string }> = { open: { label: 'In progress', tone: 'blue' }, completed: { label: 'Complete', tone: '' }, cancelled: { label: 'Cancelled', tone: 'red' } };

/** A project in a Projects tab: "CODE, name", its stage, lead and opportunity, the status tag; links to the project. */
export function ProjectRow({ p, testId }: { p: ApiProject; testId: string }) {
  return (
    <Link to={paths.project(p.id)} className="cp-row cp-mrow" data-testid={testId}>
      <span className="cp-contact-text">
        <b>{p.code ? `${p.code}, ${p.name}` : p.name}</b>
        <span className="cp-sub">{[p.stageName, p.leadName ?? 'No lead', p.dealTitle ? `from ${p.dealTitle}` : ''].filter(Boolean).join(', ')}</span>
      </span>
      <span className={'gs-badge ' + PROJECT_TAG[p.status].tone}>{PROJECT_TAG[p.status].label}</span>
    </Link>
  );
}

/**
 * The Tasks tab (CD-534): the to-dos on the record's opportunities, open ones first, each ticked
 * here; a new to-do goes on its open opportunity's current stage (`leadId`). Without an opportunity
 * the add is off: to-dos belong to opportunities (company-level to-dos are a follow-up). `prefix`
 * names the test ids ("company-tasks", "contact-tasks").
 */
export function TasksPanel({ name, tasks, line, today, leadId, prefix }: { name: string; tasks: ReturnType<typeof companyTasks>; line: string; today: string; leadId: string | null; prefix: 'company' | 'contact' }) {
  const { s, flash, session, addLeadTask, toggleLeadTask, openLead } = useStore();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const noLead = 'To-dos belong to opportunities: add one first';
  const add = async () => {
    const lead = s.leads.find((l) => l.id === leadId);
    if (!lead || !title.trim() || busy) return;
    setBusy(true);
    const stage = stageOf(s, lead);
    const ok = await addLeadTask({ leadId: lead.id, stageId: stage.id, title: title.trim(), channel: stage.channel, due: today, ownerId: session.userId, note: '' });
    setBusy(false);
    if (ok) {
      setTitle('');
      setAdding(false);
      flash('To-do added');
    }
  };
  return (
    <div className="gs-glass cp-card" role="tabpanel" data-testid={`${prefix}-tasks`}>
      <div className="cp-card-head">
        <h2>Tasks</h2>
        <span className="cp-sub">{line}</span>
        <button type="button" className={'cp-iconb' + (leadId ? '' : ' off')} aria-label="New to-do" title={leadId ? 'New to-do' : noLead} aria-expanded={adding} data-testid={`${prefix}-add-task`} onClick={() => (leadId ? setAdding((a) => !a) : flash(noLead, 5000))}>
          <Icon name="plus" size={15} />
        </button>
      </div>
      {adding && (
        <div className="cp-row cp-task-add">
          <input className="gs-input s" aria-label="New to-do" placeholder={`What needs to be done for ${name}?`} value={title} autoFocus data-testid={`${prefix}-task-title`} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
          <button type="button" className="gs-btn" onClick={() => setAdding(false)}>
            Cancel
          </button>
          <button type="button" className="gs-btn primary" data-testid={`${prefix}-task-save`} disabled={busy || !title.trim()} onClick={() => void add()}>
            Add
          </button>
        </div>
      )}
      {tasks.length === 0 && <div className="cp-empty">No to-dos for {name} yet.</div>}
      {tasks.map((t) => {
        const tag = t.due ? dueTag(t.due, today, t.done) : t.done ? { text: 'Done', tone: 'done' as const } : { text: 'No date', tone: 'later' as const };
        const tone = tag.tone === 'late' ? 'red' : tag.tone === 'today' ? 'green' : '';
        return (
          <div key={t.id} className="cp-row cp-task" data-testid={`${prefix}-task`}>
            <button type="button" role="checkbox" aria-checked={t.done} aria-label={t.title} className={'cp-chk' + (t.done ? ' on' : '')} onClick={() => toggleLeadTask(t.id)}>
              <Icon name="check" size={12} />
            </button>
            <span className="cp-contact-text">
              <button type="button" className={'cp-task-title' + (t.done ? ' done' : '')} onClick={() => openLead(t.leadId)}>
                {t.title}
              </button>
              <span className="cp-sub">{orEmpty(memberName(s, t.ownerId || null, t.ownerName))}</span>
            </span>
            <span className={'gs-badge ' + tone}>{tag.text}</span>
          </div>
        );
      })}
    </div>
  );
}
