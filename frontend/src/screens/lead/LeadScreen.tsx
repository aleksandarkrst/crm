import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { MeetingRow, RecordTabs } from '../../components/GlassRecord';
import { Icon } from '../../components/icons';
import { Screen } from '../../components/Layout';
import { paths } from '../../lib/paths';
import type { ApiProject } from '../../lib/projectsApi';
import { STATUS_TAG_TONE, statusTagText } from '../../store/companyPage';
import { meetingLine } from '../../store/contactPage';
import { isNote } from '../../store/dealHistory';
import { chevronTone, closedText, daysSince, forwardBlockedText, lockedText, OPPORTUNITY_TABS, type OpportunityTab, stageTimeText, tabFromLink } from '../../store/opportunityPage';
import { lateLabel } from '../../store/pipeline';
import { useDealProjects } from '../../store/projects';
import { curOf, EMPTY, initialsOf, isoInZone, isoLabel, leadById, linesOf, memberName, money, moneyExact, moveBlockers, movePlanFor, opportunityName, stageOf, stageOwnerId, stagesFor, stageTargetDays, timelineFor, todayIso, totalsOf, valueNum } from '../../store/selectors';
import { useStore } from '../../store/store';
import { useTerms } from '../../store/terms';
import { instantToZoned } from '../../store/time';
import type { Lead, Stage } from '../../store/types';
import { useMeetingList } from '../../store/useMeetings';
import { useRecordChanges } from '../../store/useRecordChanges';
import { Confirm, Modal, RowMenu } from '../settings/parts';
import { DealDocuments } from './DealDocuments';
import { DealProducts } from './DealProducts';
import { Discovery } from './Discovery';
import { History } from './History';
import { NotesTab } from './NotesTab';
import { OpportunitySide } from './OpportunitySide';
import { TodoTab, todosOf } from './TodoTab';

/** Every meeting on the opportunity: a range before and after any a workspace can have (a fixed key). */
const MEETINGS_FROM = '2000-01-01T00:00:00.000Z';
const MEETINGS_TO = '2100-01-01T00:00:00.000Z';

/**
 * An opportunity (CD-536, board C-Opportunity): breadcrumb, the name and its meta line, Mark as lost and
 * Mark as won (Won/Lost and Reopen once closed); the stage bar card with the owner, the target and the
 * Locked line; then the tabs (To-do, Qualification, Products, Documents, Meetings, Notes, Activity) beside
 * Summary and Contacts. Qualification, Products, Documents, Notes and Activity keep their current cards
 * until CD-536b and CD-536c rebuild them.
 */
export function LeadScreen() {
  const { s, ensureLog, ensureDocs } = useStore();
  const { id = '' } = useParams();
  const lead = leadById(s, id);
  // The deal's projects (CD-275): the won header's Create / Open project and the Summary's row.
  const { data: projects } = useDealProjects(id || undefined);
  useEffect(() => {
    if (id) {
      ensureLog([id]);
      ensureDocs(id);
    }
  }, [id, ensureLog, ensureDocs]);
  if (!lead) return <Navigate to={paths.pipeline} replace />;
  return <Opportunity key={lead.id} lead={lead} projects={projects} />;
}

