import { useEffect, useMemo, useRef, useState } from 'react';
import { type ApiLoggable, type ApiTimesheetWeek, timesheetApi } from '../../lib/timesheetApi';
import { Popover } from '../../components/Popover';
import { projectError } from '../../store/projects';
import { fold, foldIncludes } from '../../store/search';

interface ProjectGroup {
  key: string;
  name: string;
  /** The project's own row ("No task", CD-350), when the workspace allows it. */
  own: ApiLoggable | null;
  items: ApiLoggable[];
}
interface ClientGroup {
  name: string;
  projects: ProjectGroup[];
}

/** Clients, then their projects, then each project's tasks and work orders (a work order without a project goes under "Work orders"). */
function groupsOf(items: ApiLoggable[]): ClientGroup[] {
  const clients = new Map<string, Map<string, ProjectGroup>>();
  for (const i of items) {
    const [client = '', project] = i.path.split(' › ');
    const projectName = project ?? 'Work orders';
    const projects = clients.get(client) ?? new Map<string, ProjectGroup>();
    const g = projects.get(projectName) ?? { key: `${client}›${projectName}`, name: projectName, own: null, items: [] };
    if (i.kind === 'project') g.own = i;
    else g.items.push(i);
    projects.set(projectName, g);
    clients.set(client, projects);
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return [...clients.entries()]
    .map(([name, projects]) => ({ name, projects: [...projects.values()].map((p) => ({ ...p, items: p.items.sort((a, b) => (a.kind === b.kind ? a.code.localeCompare(b.code, undefined, { numeric: true }) : a.kind === 'task' ? -1 : 1)) })).sort(byName) }))
    .sort(byName);
}

/**
 * "+ Task or project" (CD-354; glass since CD-571, board TS-Picker): a searchable popover of what the
 * person can log on, by company; a project opens to its tasks and work orders (the chevron), and picking the project's name adds its own row ("no task") where the workspace
 * allows it (CD-350). Opens below the button, closes on a pick, a click outside, Escape or scrolling
 * (the shared Popover, CD-355). Not a modal: nothing stacks over it.
 */
export function TaskPicker({ week, employeeId, onAdd }: { week: ApiTimesheetWeek; employeeId?: string; onAdd: (item: ApiLoggable) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ApiLoggable[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    timesheetApi.loggable(employeeId).then(
      (list) => alive && setItems(list),
      (err) => alive && setFailed(projectError(err)),
    );
    return () => {
      alive = false;
    };
  }, [open, employeeId]);

  const inWeek = useMemo(() => new Set(week.rows.map((r) => r.id)), [week.rows]);
  const query = fold(q.trim());
  const groups = useMemo(() => {
    const avail = (items ?? []).filter((i) => !inWeek.has(i.id) && (!query || foldIncludes(`${i.code} ${i.name} ${i.path}`, query)));
    return groupsOf(avail);
  }, [items, inWeek, query]);

  const toggle = () => {
    if (!open) {
      setQ('');
      setExpanded(new Set());
    }
    setOpen(!open);
  };
  const pick = (item: ApiLoggable) => {
    setOpen(false);
    void onAdd(item);
  };
  const flip = (key: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const who = employeeId ? (week.employee?.name ?? 'They') : null;

  return (
    <>
      <button ref={button} type="button" className="tsg-addrow" aria-expanded={open} onClick={toggle} data-testid="ts-add-row">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Task or project
      </button>
      {/* The shared popover (CD-355): at the top of the page, under the button or above it. */}
      {open && (
        <Popover anchor={button} onClose={() => setOpen(false)} className="gs-tokens tsg-pop tsg-picker" label="Pick a task or project" testId="ts-picker">
          <label className="tsg-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m20 20-4.2-4.2" />
            </svg>
            <input type="search" autoFocus aria-label="Search tasks, projects, work orders" placeholder="Search tasks, projects, work orders" value={q} onChange={(e) => setQ(e.target.value)} data-testid="ts-picker-search" />
          </label>
          <div className="tsg-picker-list">
            {failed ? (
              <span className="tsg-picker-note error">{failed}</span>
            ) : !items ? (
              <span className="tsg-picker-note">Loading</span>
            ) : !groups.length ? (
              <span className="tsg-picker-note" data-testid="ts-picker-empty">
                {query ? 'Nothing matches.' : !items.length ? (who ? `${who} is on no open task or work order yet.` : 'You are on no open task or work order yet.') : 'Everything you can log on is in this week already.'}
              </span>
            ) : (
              groups.map((c) => (
                <div key={c.name}>
                  {/* The company alone, no count (Aleksandar, 7 Dec). */}
                  <div className="tsg-picker-client">{c.name}</div>
                  {c.projects.map((p) => {
                    const isOpen = !!query || expanded.has(p.key);
                    return (
                      <div key={p.key}>
                        <div className="tsg-picker-proj">
                          {p.own ? (
                            <button type="button" className="tsg-picker-name" onClick={() => pick(p.own!)} title="Log time on the project, without a task" data-testid="ts-picker-project">
                              {p.name}
                            </button>
                          ) : (
                            <button type="button" className="tsg-picker-name" aria-expanded={isOpen} onClick={() => flip(p.key)}>
                              {p.name}
                            </button>
                          )}
                          {p.items.length > 0 && (
                            <button type="button" className="tsg-picker-chev" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} the tasks and work orders of ${p.name}`} onClick={() => flip(p.key)} data-testid="ts-picker-expand">
                              {/* A plain chevron, no count (Aleksandar, 7 Dec): › closed, ⌄ open. */}
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d={isOpen ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6'} />
                              </svg>
                            </button>
                          )}
                        </div>
                        {isOpen &&
                          p.items.map((i) => (
                            <button key={i.id} type="button" className="tsg-picker-task" onClick={() => pick(i)} data-testid="ts-picker-task" data-id={i.id}>
                              <span className="tsg-sub">{i.code}</span>
                              <span className="tsg-picker-task-name">
                                {i.name}
                                {i.kind === 'work_order' ? <span className="tsg-sub">, work order</span> : null}
                              </span>
                            </button>
                          ))}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
