import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassMenu, type GlassMenuItem } from '../../components/GlassMenu';
import type { ApiEmployee, ApiOrgLevel, ApiOrgUnit } from '../../lib/api';
import { dropHint, type OrgMove, type UnitChart as UnitChartData, type UnitNode } from '../../store/orgChart';
import { ChartFrame } from './ChartFrame';
import { DRAG_TYPE, Face, IssueIcons, PersonPop, type PickPerson } from './parts';
import type { UnitAction } from './UnitDialogs';

/** The company node on top of the units: the workspace's name and its CEO. */
export interface CompanyNode {
  name: string;
  ceo: ApiEmployee | null;
  /** Admins pick the CEO ("Set CEO" / "Change CEO"); null: read-only. */
  setCeo: ((employeeId: string | null) => void) | null;
  /** Who can be picked: active employees. */
  people: readonly PickPerson[];
}

/** Admins set the units up on the chart: the unit's ⋯ and "Add people". */
export interface UnitManage {
  levels: readonly ApiOrgLevel[];
  units: readonly ApiOrgUnit[];
  act: (action: UnitAction) => void;
}

/** Dragging people on the chart (Admins, desktop): where a drop leads, and what happens on it. */
export interface ChartDrag {
  /** What moving the person to the unit (null: "No team") changes, for the hint. */
  move: (employee: ApiEmployee, unitId: string | null) => OrgMove;
  /** Dropped on a unit box or "No team": the page confirms the move. */
  onDropUnit: (employee: ApiEmployee, unitId: string | null) => void;
  /** Dropped on a person: the page confirms "Make [them] the manager". */
  onDropPerson: (employee: ApiEmployee, manager: ApiEmployee) => void;
}

interface Props {
  company: CompanyNode;
  chart: UnitChartData;
  /** Everyone on the chart, to find who is dragged. */
  employees: readonly ApiEmployee[];
  onOpen: (id: string) => void;
  /** Admins see the data-issue warning on cards. */
  admin: boolean;
  /** Desktop Admins; null: no dragging. */
  drag: ChartDrag | null;
  /** Admins: the units' ⋯ and "Add people". Null: read-only. */
  manage: UnitManage | null;
}

/** The legend over the chart (Admins, desktop; board HRM-Org). */
function Legend() {
  return (
    <div className="emo-legend-rows" data-testid="org-legend">
      <span className="emo-lg">
        <span className="emo-lg-ic" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M8 12h8M12 8v8" />
          </svg>
        </span>
        Drag a person onto a team to move them. The team's lead becomes their manager.
      </span>
      <span className="emo-lg">
        <span className="emo-lg-ic" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="7" r="3.5" />
            <path d="M5.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" />
          </svg>
        </span>
        Drag a person onto another person to make that person their manager.
      </span>
    </div>
  );
}

/** The unit's ⋯ (Admins): Add [level below] inside, Change lead, Rename, Move, Delete; on phones "Add people" first. */
function UnitMenu({ node, manage, phone }: { node: UnitNode; manage: UnitManage; phone: boolean }) {
  const unit = node.unit;
  const own = node.level?.position;
  const below = own === undefined ? undefined : [...manage.levels].sort((a, b) => a.position - b.position).find((l) => l.position > own);
  const items: GlassMenuItem[] = [
    ...(phone ? [{ label: 'Add people', testId: 'unit-menu-addPeople', onClick: () => manage.act({ kind: 'addPeople', unit }) }] : []),
    ...(below ? [{ label: `Add ${below.name.toLowerCase()} inside`, testId: 'unit-menu-create', onClick: () => manage.act({ kind: 'create', level: below, parentId: unit.id }) }] : []),
    { label: 'Change lead', testId: 'unit-menu-lead', onClick: () => manage.act({ kind: 'lead', unit }) },
    { label: 'Rename', testId: 'unit-menu-rename', onClick: () => manage.act({ kind: 'rename', unit }) },
    { label: 'Move', testId: 'unit-menu-move', onClick: () => manage.act({ kind: 'move', unit }) },
    { label: 'Delete', testId: 'unit-menu-delete', danger: true, divider: true, onClick: () => manage.act({ kind: 'delete', unit }) },
  ];
  return <GlassMenu label={`${unit.name}: more`} items={items} buttonClass="emg-dots" testId="unit-menu" menuTestId="unit-menu-list" align="end" minWidth={200} />;
}

