import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChangeHistory } from '../components/ChangeHistory';
import { DateRangePicker } from '../components/DateRangePicker';
import { RecordKpis, RecordTabs } from '../components/GlassRecord';
import { Screen } from '../components/Layout';
import { paths } from '../lib/paths';
import { type ApiProject, type ApiProjectHealth, type ProjectPatch, projectsApi } from '../lib/projectsApi';
import { shortHours } from '../lib/timesheetApi';
import { STATUS_TAG_TONE, statusTagText } from '../store/companyPage';
import { HEALTH_LABEL, projectTag } from '../store/projectBoard';
import { CANCEL_PRESETS, cancelReasonOf, hoursUsed, longDay, OTHER_MAX, opportunityLine, projectKpis, type ProjectTab, tabOf } from '../store/projectPage';
import { useWorkOrders } from '../store/workOrders';
import { projectError, useProject, useProjectMembers, useProjectReport, useProjectTypes } from '../store/projects';
import { contactsForLead, curOf, EMPTY, initialsOf, memberLabels, ownerOf, stageOf, todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { useTasks } from '../store/tasks';
import { useTerms } from '../store/terms';
import { projectValue } from './lead/DealProjects';
import { NumberField, TextField } from './project/fields';
import { ProjectReport } from './project/ProjectReport';
import { ProjectPlan } from './project/ProjectPlan';
import { ProjectWorkOrders } from './project/ProjectWorkOrders';
import { ProjectTeam } from './project/ProjectTeam';
import { Confirm, Dropdown, Modal, RowMenu } from './settings/parts';

// CD-565: the Communication and Documents tabs are commented out, not deleted (Aleksandar, 6 Dec), and so is
// Overview's file drop zone (with Documents hidden its files could be seen nowhere). They were, with their
// imports (`dealEmails`, `ProjectCommunication` from ./project/ProjectCommunication; `DropZone`,
// `ProjectDocuments`, `useFileUpload` from ./project/ProjectDocuments; `useDealDocuments`, `useProjectFiles`):
//
//   ['communication', `Communication · ${project.dealId ? dealEmails(timelineFor(s, project.dealId)).length : 0}`],
//   ['documents', `Documents · ${(files?.length ?? 0) + (dealDocs ?? []).filter((d) => d.status === 'ready').length}`],
//   …
//   <DropZone testId="overview-drop" text="Drop a file here, or" button="Choose file" busy={overviewUpload.busy} onFiles={(fs) => void overviewUpload.add(fs, 'Client material')} />
//   …
//   ) : tab === 'communication' ? (
//     <ProjectCommunication project={project} />
//   ) : tab === 'documents' ? (
//     <ProjectDocuments projectId={project.id} dealTitle={project.dealTitle} files={files} dealDocs={dealDocs ?? []}
//       canManage={(f) => canEdit || f.addedByUserId === session.userId} onChange={setFiles} />
//
// The company select of the Linked card (with "Move [project] to [company]?" when an opportunity was linked)
// is gone too: a project's company doesn't change from the page (Aleksandar, 6 Dec). It was:
//
//   <select aria-label="Company" data-testid="project-company-field" value={project.companyId}
//     onChange={(e) => void moveCompany(e.target.value)}>…every company…</select>
//   // moveCompany asked askConfirm({ title: `Move ${project.name} to ${name}?`, message: `The link to the
//   // opportunity … is removed: a project's opportunity is always one of its company's.` }) and then
//   // update({ companyId }, (p) => `${p.name} moved to ${p.companyName}`).

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'plan', label: 'Plan' },
  { key: 'team', label: 'Team' },
  { key: 'report', label: 'Report' },
  { key: 'activity', label: 'Activity' },
] as const;