function Opportunity({ lead, projects }: { lead: Lead; projects: ApiProject[] | null }) {
  const store = useStore();
  const { s, flash, moveLead, meetings: meetingActions } = store;
  const tz = s.workspace.timezone;
  const today = todayIso(tz);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<OpportunityTab>(() => tabFromLink(params.get('tab')));
  const [asking, setAsking] = useState<{ stageId: string; text: string } | null>(null);

  const stages = stagesFor(s, lead.segment);
  const stage = stageOf(s, lead);
  const idx = stages.indexOf(stage);
  const outcome = lead.outcome;
  const open = outcome === 'open';
  const name = opportunityName(lead);
  const company = s.extraCompanies.find((c) => c.id === lead.companyId);
  const lines = linesOf(s, lead);
  const amount = lines.length ? totalsOf(s, lead).subtotal : valueNum(lead.value);
  // Whole units in the meta line, as the board shows it; to the cent in Summary.
  const value = moneyExact(amount, curOf(s, lead));
  const valueShort = money(amount, curOf(s, lead));
  const funnel = s.funnels[lead.segment]?.label ?? '';

  // "Created": when from the opportunity itself, who from its history (read again after the page's own
  // edits). The history loads newest first, so on a long one the "created" entry may not be loaded yet:
  // then the date shows without the name, as on the Company page.
  const changes = useRecordChanges('deal', lead.id, JSON.stringify(lead));
  const createdEntry = changes.entries?.find((e) => e.action === 'created');
  const createdAt = lead.createdAt ?? createdEntry?.changedAt;
  const created = createdAt ? { at: createdAt, by: createdEntry?.actor?.name ?? null } : null;

  const { meetings, more: moreMeetings, loadMore } = useMeetingList({ dealId: lead.id, from: MEETINGS_FROM, to: MEETINGS_TO, status: ['planned', 'held'], sort: 'desc', limit: 50 });
  const { open: openTodos } = todosOf(s, lead);
  const docs = s.dealDocs[lead.id];
  const counts: Partial<Record<OpportunityTab, string>> = {
    todo: String(openTodos),
    products: String(lines.length),
    ...(docs ? { documents: String(docs.length) } : {}),
    meetings: meetings.length + (moreMeetings ? '+' : ''),
    // The board counts the notes (CD-558), once the timeline is loaded, as Documents waits for its list.
    ...(s.logLoaded[lead.id] ? { notes: String(timelineFor(s, lead.id).filter(isNote).length) } : {}),
  };

  /** A stage of the bar, or Mark as won: refused with what blocks, asked first (Won at no value), or moved with Undo. */
  const moveTo = (to: Stage) => {
    const plan = movePlanFor(s, lead, to.id);
    if (plan.kind === 'stay') return;
    if (plan.kind === 'refused') return flash(outcome === 'lost' ? plan.message : forwardBlockedText(moveBlockers(s, lead, to)), 7000, true);
    if (plan.confirm) return setAsking({ stageId: to.id, text: plan.confirm });
    moveLead(lead.id, to.id, { undo: true });
  };
  const wonStage = stages.find((st) => st.won);
  const lastWorking = [...stages].reverse().find((st) => !st.won);
  /** Reopen: a lost one where it was lost (everyone may, Aleksandar 29 Nov); a won one back to the last stage before Won, its project stays. */
  const reopen = () => {
    if (outcome === 'lost') return store.reopenLead(lead.id);
    if (!lastWorking) return;
    moveLead(lead.id, lastWorking.id, { quiet: true });
    flash(`Reopened in ${lastWorking.name}.`);
  };

  return (
    <Screen title="Opportunity" parent={{ label: 'Pipeline', to: paths.pipeline }}>
      <div className="cp op" data-testid="opportunity-page">
        <nav aria-label="Breadcrumb" className="cp-crumb">
          <Link to={paths.pipeline}>Pipeline</Link>
          <span aria-hidden="true">/</span>
          {lead.companyId ? <Link to={paths.company(lead.companyId)}>{lead.company}</Link> : <span>{lead.company}</span>}
          <span aria-hidden="true">/</span>
          <span className="cp-crumb-here">{name}</span>
        </nav>

        <header className="cp-head">
          <div className="cp-title">
            <DealTitle saved={lead.title ?? ''} company={lead.company} onSave={(title) => store.patchLead(lead.id, { title })} />
            <span className="op-meta" data-testid="deal-meta">
              {lead.companyId ? (
                <Link to={paths.company(lead.companyId)} className="cp-link">
                  {lead.company}
                </Link>
              ) : (
                <b>{lead.company}</b>
              )}
              {company && <span className={'gs-badge ' + STATUS_TAG_TONE[company.status ?? 'lead']}>{statusTagText(company.status ?? 'lead', !!company.statusManual)}</span>}
              <span className="cp-sub op-meta-text">{[funnel, valueShort].filter(Boolean).join(', ')}</span>
              {lead.qualifiedAt && <span className="gs-badge green">Qualified</span>}
            </span>
          </div>
          <span className="cp-actions op-actions">
            {open ? (
              <>
                <button type="button" className="gs-btn" data-testid="mark-lost" onClick={() => store.set({ lostLeadId: lead.id })}>
                  Mark as lost
                </button>
                {wonStage && (
                  <button type="button" className="gs-btn primary" data-testid="mark-won" onClick={() => moveTo(wonStage)}>
                    Mark as won
                  </button>
                )}
              </>
            ) : (
              <ClosedState lead={lead} today={today} projects={projects} onReopen={reopen} />
            )}
            <DeleteMenu lead={lead} />
          </span>
        </header>

        <section className="gs-glass cp-card op-stagecard" aria-label="Stage">
          {/* A list of buttons: each chevron stays a button for screen readers; the <li> carries the chevron's shape. */}
          <ol className="op-stages" data-testid="stage-bar" aria-label="Stages">
            {stages.map((st, i) => {
              const tone = chevronTone(i, idx, outcome, !!st.won);
              // A won opportunity is in Won: that chevron is where it is, not a move.
              const current = tone === 'current' || (outcome === 'won' && !!st.won);
              return (
                <li key={st.id}>
                  <button
                    type="button"
                    className={'op-stg ' + tone}
                    aria-current={current ? 'step' : undefined}
                    title={current ? `${st.name} (current stage)` : i < idx ? `Move back to ${st.name}` : `Move to ${st.name}`}
                    disabled={current || outcome === 'lost'}
                    onClick={() => moveTo(st)}
                  >
                    {st.name}
                  </button>
                </li>
              );
            })}
          </ol>
          {open && <StageLine lead={lead} stage={stage} next={stages[idx + 1]} />}
        </section>

        <div className="op-grid">
          <section className="op-main" aria-label="Opportunity">
            <RecordTabs label="Opportunity" tabs={OPPORTUNITY_TABS} tab={tab} counts={counts} onTab={setTab} />
            {tab === 'todo' && <TodoTab lead={lead} />}
            {tab === 'qualification' && (
              <div role="tabpanel" data-testid="panel-qualification">
                <Discovery lead={lead} />
              </div>
            )}
            {tab === 'products' && (
              <div role="tabpanel" data-testid="panel-products">
                <DealProducts lead={lead} />
              </div>
            )}
            {tab === 'documents' && (
              <div className="card card-pad" role="tabpanel" data-testid="panel-documents">
                <DealDocuments lead={lead} />
              </div>
            )}
            {tab === 'meetings' && (
              <div className="gs-glass cp-card" role="tabpanel" data-testid="panel-meetings">
                <div className="cp-card-head">
                  <h2>Meetings</h2>
                </div>
                {meetings.length === 0 && <div className="cp-empty">No meetings yet.</div>}
                {meetings.map((m) => {
                  const a = instantToZoned(m.startsAt, tz);
                  return <MeetingRow key={m.id} m={m} tz={tz} sub={meetingLine({ day: a.date, time: a.time, location: m.location, minutesSent: m.externalDelivery === 'sent' })} testId="opportunity-meeting" />;
                })}
                {moreMeetings && (
                  <div className="cp-row cp-more">
                    <button type="button" className="cp-link" onClick={() => void loadMore()}>
                      Show more
                    </button>
                  </div>
                )}
                <div className="cp-row">
                  <button type="button" className="gs-btn small" data-testid="opportunity-schedule" disabled={!lead.companyId} title={lead.companyId ? undefined : 'Every meeting belongs to a customer company'} onClick={() => meetingActions.openDialog({ dealId: lead.id, companyId: lead.companyId, contactId: lead.contactId })}>
                    <Icon name="plus" size={13} />
                    Schedule a meeting
                  </button>
                </div>
              </div>
            )}
            {tab === 'notes' && (
              <div role="tabpanel" data-testid="panel-notes">
                <NotesTab lead={lead} />
              </div>
            )}
            {tab === 'activity' && (
              <div role="tabpanel" data-testid="panel-activity">
                <History lead={lead} changes={changes} />
              </div>
            )}
          </section>
          <OpportunitySide lead={lead} value={value} projects={projects} created={created} />
        </div>
      </div>

      {asking && (
        <Modal title={`Mark ${name} as won?`} desc={asking.text} onClose={() => setAsking(null)} testId="won-zero">
          <p className="gs-sub op-sheet-text">
            The company becomes a client, and a project can be created from the opportunity. You can undo this for a few seconds.
          </p>
          <div className="gs-sheet-actions">
            <button type="button" className="gs-btn" onClick={() => setAsking(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="gs-btn primary"
              data-testid="won-zero-confirm"
              onClick={() => {
                moveLead(lead.id, asking.stageId, { undo: true });
                setAsking(null);
              }}
            >
              Mark as won
            </button>
          </div>
        </Modal>
      )}
    </Screen>
  );
}

/** Under the stage bar: who owns the stage, its target and days, late, Remind the owner, and the Locked line (CD-363). */
function StageLine({ lead, stage, next }: { lead: Lead; stage: Stage; next: Stage | undefined }) {
  const { s, session, remindStageOwner } = useStore();
  const [reminding, setReminding] = useState(false);
  const ownerId = stageOwnerId(s, lead);
  const owner = ownerId ? memberName(s, ownerId) : null;
  const time = stageTimeText(stageTargetDays(s, lead), daysSince(lead.stageSince, Date.now()));
  const blockers = next ? moveBlockers(s, lead, next) : [];
  return (
    <div className="op-stageline" data-testid="stage-owner-row">
      <span className="op-owner">
        {owner && (
          <span className="gs-face soft cp-face-sm" aria-hidden="true">
            {initialsOf(owner)}
          </span>
        )}
        <span>
          {/* No owner is a plain "-" (Aleksandar, 29 Nov). */}
          <b data-testid="stage-owner">{owner ?? EMPTY}</b> <span className="cp-sub">owns {stage.name}</span>
        </span>
      </span>
      {time && <span className="cp-sub">{time}</span>}
      {lead.lateDays > 0 && (
        <span className="gs-badge red" data-testid="late-badge">
          {lateLabel(lead.lateDays)}
        </span>
      )}
      {ownerId && ownerId !== session.userId && (
        <button
          type="button"
          className="cp-link"
          data-testid="remind-owner"
          disabled={reminding}
          onClick={() => {
            setReminding(true);
            void remindStageOwner(lead.id).finally(() => setReminding(false));
          }}
        >
          {reminding ? 'Sending' : 'Remind the owner'}
        </button>
      )}
      {blockers.length > 0 && (
        <span className="op-locked" data-testid="stage-locked">
          <Icon name="lock" size={13} />
          {lockedText(blockers)}
        </span>
      )}
    </div>
  );
}

/** A closed opportunity's header: "Won today" or "Lost today" (with the reason), the project action once won, and Reopen. */
function ClosedState({ lead, today, projects, onReopen }: { lead: Lead; today: string; projects: ApiProject[] | null; onReopen: () => void }) {
  const { s, set } = useStore();
  const terms = useTerms();
  const tz = s.workspace.timezone;
  const won = lead.outcome === 'won';
  const day = won ? lead.closeDate || null : lead.lostAt ? isoInZone(new Date(lead.lostAt), tz) : null;
  const text = closedText(won ? 'won' : 'lost', day, today, day ? isoLabel(day) : '');
  const project = projects?.[0];
  return (
    <>
      <span className="op-closed" data-testid={won ? 'won-state' : 'lost-state'}>
        <span className={'gs-badge op-closed-tag ' + (won ? 'green' : 'red')}>{text}</span>
        {!won && lead.lostReason && <span className="cp-sub">{[lead.lostReason, lead.lostNote].filter(Boolean).join(': ')}</span>}
      </span>
      {won &&
        projects &&
        (project ? (
          <Link to={paths.project(project.id)} className="gs-btn" data-testid="open-project">
            Open {terms.project}
          </Link>
        ) : (
          <button type="button" className="gs-btn primary" data-testid="create-project" onClick={() => set({ newProject: { dealId: lead.id } })}>
            Create {terms.project}
          </button>
        ))}
      <button type="button" className="gs-btn" data-testid="reopen-deal" onClick={onReopen}>
        Reopen
      </button>
    </>
  );
}

/** ⋯ with Delete opportunity, for those who may delete. */
function DeleteMenu({ lead }: { lead: Lead }) {
  const { canDelete, deleteDeal } = useStore();
  const [asking, setAsking] = useState(false);
  if (!canDelete) return null;
  return (
    <>
      <RowMenu label="More actions" items={[{ label: 'Delete opportunity', danger: true, onClick: () => setAsking(true), testId: 'delete-deal' }]} buttonClass="cp-iconb" testId="deal-menu-more" />
      {asking && (
        <Confirm
          title={`Delete ${opportunityName(lead)}?`}
          text="Its products, to-dos and activity history are deleted too. The company and contacts are kept. This can't be undone."
          confirmLabel="Delete opportunity"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void deleteDeal(lead.id);
          }}
          testId="glass-confirm"
        />
      )}
    </>
  );
}