/** "Set CEO" / "Change CEO" (Admins): the glass person picker, "No CEO" first. */
function CeoButton({ company, style }: { company: CompanyNode; style?: React.CSSProperties }) {
  const [picking, setPicking] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const { ceo, setCeo } = company;
  if (!setCeo) return null;
  return (
    <>
      <button ref={ref} type="button" className="emo-addp" style={style} data-testid="org-set-ceo" aria-expanded={picking} onClick={() => setPicking(!picking)}>
        {ceo ? 'Change CEO' : 'Set CEO'}
      </button>
      {picking && (
        <PersonPop
          anchor={ref}
          people={company.people}
          value={ceo?.id ?? null}
          none="No CEO"
          label="CEO"
          testId="org-ceo-picker"
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false);
            if (id !== (ceo?.id ?? null)) setCeo(id);
          }}
        />
      )}
    </>
  );
}

/** The company node: the workspace's name, "Company", then its CEO. */
function Company({ company, card }: { company: CompanyNode; card: (e: ApiEmployee) => React.ReactNode }) {
  return (
    <section className="gs-glass emo-company" data-testid="org-company">
      <span className="emo-utitles">
        <b className="emo-uname" data-testid="org-company-name">
          {company.name}
        </b>
        <span className="emo-ulevel">Company</span>
      </span>
      <span className="emo-cap">CEO</span>
      {company.ceo ? card(company.ceo) : <span className="emo-none">No CEO set</span>}
      <CeoButton company={company} />
    </section>
  );
}

const addIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

type Over = { key: string; hint: string; x: number; y: number };

/**
 * The org chart by unit (board HRM-Org, CD-588): the company node with the CEO, the units directly under it
 * side by side, each a glass box with its lead and members and the units inside it below, joined by lines,
 * and "No team" last. Admins on a desktop drag a person onto a team (move them) or onto a person (make that
 * person their manager): the target gets a pink ring, a hint follows the cursor, and the page confirms.
 */
