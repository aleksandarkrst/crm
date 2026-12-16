import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { GlassMenu } from '../components/GlassMenu';
import { Icon } from '../components/icons';
import { Screen } from '../components/Layout';
import type { ApiEmployee, ApiOrgLevel } from '../lib/api';
import { paths } from '../lib/paths';
import { useOrgStructure } from '../store/org';
import { orgMove, unitChart, unitForManager, unitPathLabel, unitTree } from '../store/orgChart';
import { filterEmployees, filtersFromParams, isAdminOf, isFiltered, reportsByManager } from '../store/people';
import { useStore } from '../store/store';
import { OrgFilters } from './org/Filters';
import { exportColumns, ExportDialog, ManagerDropDialog, MoveDialog } from './org/OrgDialogs';
import { usePhone } from './org/parts';
import { type ChartDrag, type CompanyNode, UnitChart, UnitList, type UnitManage } from './org/UnitChart';
import { CreateUnitDialog, type UnitAction, UnitDialog } from './org/UnitDialogs';

type Dialog = { kind: 'unit'; action: UnitAction } | { kind: 'export' } | { kind: 'move'; employee: ApiEmployee; unitId: string | null } | { kind: 'boss'; employee: ApiEmployee; manager: ApiEmployee } | null;

const chevron = (
  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2.5 4.5 6 8l3.5-3.5" />
  </svg>
);

/** The glass card for the page's states: loading, an error, nobody yet, nobody matching, no units. */
function StateCard({ title, text, testId, children }: { title: string; text?: string; testId?: string; children?: React.ReactNode }) {
  return (
    <div className="gs-glass emo-state" data-testid={testId}>
      <b>{title}</b>
      {text && <span>{text}</span>}
      {children && <span className="emo-state-actions">{children}</span>}
    </div>
  );
}

/**
 * The Org chart (CD-588, boards HRM-Org*; built on CD-137, CD-225, CD-226, CD-228): one row with the
 * filters on the left and, for Admins, Create ("New <level>") and ⋯ (Export CSV) on the right; then
 * the chart by unit in a glass card: the company with its CEO, the units with their lead and members,
 * "No team" last. The filters live in the URL. The one search is the top bar's "Search people".
 * Admins set the units up on the chart (each unit's ⋯, "Add people") and on a desktop drag a person
 * onto a team or onto a person; the page confirms. Phones get an indented list without dragging.
 */