/**
 * A project's page (CD-234; the glass page since CD-565, boards PR-Overview, PR-Plan-Table, PR-Team,
 * PR-Report, PR-Activity, PR-Cancel, PR-Closed, PR-Delete), laid out as the Opportunity page:
 * - the breadcrumb "Projects / Project", the name (inline for the lead, owners and admins),
 *   the company and the health tag (a closed one shows Completed or Cancelled first), and Complete /
 *   Complete or the closed tag with Reopen, then ⋯ (Cancel project for the lead, owners and admins; Delete
 *   project for owners and admins);
 * - the status card: the stage bar and "Progress, by estimate", "Hours used", the lead, "Finish";
 * - the tabs (the open one in `?tab=`): Overview (five KPI tiles), Plan, Team, Report, Activity;
 * - on the right Details, Company, Opportunity and Contacts.
 * The lead, owners and admins change it; everyone else sees it read-only (the API agrees).
 */
export function Project() {
  const { id = '' } = useParams();
  const { s, session, flash } = useStore();
  const t = useTerms();
  const navigate = useNavigate();
  const { data: project, error, set } = useProject(id);
  const { data: types } = useProjectTypes();
  const { data: team, set: setTeam } = useProjectMembers(id);
  const { data: tasks } = useTasks({ projectId: id }, !!id);
  const { data: report } = useProjectReport(id, !!id);
  // The Overview's Work orders tile (CD-565).
  const { data: orders } = useWorkOrders({ projectId: id });
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get('tab'));
  const setTab = (next: ProjectTab) => setParams(next === 'overview' ? {} : { tab: next }, { replace: true });
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const today = todayIso(s.workspace.timezone);

  if (!project) {
    return (
      <Screen title={t.Project} parent={{ label: t.Projects, to: paths.projects }}>
        <section className="gs-glass cl-card">
          <div className="cl-empty">{error ? `Couldn't load this ${t.project}: ${error}` : `Loading the ${t.project}`}</div>
        </section>
      </Screen>
    );
  }

  const isAdmin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const canEdit = project.leadUserId === session.userId || isAdmin;
  const stages = types?.find((x) => x.id === project.projectTypeId)?.stages ?? [];
  const idx = stages.findIndex((st) => st.id === project.stageId);
  const closed = project.status !== 'open';
  // The team, the lead, owners and admins add tasks (CD-146), while the project is open.
  const me = s.team.find((m) => m.id === session.userId)?.employeeId ?? null;
  const canAddTasks = !closed && (canEdit || !!team?.some((m) => m.employeeId === me));

  // Field edits run side by side (each saves its own field); `busy` only disables the buttons, so a
  // quick second edit isn't dropped while the first one saves.
  const update = async (patch: ProjectPatch, done?: (p: ApiProject) => string): Promise<boolean> => {
    setBusy(true);
    try {
      const next = await projectsApi.updateProject(project.id, patch);
      set(next);
      if (done) flash(done(next));
      return true;
    } catch (err) {
      flash(projectError(err), 7000, true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setDeleting(false);
    try {
      await projectsApi.deleteProject(project.id);
      flash(`${project.name} deleted`);
      navigate(paths.projects);
    } catch (err) {
      flash(projectError(err), 7000, true);
    }
  };

  const health = projectTag({ status: 'open', health: project.health });
  const fmt = (minutes: number) => shortHours(minutes, s.workspace.timesheet.timeFormat);
  const used = hoursUsed(project.loggedMinutes, project.budgetHours, fmt);
  const counts: Partial<Record<ProjectTab, string>> = { plan: tasks ? String(tasks.length) : undefined, team: team ? String(team.length) : undefined };

  return (
    <Screen title={t.Project} parent={{ label: t.Projects, to: paths.projects }}>
      <div className="cp op pj-page" data-testid="project-page">
        <nav aria-label="Breadcrumb" className="cp-crumb">
          {/* "Projects / [Project]": the company is in the meta line and the Company card (Aleksandar's local check). */}
          <Link to={paths.projects}>{t.Projects}</Link>
          <span aria-hidden="true">/</span>
          <span className="cp-crumb-here">{project.name}</span>
        </nav>

        <header className="cp-head">
          <div className="cp-title">
            {canEdit ? (
              <TextField className="pj-title" testId="project-title" label={`${t.Project} name`} value={project.name} required maxLength={200} onSave={(name) => update({ name })} />
            ) : (
              <h1 className="pj-title" data-testid="project-title-text">
                {project.name}
              </h1>
            )}
            <span className="op-meta" data-testid="project-meta">
              <Link to={paths.company(project.companyId)} className="cp-link pj-meta-co">
                {project.companyName}
              </Link>
              {project.status === 'completed' && <span className="gs-badge">Completed</span>}
              {project.status === 'cancelled' && <span className="gs-badge red">Cancelled</span>}
              <span className={'gs-badge ' + health.tone} data-testid="project-health-tag">
                {health.label}
              </span>
            </span>
          </div>
          <span className="cp-actions op-actions">
            {closed ? (
              <>
                <span className={'gs-badge op-closed-tag pj-closed-tag' + (project.status === 'cancelled' ? ' red' : '')} data-testid="project-closed-tag">
                  {project.status === 'completed' ? 'Completed' : 'Cancelled'}
                </span>
                {project.status === 'cancelled' && project.cancelReason && (
                  <span className="pj-muted pj-reason" data-testid="project-cancel-reason">
                    {project.cancelReason}
                  </span>
                )}
                {canEdit && (
                  <button type="button" className="gs-btn" data-testid="reopen-project" disabled={busy} onClick={() => void update({ status: 'open' }, () => `${t.Project} reopened`)}>
                    Reopen
                  </button>
                )}
              </>
            ) : (
              canEdit && (
                <>
                  <button type="button" className="gs-btn primary" data-testid="complete-project" disabled={busy} onClick={() => void update({ status: 'completed' }, () => `${t.Project} completed`)}>
                    Complete
                  </button>
                </>
              )
            )}
            {/* ⋯ (Aleksandar's local check): Cancel project for the lead, owners and admins while it is open, then Delete for owners and admins. */}
            <RowMenu
              label="More actions"
              buttonClass="gs-btn cl-more"
              testId="project-menu"
              items={[
                ...(canEdit && !closed ? [{ label: `Cancel ${t.project}`, onClick: () => setCancelling(true), disabled: busy, testId: 'cancel-project' }] : []),
                ...(isAdmin ? [{ label: `Delete ${t.project}`, danger: true, divider: canEdit && !closed, onClick: () => setDeleting(true), testId: 'delete-project' }] : []),
              ]}
            />
          </span>
        </header>

        <section className="gs-glass cp-card op-stagecard" aria-label="Stage">
          {stages.length > 0 && (
            <ol className="op-stages" data-testid="project-stage-bar" aria-label="Stages">
              {stages.map((st, i) => {
                const current = i === idx;
                return (
                  <li key={st.id}>
                    <button
                      type="button"
                      className={'op-stg ' + (current ? 'current' : i < idx ? 'done' : '')}
                      title={current ? `${st.name} (current stage)` : `Move to ${st.name}`}
                      aria-current={current ? 'step' : undefined}
                      disabled={current || closed || !canEdit || busy}
                      onClick={() => void update({ stageId: st.id }, (p) => `Moved to ${p.stageName}`)}
                    >
                      {st.name}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          <div className="pj-summary">
            <span className="pj-sum-part" data-testid="project-progress">
              <span className="pj-muted">Progress, by estimate</span>
              {tasks && tasks.length === 0 ? (
                <b>No {t.tasks}</b>
              ) : (
                <>
                  <span className="pj-bar pj-bar-6" aria-hidden="true">
                    <span style={{ width: `${report?.summary.donePercent ?? 0}%` }} />
                  </span>
                  <b>{report ? `${report.summary.donePercent}%` : EMPTY}</b>
                </>
              )}
            </span>
            <span className="pj-sum-part" data-testid="project-hours">
              <span className="pj-muted">Hours used</span>
              <b className={used.over ? 'pj-red' : ''}>{used.text}</b>
            </span>
            {project.leadName && (
              <span className="pj-sum-part" data-testid="project-lead-line">
                <span className="gs-face pj-face" style={{ width: 24, height: 24, fontSize: 9.5 }} aria-hidden="true">
                  {initialsOf(project.leadName)}
                </span>
                <span>
                  <b>{project.leadName}</b> <span className="pj-muted">leads it</span>
                </span>
              </span>
            )}
            {project.endDate && (
              <span className="pj-sum-part" data-testid="project-finish">
                <span className="pj-muted">Finish</span>
                <b>{longDay(project.endDate)}</b>
              </span>
            )}
          </div>
        </section>

        <div className="op-grid pj-grid">
          <section className="op-main" aria-label={t.Project}>
            <RecordTabs label={t.Project} tabs={TABS} tab={tab} counts={counts} onTab={setTab} testPrefix="project-tab-" />
            <div role="tabpanel" data-testid="project-overview">
              {tab === 'overview' ? (
                // CD-565 (Aleksandar's local check): KPI tiles replace Coming up. Coming up is kept, commented out:
                // <ComingUp tasks={tasks} today={today} />
                <RecordKpis className="pj-kpis" testId="project-kpis" kpis={projectKpis({ donePercent: report?.summary.donePercent ?? null, tasks: tasks ?? [], loggedMinutes: project.loggedMinutes, budgetHours: project.budgetHours, workOrders: orders ?? [], endDate: project.endDate, open: !closed, today, fmt, words: t })} />
              ) : tab === 'plan' ? (
                <div className="pj-tab">
                  <ProjectPlan projectId={project.id} tasks={tasks} stages={stages} today={today} canAddTasks={canAddTasks} />
                  <ProjectWorkOrders projectId={project.id} canAdd={!closed} />
                </div>
              ) : tab === 'team' ? (
                <ProjectTeam projectId={project.id} team={team} canEdit={canEdit} onChange={setTeam} />
              ) : tab === 'report' ? (
                <ProjectReport projectId={project.id} endDate={project.endDate} />
              ) : (
                <section className="gs-glass cp-card" data-testid="project-activity">
                  <ChangeHistory glass entity="project" id={project.id} cur={curOf(s)} rev={project.version} />
                </section>
              )}
            </div>
          </section>
          <aside className="op-side" aria-label={`${t.Project} details`}>
            <DetailsCard project={project} canEdit={canEdit} busy={busy} update={update} types={types ?? null} />
            <CompanyCard project={project} />
            <OpportunityCard project={project} canEdit={canEdit} busy={busy} update={update} />
            <ContactsCard project={project} />
          </aside>
        </div>
      </div>
      {cancelling && (
        <CancelDialog
          name={project.name}
          onClose={() => setCancelling(false)}
          onCancel={async (reason) => {
            if (await update({ status: 'cancelled', cancelReason: reason }, () => `${t.Project} cancelled`)) setCancelling(false);
          }}
        />
      )}
      {deleting && <Confirm title={`Delete ${project.name}?`} text={`The ${t.project} and its history are deleted. The company and the opportunity are kept.`} confirmLabel={`Delete ${t.project}`} onConfirm={() => void remove()} onCancel={() => setDeleting(false)} testId="glass-confirm" />}
    </Screen>
  );
}

type Update = (patch: ProjectPatch, done?: (p: ApiProject) => string) => Promise<boolean>;

/** A side card's row: the label (120 px, grey) and the field. */
function SideRow({ label, children, top }: { label: string; children: React.ReactNode; top?: boolean }) {
  return (
    <div className={'cp-row op-srow pj-srow' + (top ? ' top' : '')}>
      {/* The label is a text node of its span: the e2e harness finds a field by the span that reads its label. */}
      <span className="op-slabel pj-slabel">{label}</span>
      <span className="op-sval pj-sval">{children}</span>
    </div>
  );
}

/** Details (CD-565): code, type, lead, health, start, end, budget, value, description; each saves as it changes. */
function DetailsCard({ project, canEdit, busy, update, types }: { project: ApiProject; canEdit: boolean; busy: boolean; update: Update; types: { id: string; name: string }[] | null }) {
  const { s } = useStore();
  const t = useTerms();
  const members = memberLabels(s);
  const leads = [...members].map(([value, label]) => ({ value, label }));
  if (project.leadUserId && !members.has(project.leadUserId)) leads.push({ value: project.leadUserId, label: project.leadName ?? 'Former member' });
  const month = (project.startDate ?? todayIso(s.workspace.timezone)).slice(0, 7);
  const off = !canEdit || busy;
  return (
    <div className="gs-glass cp-card" data-testid="project-details">
      <div className="cp-card-head">
        <h2>Details</h2>
      </div>
      <SideRow label="Code">
        <TextField className="gs-input s" label="Code" value={project.code ?? ''} disabled={!canEdit} placeholder="None" maxLength={20} onSave={(v) => update({ code: v || null })} />
      </SideRow>
      <SideRow label="Type">
        <Dropdown
          label={`${t.Project} type`}
          value={project.projectTypeId}
          width="100%"
          disabled={off}
          testId="project-type-field"
          options={(types ?? [{ id: project.projectTypeId, name: project.projectTypeName }]).map((x) => ({ value: x.id, label: x.name }))}
          onChange={(v) => void update({ projectTypeId: v }, (p) => `${p.name} is now a ${p.projectTypeName} ${t.project}, in ${p.stageName}`)}
        />
      </SideRow>
      <SideRow label="Lead">
        <Dropdown label="Lead" value={project.leadUserId ?? ''} placeholder="No lead" width="100%" disabled={off} testId="project-lead-field" options={leads} onChange={(v) => void update({ leadUserId: v }, (p) => `${p.leadName ?? 'Someone'} leads ${p.name} now`)} />
      </SideRow>
      <SideRow label="Health">
        <Dropdown label="Health" value={project.health} width="100%" disabled={off} testId="project-health" options={Object.entries(HEALTH_LABEL).map(([value, label]) => ({ value: value as ApiProjectHealth, label }))} onChange={(v) => void update({ health: v })} />
      </SideRow>
      <SideRow label="Start">
        {canEdit ? (
          <DateRangePicker glass single label="Start" value={project.startDate ? { from: project.startDate, to: project.startDate } : null} month={month} placeholder="dd.mm.yyyy" onChange={(r) => void update({ startDate: r.from })} onClear={() => void update({ startDate: null })} testId="project-start-field" />
        ) : (
          <span>{project.startDate ? longDay(project.startDate) : EMPTY}</span>
        )}
      </SideRow>
      <SideRow label="End">
        {canEdit ? (
          <DateRangePicker glass single label="End" value={project.endDate ? { from: project.endDate, to: project.endDate } : null} month={(project.endDate ?? month).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => void update({ endDate: r.from })} onClear={() => void update({ endDate: null })} testId="project-end-field" />
        ) : (
          <span>{project.endDate ? longDay(project.endDate) : EMPTY}</span>
        )}
      </SideRow>
      <SideRow label="Budget, h">
        <NumberField className="gs-input s" label="Budget in hours" testId="project-budget" value={project.budgetHours} disabled={!canEdit} step={0.5} placeholder="Not set" onSave={(budgetHours) => update({ budgetHours })} />
      </SideRow>
      <SideRow label="Value">
        <span className="pj-value">
          <NumberField className="gs-input s" label="Value" testId="project-value" value={project.value} disabled={!canEdit} step={1} placeholder="Not set" onSave={(value) => update({ value })} />
          <span className="pj-muted" data-testid="project-value-text">
            {projectValue(s, project) ?? project.currency ?? curOf(s).currency}
          </span>
        </span>
      </SideRow>
      <SideRow label="Description" top>
        <TextField multiline className="gs-input s pj-desc" label="Description" value={project.description ?? ''} disabled={!canEdit} placeholder={`What the ${t.project} delivers`} maxLength={5000} onSave={(v) => update({ description: v || null })} />
      </SideRow>
    </div>
  );
}

/** Company (CD-565): the name, "[industry], [city]", its status tag and Open; the company can't be changed here. */
function CompanyCard({ project }: { project: ApiProject }) {
  const { s } = useStore();
  const company = s.extraCompanies.find((c) => c.id === project.companyId);
  const line = [company?.industry, company?.city].filter((x) => x && x !== '—').join(', ');
  return (
    <div className="gs-glass cp-card" data-testid="project-company-card">
      <div className="cp-card-head">
        <h2>Company</h2>
        <Link to={paths.company(project.companyId)} className="cp-link" data-testid="project-company-link">
          Open
        </Link>
      </div>
      <div className="cp-row op-contact">
        <span className="cp-contact-text">
          <b>{project.companyName}</b>
          {line && <span className="cp-sub">{line}</span>}
        </span>
        {company && <span className={'gs-badge ' + STATUS_TAG_TONE[company.status ?? 'lead']}>{statusTagText(company.status ?? 'lead', !!company.statusManual)}</span>}
      </div>
    </div>
  );
}

/**
 * Opportunity (CD-565): its title, "[value], won [d Mon], [owner]" or "[value], [stage], [owner]", the tag,
 * and Open. The lead, owners and admins change it ("Change": none, or one of the company's, won first;
 * lost ones aren't offered).
 */
function OpportunityCard({ project, canEdit, busy, update }: { project: ApiProject; canEdit: boolean; busy: boolean; update: Update }) {
  const { s } = useStore();
  const deal = project.dealId ? s.leads.find((l) => l.id === project.dealId) : undefined;
  const choices = s.leads
    .filter((l) => l.companyId === project.companyId && (l.outcome !== 'lost' || l.id === project.dealId))
    .sort((a, b) => Number(b.outcome === 'won') - Number(a.outcome === 'won') || (a.title || '').localeCompare(b.title || ''));
  const items = [
    ...(project.dealId ? [{ label: 'No opportunity', onClick: () => void update({ dealId: null }, () => 'Opportunity unlinked'), testId: 'project-deal-none' }] : []),
    ...choices
      .filter((l) => l.id !== project.dealId)
      .map((l) => ({ label: `${l.title || l.company}${l.outcome === 'open' ? ', open' : ''}`, onClick: () => void update({ dealId: l.id }, (p) => `Linked to ${p.dealTitle ?? 'the opportunity'}`), testId: 'project-deal-option' })),
  ];
  const outcome = project.dealLost ? 'lost' : (deal?.outcome ?? 'open');
  const tag = outcome === 'won' ? { label: 'Won', tone: 'green' } : outcome === 'lost' ? { label: 'Lost', tone: 'red' } : { label: 'Open', tone: 'blue' };
  return (
    <div className="gs-glass cp-card" data-testid="project-deal-card">
      <div className="cp-card-head">
        <h2>Opportunity</h2>
        {canEdit && !busy && items.length > 0 && <RowMenu label="Change the opportunity" buttonClass="cp-link pj-change" testId="project-deal-change" trigger="Change" items={items} />}
        {project.dealId && (
          <Link to={paths.lead(project.dealId)} className="cp-link" data-testid="project-deal-link">
            Open
          </Link>
        )}
      </div>
      {project.dealId ? (
        <div className="cp-row op-contact">
          <span className="cp-contact-text">
            <b data-testid="project-deal-title">{project.dealTitle ?? deal?.title ?? EMPTY}</b>
            {deal && <span className="cp-sub">{opportunityLine({ value: deal.value, outcome: deal.outcome, stage: stageOf(s, deal).name, wonOn: deal.outcome === 'won' ? (deal.stageSince ?? null) : null, owner: ownerOf(s, deal) })}</span>}
          </span>
          <span className={'gs-badge ' + tag.tone} data-testid="project-deal-tag">
            {tag.label}
          </span>
        </div>
      ) : (
        <div className="cp-empty">No opportunity linked.</div>
      )}
    </div>
  );
}

/** Contacts (CD-565): the opportunity's contacts, read only, the primary one first and tagged. */
function ContactsCard({ project }: { project: ApiProject }) {
  const { s } = useStore();
  const people = project.dealId ? contactsForLead(s, project.dealId) : [];
  const sorted = [...people].sort((a, b) => Number(b.contactId === project.contactId) - Number(a.contactId === project.contactId));
  return (
    <div className="gs-glass cp-card" data-testid="project-contacts-card">
      <div className="cp-card-head">
        <h2>{sorted.length ? `Contacts, ${sorted.length}` : 'Contacts'}</h2>
      </div>
      {sorted.length === 0 && <div className="cp-empty">No contacts. They come from the opportunity.</div>}
      {sorted.map((p) => (
        <div key={p.id} className="cp-row op-contact" data-testid="project-contact">
          <Link to={paths.contact(p.contactId ?? p.id)} className="op-contact-link">
            <span className="gs-face pj-face" aria-hidden="true">
              {p.initials || initialsOf(p.name)}
            </span>
            <span className="cp-contact-text">
              <b>{p.name}</b>
              <span className="cp-sub">{p.role || EMPTY}</span>
            </span>
          </Link>
          {p.contactId && p.contactId === project.contactId && <span className="gs-badge ok">Primary</span>}
        </div>
      ))}
    </div>
  );
}

/** "Cancel this project?" (CD-565, board PR-Cancel): the reason pills; Other takes a typed reason (required, 200 at most). */
function CancelDialog({ name, onClose, onCancel }: { name: string; onClose: () => void; onCancel: (reason: string) => Promise<void> }) {
  const t = useTerms();
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const [saving, setSaving] = useState(false);
  const reason = cancelReasonOf(picked, other);
  return (
    <Modal title={`Cancel this ${t.project}?`} desc={`Open ${t.tasks} stay as they are and ${name} leaves the workload. You can reopen it later.`} onClose={onClose} testId="cancel-project-dialog">
      <div className="gs-label">
        <span>Reason</span>
        <span className="pj-pills" data-testid="cancel-reasons" role="radiogroup" aria-label="Reason">
          {[...CANCEL_PRESETS, 'Other'].map((r) => (
            <button key={r} type="button" role="radio" aria-checked={picked === r} className={'pj-pill' + (picked === r ? ' on' : '')} onClick={() => setPicked(r)}>
              {r}
            </button>
          ))}
        </span>
      </div>
      {picked === 'Other' && (
        <label className="gs-label">
          <span>
            Why is the {t.project} cancelled?
            <span className="gs-req" aria-hidden="true">
              *
            </span>
          </span>
          <input className="gs-input" autoFocus maxLength={OTHER_MAX} placeholder={`Why is the ${t.project} cancelled?`} value={other} onChange={(e) => setOther(e.target.value)} data-testid="cancel-other" />
        </label>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Keep {t.project}
        </button>
        <button
          type="button"
          className="gs-btn primary"
          disabled={!reason || saving}
          data-testid="confirm-cancel-project"
          onClick={async () => {
            if (!reason) return;
            setSaving(true);
            await onCancel(reason);
            setSaving(false);
          }}
        >
          Cancel {t.project}
        </button>
      </div>
    </Modal>
  );
}