export function UnitChart({ company, chart, employees, onOpen, admin, drag, manage }: Props) {
  const [dragged, setDragged] = useState<ApiEmployee | null>(null);
  const [over, setOver] = useState<Over | null>(null);

  const end = () => {
    setDragged(null);
    setOver(null);
  };
  /** Handlers that make an element a drop target: `hint` says what the drop would do, `drop` does it. */
  const target = (key: string, hint: (e: ApiEmployee) => string | null, drop: (e: ApiEmployee) => void) => {
    if (!drag) return {};
    return {
      onDragOver: (ev: React.DragEvent) => {
        if (!dragged || !ev.dataTransfer.types.includes(DRAG_TYPE)) return;
        ev.stopPropagation();
        const text = hint(dragged);
        if (!text) {
          if (over) setOver(null);
          return;
        }
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
        if (!over || over.key !== key || Math.abs(over.x - ev.clientX) > 2 || Math.abs(over.y - ev.clientY) > 2) setOver({ key, hint: text, x: ev.clientX, y: ev.clientY });
      },
      onDragLeave: (ev: React.DragEvent) => {
        if (!(ev.currentTarget as HTMLElement).contains(ev.relatedTarget as Node | null)) setOver((o) => (o?.key === key ? null : o));
      },
      onDrop: (ev: React.DragEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = ev.dataTransfer.getData(DRAG_TYPE);
        const who = employees.find((e) => e.id === id) ?? dragged;
        end();
        if (who && hint(who)) drop(who);
      },
    };
  };

  const unitTarget = (unitId: string | null) =>
    drag
      ? target(
          'u:' + (unitId ?? ''),
          (e) => ((e.unitId ?? null) === unitId ? null : dropHint(e.fullName, { kind: 'unit', move: drag.move(e, unitId) })),
          (e) => drag.onDropUnit(e, unitId),
        )
      : {};

  /** A person on the chart: opens their page; for desktop Admins draggable and a drop target ("make them the manager"). */
  const card = (e: ApiEmployee, lead = false, draggable = true) => {
    const canDrag = !!drag && draggable;
    const dropOn = drag
      ? target(
          'p:' + e.id,
          (who) => (who.id === e.id || who.managerId === e.id ? null : dropHint(who.fullName, { kind: 'person', manager: e.fullName })),
          (who) => drag.onDropPerson(who, e),
        )
      : {};
    return (
      <div
        key={e.id}
        role="button"
        tabIndex={0}
        className={'emo-pcard' + (lead ? ' lead' : '') + (over?.key === 'p:' + e.id ? ' drop-on' : '') + (dragged?.id === e.id ? ' dragging' : '')}
        data-testid="org-person"
        data-employee={e.id}
        draggable={canDrag || undefined}
        onClick={() => onOpen(e.id)}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            onOpen(e.id);
          }
        }}
        onDragStart={
          canDrag
            ? (ev) => {
                ev.dataTransfer.setData(DRAG_TYPE, e.id);
                ev.dataTransfer.effectAllowed = 'move';
                // The ghost: the card, tilted, in a pink ring (board HRM-Org-Drag).
                const ghost = (ev.currentTarget as HTMLElement).cloneNode(true) as HTMLElement;
                ghost.classList.add('emo-ghost');
                ghost.style.width = `${(ev.currentTarget as HTMLElement).offsetWidth}px`;
                document.body.appendChild(ghost);
                ev.dataTransfer.setDragImage(ghost, 24, 20);
                setTimeout(() => ghost.remove(), 0);
                setDragged(e);
              }
            : undefined
        }
        onDragEnd={canDrag ? end : undefined}
        {...dropOn}
      >
        <Face e={e} />
        <span className="emo-pcard-text">
          <b>{e.fullName}</b>
          {e.jobTitle && <span>{e.jobTitle}</span>}
        </span>
        {admin && <IssueIcons e={e} />}
      </div>
    );
  };

  const hasUnitsInside = (unitId: string) => !!manage?.units.some((u) => u.parentId === unitId);

  const branch = (node: UnitNode) => (
    <div key={node.unit.id} className="emo-branch">
      <section className={'gs-glass emo-ubox' + (over?.key === 'u:' + node.unit.id ? ' drop-on' : '')} data-testid="org-unit" data-unit={node.unit.id} aria-label={node.unit.name} {...unitTarget(node.unit.id)}>
        <header className="emo-uhead">
          <span className="emo-utitles">
            <b className="emo-uname">{node.unit.name}</b>
            {node.level && <span className="emo-ulevel">{node.level.name}</span>}
          </span>
          {manage && <UnitMenu node={node} manage={manage} phone={false} />}
        </header>
        <span className="emo-cap">Lead</span>
        {node.lead ? card(node.lead, true) : <span className="emo-none">No lead yet</span>}
        {node.members.length > 0 && (
          <>
            <span className="emo-cap">Members</span>
            {node.members.map((e) => card(e))}
          </>
        )}
        {manage && !hasUnitsInside(node.unit.id) && (
          <button type="button" className="emo-addp" data-testid="unit-add-person" onClick={() => manage.act({ kind: 'addPeople', unit: node.unit })}>
            {addIcon}
            Add people
          </button>
        )}
      </section>
      {node.children.length > 0 && <div className="emo-kids">{node.children.map(branch)}</div>}
    </div>
  );

  return (
    <ChartFrame legend={drag ? <Legend /> : undefined}>
      <div className="emo-tree" data-testid="org-chart-units" onDragEnd={end}>
        <Company company={company} card={(e) => card(e, false, false)} />
        {(chart.roots.length > 0 || chart.noUnit.length > 0) && (
          <div className="emo-kids emo-top">
            {chart.roots.map(branch)}
            {chart.noUnit.length > 0 && (
              <div className="emo-branch">
                <section className={'emo-ubox emo-noteam' + (over?.key === 'u:' ? ' drop-on' : '')} data-testid="org-unit" data-unit="" aria-label="No team" {...unitTarget(null)}>
                  <span className="emo-utitles">
                    <b className="emo-uname">No team</b>
                    <span className="emo-ulevel">Not in a team</span>
                  </span>
                  <span className="emo-cap">People</span>
                  {chart.noUnit.map((e) => card(e))}
                </section>
              </div>
            )}
          </div>
        )}
      </div>
      {/* On the body: the glass card's blur would hold a fixed element inside it. */}
      {over &&
        createPortal(
          <span className="emo-dhint" data-testid="org-drop-hint" style={{ left: over.x + 14, top: over.y + 18 }}>
            {over.hint}
          </span>,
          document.body,
        )}
    </ChartFrame>
  );
}