export function OrgStructure() {
  const { s, people: actions, flash, session, setWorkspace, canEditWorkspace, set } = useStore();
  const { employees, levels, units, access, loaded, error } = s.people;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const phone = usePhone();

  const watch = actions.watch;
  useEffect(() => watch(), [watch]);

  const update = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === '') next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const admin = isAdminOf(access);
  const me = access?.employeeId ?? null;
  // The one search is the top bar's (CD-588): an old link's `q` is ignored.
  const filters = useMemo(() => ({ ...filtersFromParams(params), q: '' }), [params]);
  const dirty = isFiltered(filters);
  const clearFilters = () => update({ unit: null, dept: null, team: null, manager: null, scope: null, status: null, account: null, issues: null });

  // The chart never shows inactive people, even with Inactive ticked (spec 5.3); the export does.
  const filtered = useMemo(() => filterEmployees(employees, filters, access, units), [employees, filters, access, units]);
  const chartPeople = useMemo(() => employees.filter((e) => e.status !== 'inactive'), [employees]);
  const chartMatches = useMemo(() => filtered.filter((e) => e.status !== 'inactive'), [filtered]);
  // With Inactive ticked the export holds people the chart leaves out: the page and the export sheet say so.
  const offChart = filtered.length - chartMatches.length;

  const ceoId = s.workspace.ceoEmployeeId;
  const ceo = useMemo(() => chartPeople.find((e) => e.id === ceoId) ?? null, [chartPeople, ceoId]);
  const chart = useMemo(() => unitChart(chartMatches, chartPeople, levels, units, !dirty, ceo?.id ?? null), [chartMatches, chartPeople, levels, units, dirty, ceo]);
  const company: CompanyNode = {
    name: s.workspace.name || session.tenant.name,
    ceo,
    setCeo: admin && canEditWorkspace ? (id) => setWorkspace({ ceoEmployeeId: id }) : null,
    people: chartPeople,
  };

  // Admins set the units up on the chart: the levels, units and directory for the sheets.
  const org = useOrgStructure(admin);
  const [dialog, setDialog] = useState<Dialog>(null);
  const open = useCallback((id: string) => navigate(paths.employee(id)), [navigate]);
  const sortedLevels = useMemo(() => [...levels].sort((a, b) => a.position - b.position), [levels]);
  const newUnit = (level: ApiOrgLevel) => setDialog({ kind: 'unit', action: { kind: 'create', level, parentId: null } });
  const closeUnitDialog = () => {
    setDialog(null);
    void org.reload();
  };
  const manage: UnitManage | null = admin && org.data ? { levels: org.data.levels, units: org.data.units, act: (action) => setDialog({ kind: 'unit', action }) } : null;
  const move = (employee: ApiEmployee, unitId: string | null) => orgMove(units, employees, employee, unitId, ceo?.id ?? null);
  const drag: ChartDrag | null =
    admin && !phone
      ? {
          move,
          onDropUnit: (employee, unitId) => setDialog({ kind: 'move', employee, unitId }),
          onDropPerson: (employee, manager) => setDialog({ kind: 'boss', employee, manager }),
        }
      : null;

  // `?new=unit` (a link to Create): the sheet for the top level.
  const wantsNew = params.get('new') === 'unit';
  useEffect(() => {
    if (!wantsNew || !admin || !sortedLevels.length) return;
    setDialog({ kind: 'unit', action: { kind: 'create', level: sortedLevels[0]!, parentId: null } });
    update({ new: null });
  }, [wantsNew, admin, sortedLevels, update]);

  // ------------------------------------------------------------ filter choices
  const unitOptions = useMemo(() => unitTree(units).map(({ unit }) => ({ value: unit.id, label: unitPathLabel(units, unit.id) })), [units]);
  const managers = useMemo(() => {
    const byManager = reportsByManager(employees);
    return employees.filter((e) => e.status !== 'inactive' && (byManager.has(e.id) || e.id === filters.managerId));
  }, [employees, filters.managerId]);

  const top = sortedLevels[0];
  const noUnits = admin && !dirty && units.length === 0 && !!top;
  let body: React.ReactNode;
  if (error && !loaded) {
    body = (
      <StateCard title="Could not load the employees" text={error} testId="org-error">
        <button type="button" className="gs-btn primary" onClick={() => void actions.load()}>
          Try again
        </button>
      </StateCard>
    );
  } else if (!loaded) {
    body = <StateCard title="Loading" />;
  } else if (!chartMatches.length && dirty) {
    body = (
      <StateCard
        title="Nobody matches these filters"
        text={offChart ? 'Inactive people are not on the chart. Export CSV in the ⋯ includes them.' : 'Change or clear the filters to see more people.'}
        testId="org-empty"
      >
        <button type="button" className="gs-btn" onClick={clearFilters}>
          Clear filters
        </button>
      </StateCard>
    );
  } else if (!chartPeople.length) {
    body = (
      <StateCard title="No employees yet" text="People appear here once they are invited on the Team page." testId="org-empty">
        {admin && (
          <button type="button" className="gs-btn primary" onClick={() => set({ inviteOpen: true })}>
            Invite people
          </button>
        )}
      </StateCard>
    );
  } else {
    body = (
      <>
        {noUnits && (
          <StateCard title={`No units yet. Group people into ${top.name.toLowerCase()}s such as Sales or Service.`} testId="org-no-units" />
        )}
        {phone ? <UnitList company={company} chart={chart} onOpen={open} admin={admin} manage={manage} /> : <UnitChart company={company} chart={chart} employees={chartPeople} onOpen={open} admin={admin} drag={drag} manage={manage} />}
      </>
    );
  }

  return (
    <Screen title="Org chart">
      <div className="emo-page" data-testid="org">
        <div className="emo-bar">
          <OrgFilters filters={filters} update={update} admin={admin} phone={phone} units={unitOptions} managers={managers} me={me} />
          {admin && sortedLevels.length > 0 && (
            <span className="emo-actions">
              <GlassMenu
                label="Create"
                trigger={
                  // On a phone Create is a + so it stays on the filter row.
                  phone ? (
                    <Icon name="plus" size={16} />
                  ) : (
                    <>
                      Create
                      {chevron}
                    </>
                  )
                }
                buttonClass={'gs-btn primary emo-create' + (phone ? ' icon' : '')}
                testId="org-create"
                menuTestId="org-create-menu"
                align="end"
                minWidth={180}
                items={sortedLevels.map((l) => ({ label: `New ${l.name.toLowerCase()}`, testId: `org-create-${l.name}`, onClick: () => newUnit(l) }))}
              />
              <GlassMenu label="More" buttonClass="emg-dots" testId="org-more" menuTestId="org-more-menu" align="end" minWidth={160} items={[{ label: 'Export CSV', testId: 'org-export', disabled: !filtered.length, onClick: () => setDialog({ kind: 'export' }) }]} />
            </span>
          )}
        </div>
        {phone && admin && loaded && units.length > 0 && <p className="emo-phone-note">On a phone, add people from a team's ⋯ menu, or change Team and Manager on their page.</p>}
        {body}
      </div>

      {dialog?.kind === 'unit' &&
        (dialog.action.kind === 'create' ? <CreateUnitDialog level={dialog.action.level} parentId={dialog.action.parentId} onClose={closeUnitDialog} /> : org.data && <UnitDialog action={dialog.action} data={org.data} onClose={closeUnitDialog} />)}
      {dialog?.kind === 'export' && <ExportDialog rows={filtered} offChart={offChart} columns={exportColumns(access, units)} loadPersonal={actions.exportPersonal} onClose={() => setDialog(null)} onDone={(msg) => flash(msg)} />}
      {dialog?.kind === 'move' &&
        (() => {
          const { employee, unitId } = dialog;
          const m = move(employee, unitId);
          return <MoveDialog employee={employee} move={m} onClose={() => setDialog(null)} onSave={(ask) => actions.bulkUpdate({ employeeIds: [employee.id], unitId }, `${employee.fullName} moved to ${m.to ?? 'No team'}`, ask)} />;
        })()}
      {dialog?.kind === 'boss' &&
        (() => {
          const { employee, manager } = dialog;
          const leads = units.some((u) => u.leadEmployeeId === employee.id);
          const next = leads ? null : unitForManager(units, employees, manager.id);
          return (
            <ManagerDropDialog
              employee={employee}
              manager={manager}
              unit={next && next !== employee.unitId ? unitPathLabel(units, next) : null}
              onClose={() => setDialog(null)}
              onSave={(ask) => actions.bulkUpdate({ employeeIds: [employee.id], managerId: manager.id }, `${manager.fullName} is now ${employee.fullName}'s manager`, ask)}
            />
          );
        })()}
    </Screen>
  );
}