/**
 * The opportunity's name (CD-477), as the page title: saves as you type; a name can't be cleared, so
 * leaving the field empty puts the saved name back and says why under the field, until the next edit.
 */
function DealTitle({ saved, company, onSave }: { saved: string; company: string; onSave: (title: string) => void }) {
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState(false);
  const focused = useRef(false);
  // The name before this edit: typing saves as it goes, so clearing it letter by letter saves the prefixes.
  const before = useRef(saved);
  useEffect(() => {
    if (!focused.current) setDraft(saved);
  }, [saved]);
  return (
    <span className="op-title-wrap">
      <input
        className="op-title"
        aria-label="Opportunity name"
        data-testid="deal-title"
        value={draft}
        placeholder={company}
        aria-invalid={error || undefined}
        onFocus={() => {
          focused.current = true;
          before.current = saved;
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          setError(false);
          if (e.target.value.trim()) onSave(e.target.value);
        }}
        onBlur={() => {
          focused.current = false;
          // Never named (the company's name shows instead): nothing was lost.
          if (draft.trim() || !before.current) return;
          setDraft(before.current);
          if (before.current !== saved) onSave(before.current);
          setError(true);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {error && (
        <span className="gs-error" role="alert" data-testid="deal-title-error">
          An opportunity needs a name, so the last saved one is kept.
        </span>
      )}
    </span>
  );
}