/**
 * Phones (board HRM-Org-Phone): one glass card with the company and its CEO, then the units as an indented
 * list, each with its lead and people, "No team" last. No dragging and no legend: Admins add people from a team's ⋯.
 */
export function UnitList({ company, chart, onOpen, admin, manage }: Omit<Props, 'drag' | 'employees'>) {
  const indent = (depth: number) => 14 + 12 * depth;
  const card = (e: ApiEmployee, depth: number, lead = false) => (
    <div
      key={e.id}
      role="button"
      tabIndex={0}
      className={'emo-pcard' + (lead ? ' lead' : '')}
      style={{ marginLeft: indent(depth) }}
      data-testid="org-person"
      data-employee={e.id}
      onClick={() => onOpen(e.id)}
      onKeyDown={(ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          onOpen(e.id);
        }
      }}
    >
      <Face e={e} />
      <span className="emo-pcard-text">
        <b>{e.fullName}</b>
        {e.jobTitle && <span>{e.jobTitle}</span>}
      </span>
      {admin && <IssueIcons e={e} />}
    </div>
  );
  const head = (name: string, sub: string | null, depth: number, menu?: React.ReactNode) => (
    <div className="emo-orow" style={{ paddingLeft: indent(depth) }}>
      <span className="emo-utitles">
        <b className="emo-uname">{name}</b>
        {sub && <span className="emo-ulevel">{sub}</span>}
      </span>
      {menu}
    </div>
  );
  const unit = (node: UnitNode, depth: number): React.ReactNode => (
    <div key={node.unit.id} className="emo-lunit" data-testid="org-unit" data-unit={node.unit.id}>
      {head(node.unit.name, node.level?.name ?? null, depth, manage && <UnitMenu node={node} manage={manage} phone />)}
      {node.lead ? card(node.lead, depth + 1, true) : <span className="emo-none" style={{ marginLeft: indent(depth + 1) }}>No lead yet</span>}
      {node.members.map((e) => card(e, depth + 1))}
      {node.children.map((c) => unit(c, depth + 1))}
    </div>
  );
  return (
    <section className="gs-glass emo-list" data-testid="org-chart-units">
      <div className="emo-lunit" data-testid="org-company">
        {head(company.name, 'Company', 0)}
        {company.ceo ? card(company.ceo, 0, true) : <span className="emo-none" style={{ marginLeft: indent(0) }}>No CEO set</span>}
        {company.setCeo && <CeoButton company={company} style={{ marginLeft: indent(0) - 8 }} />}
      </div>
      {chart.roots.map((n) => unit(n, 1))}
      {chart.noUnit.length > 0 && (
        <div className="emo-lunit" data-testid="org-unit" data-unit="">
          {head('No team', 'Not in a team', 1)}
          {chart.noUnit.map((e) => card(e, 2))}
        </div>
      )}
    </section>
  );
}
