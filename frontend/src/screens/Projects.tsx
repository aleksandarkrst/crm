import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { DataActions } from '../components/DataActions';
import { FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { PipelineChip } from '../components/PipelineChip';
import { paths } from '../lib/paths';
import { type ApiProject, type ApiProjectType, projectsApi } from '../lib/projectsApi';
import { projectsCsv } from '../store/exportCsv';
import { filterPeople } from '../store/filterFields';
import { applyFilters } from '../store/filters';
import { countOf, endLine, nextLine, PROJECT_FILTERS, projectFields, progressLine, progressPct, projectTag, type ProjectWork, wonHintText, workByProject } from '../store/projectBoard';
import { projectError, useProjects, useProjectTypes } from '../store/projects';
import { initialsOf, moneyTotal, todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { useTasks } from '../store/tasks';
import { type Terms, useTerms } from '../store/terms';
import type { State } from '../store/types';
import { usePageFilters } from '../store/usePageFilters';
import { projectValue } from './lead/DealProjects';

/** The project type last picked here, per person and workspace in this browser; `?type=` wins (a link opens that type). */
const typeKey = (userId: string, tenantId: string) => `crm.projectsType.${userId}.${tenantId}`;

/** A Kanban column's width and the gap between columns (board S-Projects). */
const COL = 280;
const COL_GAP = 12;

/**
 * Projects (CD-564, board S-Projects): the projects of one project type as a Kanban by stage, like
 * the CRM Pipeline. One top row: the Type chip (one type, required; owners and admins get the pencil
 * to edit it), Lead and Status pinned (Status Open to start), Health with + Filter; on the right
 * New project and, for owners and admins, ⋯ with Export filter results. No heading, summary or
 * count (Aleksandar, 6 Dec). Won opportunities without a project get a hint with New project. A
 * card opens the Project page; the lead, owners and admins drag an open project to another stage.
 */
export function Projects() {
  const { s, set, session, flash, canEditWorkspace } = useStore();
  const t = useTerms();
  const navigate = useNavigate();
  const me = session.userId;
  const { data: projects, error, set: setProjects } = useProjects();
  const { data: types } = useProjectTypes();
  // The tasks the caller can see (CD-263): each card's progress and next open task.
  const { data: tasks } = useTasks();
  const work = useMemo(() => workByProject(tasks ?? []), [tasks]);
  const [params, setParams] = useSearchParams();
  const fields = useMemo(() => projectFields(t.Project), [t.Project]);
  const [filters, setFilters] = usePageFilters('projects', PROJECT_FILTERS);

  const remembered = (() => {
    try {
      return localStorage.getItem(typeKey(me, session.tenant.id));
    } catch {
      return null;
    }
  })();
  const type = types?.find((x) => x.id === params.get('type')) ?? types?.find((x) => x.id === remembered) ?? types?.[0];
  const pickType = (id: string | null) => {
    if (!id) return;
    setParams({ type: id }, { replace: true });
    try {
      localStorage.setItem(typeKey(me, session.tenant.id), id);
    } catch {
      // No storage: the URL keeps it for this visit.
    }
  };

  const onBoard = applyFilters(projects ?? [], fields, filters, { today: todayIso(s.workspace.timezone) }).filter((p) => p.projectTypeId === type?.id);
  const linked = new Set((projects ?? []).map((p) => p.dealId).filter(Boolean));
  const unlinkedWon = s.leads.filter((l) => l.outcome === 'won' && l.companyId && !linked.has(l.id));
  const canMove = (p: ApiProject) => p.leadUserId === me || session.tenant.role === 'owner' || session.tenant.role === 'admin';

  const moveTo = async (p: ApiProject, stageId: string) => {
    if (p.stageId === stageId || p.status !== 'open') return;
    if (!canMove(p)) return flash(`Only the ${t.project} lead, owners and admins can move this ${t.project}`, 7000, true);
    const before = projects ?? [];
    const stage = type?.stages.find((st) => st.id === stageId);
    setProjects(before.map((x) => (x.id === p.id ? { ...x, stageId, stageName: stage?.name ?? x.stageName } : x)));
    try {
      const saved = await projectsApi.updateProject(p.id, { stageId });
      setProjects(before.map((x) => (x.id === p.id ? saved : x)));
      flash(`${p.name} moved to ${saved.stageName}`);
    } catch (err) {
      setProjects(before);
      flash(projectError(err), 7000, true);
    }
  };

  return (
    <Screen title={t.Projects}>
      <div className="ov-fbar top cl-bar pl-bar pj-toolbar">
        <div className="pl-filters">
          <span className="pl-funnel">
            <PipelineChip label="Type" testId="filter-chip-type" value={type?.id ?? null} options={(types ?? []).map((x) => ({ id: x.id, name: x.name }))} onPick={pickType} />
            {/* Workspace settings are for owners and admins (CD-523): no pencil for members. */}
            {canEditWorkspace && (
              <button
                type="button"
                className="gs-x plain"
                title={`Edit ${t.project} type`}
                aria-label={`Edit ${t.project} type`}
                data-testid="projects-edit-type"
                onClick={() => navigate(paths.settings('project-types') + (type ? `?type=${type.id}` : ''))}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />
                </svg>
              </button>
            )}
          </span>
          <FilterRow fields={fields} value={filters} onChange={setFilters} people={filterPeople(s, me)} me={me} />
        </div>
        <span className="cl-actions">
          <button type="button" className="gs-btn primary cl-new" data-testid="projects-new" onClick={() => set({ newProject: {} })}>
            New {t.project}
          </button>
          {projects && <DataActions type="projects" count={onBoard.length} exportCsv={() => projectsCsv(onBoard)} />}
        </span>
      </div>

      {unlinkedWon.length > 0 && (
        <div className="gs-glass pj-hint" data-testid="won-without-project">
          <span className="pj-hint-text">
            {wonHintText(unlinkedWon.length, t.project)}
            <b>{[unlinkedWon[0]!.company, unlinkedWon[0]!.title || unlinkedWon[0]!.company].join(', ')}</b>
          </span>
          <button type="button" className="gs-btn small" data-testid="won-without-project-new" onClick={() => set({ newProject: { dealId: unlinkedWon[0]!.id } })}>
            New {t.project}
          </button>
        </div>
      )}

      {!projects ? (
        <section className="gs-glass cl-card">
          <div className="cl-empty">{error ? `Couldn't load ${t.projects}: ${error}` : `Loading ${t.projects}`}</div>
        </section>
      ) : (
        <>
          <ProjectsBoard s={s} t={t} type={type} projects={onBoard} work={tasks ? work : null} today={todayIso(s.workspace.timezone)} onDrop={(p, stageId) => void moveTo(p, stageId)} />
          <p className="pj-foot">
            Drag {t.aProject} to another stage. Click {t.aProject} to open it.
          </p>
        </>
      )}
    </Screen>
  );
}

/** The Kanban: one glass column per stage of the type; drag an open project to move it. The board scrolls sideways when the columns don't fit. */
function ProjectsBoard({ s, t, type, projects, work, today, onDrop }: { s: State; t: Terms; type: ApiProjectType | undefined; projects: ApiProject[]; work: Map<string, ProjectWork> | null; today: string; onDrop: (p: ApiProject, stageId: string) => void }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const stages = type?.stages ?? [];
  return (
    <div className="pl-board-scroll">
      <div className="pl-board pj-board" data-testid="projects-board" style={{ gridTemplateColumns: `repeat(${stages.length}, ${COL}px)`, minWidth: stages.length * (COL + COL_GAP) - COL_GAP }}>
        {stages.map((st) => {
          const cards = projects.filter((p) => p.stageId === st.id);
          const valued = cards.filter((p) => p.value != null);
          return (
            <section
              key={st.id}
              aria-label={st.name}
              className={'pl-col' + (over === st.id ? ' over' : '')}
              data-testid="projects-column"
              data-stage={st.name}
              onDragOver={(e) => {
                e.preventDefault();
                if (over !== st.id) setOver(st.id);
              }}
              onDragLeave={(e) => {
                if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
                if (over === st.id) setOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || dragId;
                setDragId(null);
                setOver(null);
                const p = projects.find((x) => x.id === id);
                if (p) onDrop(p, st.id);
              }}
            >
              <div className="pl-colhead">
                <span className="pl-dot pj-dot" aria-hidden="true" />
                <span className="pl-colname">{st.name}</span>
                <span className="pl-count">{cards.length}</span>
              </div>
              <div className="pl-colsub">
                <span className="pl-colline">{countOf(cards.length, t.project, t.projects)}</span>
                {/* Mixed currencies are listed, not summed. */}
                {valued.length > 0 && <b data-testid="projects-column-total">{moneyTotal(s, valued.map((p) => ({ currency: p.currency ?? undefined, amount: Number(p.value) })), true)}</b>}
              </div>
              {cards.map((p) => (
                <ProjectCard
                  key={p.id}
                  s={s}
                  t={t}
                  project={p}
                  work={work}
                  today={today}
                  dragging={dragId === p.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', p.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragId(p.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOver(null);
                  }}
                />
              ))}
              {cards.length === 0 && <div className="pl-empty">No {t.projects}</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A card: company and the tag, code and name, the next open task, progress, then the lead's face, the value and the end date. */
function ProjectCard({ s, t, project: p, work, today, dragging, onDragStart, onDragEnd }: { s: State; t: Terms; project: ApiProject; work: Map<string, ProjectWork> | null; today: string; dragging: boolean; onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void }) {
  const open = p.status === 'open';
  const tag = projectTag(p);
  const w = work?.get(p.id);
  const next = nextLine(p, w, today, t.tasks);
  const end = endLine(p);
  const value = projectValue(s, p);
  return (
    <Link
      to={paths.project(p.id)}
      className={'pl-card pj-card' + (dragging ? ' dragging' : '') + (open ? '' : ' closed')}
      data-testid="project-card"
      draggable={open}
      onDragStart={open ? onDragStart : (e) => e.preventDefault()}
      onDragEnd={onDragEnd}
      aria-label={`${p.name}, ${p.companyName}, ${tag.label}`}
    >
      <span className="pl-card-top">
        <span className="pl-card-co pj-card-co">{p.companyName}</span>
        <span className={'gs-badge' + (tag.tone === 'grey' ? '' : ' ' + tag.tone)} data-testid="project-card-tag">
          {tag.label}
        </span>
      </span>
      {p.dealLost && (
        <span className="pl-tags">
          <span className="gs-badge red">Opportunity lost</span>
        </span>
      )}
      <b className="pl-card-name">
        {p.code && <span className="pj-code">{p.code}, </span>}
        {p.name}
      </b>
      {work && (
        <span className={'pj-next' + (next.late ? ' late' : '')} data-testid="project-card-next">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
          <span>{next.text}</span>
        </span>
      )}
      {work && (
        <span className="pj-progress" data-testid="project-progress">
          <span className="pj-bar" aria-hidden="true">
            <span style={{ width: `${progressPct(w)}%` }} />
          </span>
          <span className="pj-progress-text">{progressLine(w, t.tasks)}</span>
        </span>
      )}
      <span className="pl-card-foot">
        {p.leadName && (
          <span className="gs-face pl-face-sm pj-face" title={`Lead: ${p.leadName}`} aria-label={`Lead: ${p.leadName}`}>
            {initialsOf(p.leadName)}
          </span>
        )}
        <b className={value ? '' : 'pj-novalue'}>{value ?? 'No value'}</b>
        {end && (
          <span className="pl-card-close" data-testid="project-card-due">
            {end}
          </span>
        )}
      </span>
    </Link>
  );
}
