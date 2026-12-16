/**
 * The glass sheets that change the organization's units (CD-226, CD-228; restyled in CD-588, board
 * HRM-Org). Admins open them from the Org chart: Create ("New <level>"), and on each unit its ⋯
 * (add a unit inside, change the lead, rename, move, delete) and "Add people". Managers follow the
 * org rules on the server: a unit brings its lead as manager, a new lead reports to the lead above
 * and takes over the members who reported to the previous one. Moving a lead away asks first, in
 * the glass "Change the lead?". After every change the Org chart reads again.
 */
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { withHeadConfirm } from '../../lib/headMoves';
import { type ApiDirectoryRow, type ApiOrgLevel, type ApiOrgUnit, type LeadPreview, orgApi } from '../../lib/orgApi';
import { type OrgStructure, orgError, useOrgStructure } from '../../store/org';
import { managerForUnit, unitPathLabel, unitsBelow, unitTree } from '../../store/orgChart';
import { fold, foldIncludes } from '../../store/search';
import { useStore } from '../../store/store';
import { Confirm, Dropdown, Modal } from '../settings/parts';
import { Face, PersonSelect, useBackAsk } from './parts';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The CEO sits in the company node, never in a unit: the lead pickers leave them out (a CEO who leads a unit today stays shown). */
function withoutCeo<T extends { id: string }>(people: readonly T[], ceoId: string | null, keep: string | null = null): T[] {
  return people.filter((e) => e.id !== ceoId || e.id === keep);
}
/** "Ana Petrović, Marko Ilić and 3 others". */
function names(people: { fullName: string }[], max = 6): string {
  if (people.length <= max) return people.length <= 1 ? (people[0]?.fullName ?? '') : `${people.slice(0, -1).map((p) => p.fullName).join(', ')} and ${people.at(-1)!.fullName}`;
  return `${people.slice(0, max).map((p) => p.fullName).join(', ')} and ${plural(people.length - max, 'other')}`;
}

/** Units a unit of `level` may be inside: those of a higher level (smaller position). */
export function parentChoices(levels: readonly ApiOrgLevel[], units: readonly ApiOrgUnit[], levelId: string, except: ReadonlySet<string> = new Set()): ApiOrgUnit[] {
  const position = new Map(levels.map((l) => [l.id, l.position]));
  const own = position.get(levelId) ?? 0;
  const ordered = unitTree(units).map((t) => t.unit);
  return ordered.filter((u) => (position.get(u.levelId) ?? 99) < own && !except.has(u.id));
}

const COMPANY = '';
/** The parent field's choices: "Directly under the company", then the units by path. */
const parentOptions = (units: readonly ApiOrgUnit[], choices: readonly ApiOrgUnit[]) => [{ value: COMPANY, label: 'Directly under the company' }, ...choices.map((u) => ({ value: u.id, label: unitPathLabel(units, u.id) }))];

type Run = (action: (clearLeadRoles: boolean) => Promise<unknown>, done?: string) => Promise<boolean>;

/**
 * Runs a change from a sheet: asks in the glass "Change the lead?" when it moves a lead away, keeps the
 * sheet open with the API's message when refused. Render `asking` in the sheet.
 */
function useRun(onDone: () => void): { busy: boolean; problem: string | null; run: Run; asking: ReactNode } {
  const { flash, people } = useStore();
  const [ask, asking] = useBackAsk();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run: Run = async (action, done) => {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await withHeadConfirm(async (clear) => (await action(clear)) ?? true, (message) => ask({ title: 'Change the lead?', text: message, confirmLabel: 'Continue' }));
      if (answer === null) return false;
      people.refresh(0);
      if (done) flash(done);
      onDone();
      return true;
    } catch (err) {
      setProblem(orgError(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, run, asking };
}

/** Back and the pink button that saves; off until there is something to save, and while saving. */
function Actions({ busy, ok, label, onBack, onSave, testId }: { busy: boolean; ok: boolean; label: string; onBack: () => void; onSave: () => void; testId?: string }) {
  return (
    <div className="gs-sheet-actions">
      <button type="button" className="gs-btn" onClick={onBack}>
        Back
      </button>
      <button type="button" className="gs-btn primary" data-testid={testId} disabled={!ok || busy} onClick={onSave}>
        {label}
      </button>
    </div>
  );
}

const Problem = ({ text }: { text: string | null }) =>
  text ? (
    <span className="gs-error" role="alert" data-testid="org-dialog-error">
      {text}
    </span>
  ) : null;

/**
 * "New <level>" (Create, a unit's "Add <level> inside"): name, parent (a unit of a higher level, or
 * directly under the company) and lead. The lead joins the unit and reports to the nearest lead above, else the CEO.
 */
export function CreateUnitDialog({ level, parentId = null, onClose }: { level: ApiOrgLevel; parentId?: string | null; onClose: () => void }) {
  const { s } = useStore();
  const { data } = useOrgStructure(true);
  const [name, setName] = useState('');
  const [parent, setParent] = useState<string>(parentId ?? COMPANY);
  const [lead, setLead] = useState<string | null>(null);
  const { busy, problem, run, asking } = useRun(onClose);
  const parents = data ? parentChoices(data.levels, data.units, level.id) : [];
  const ok = name.trim().length > 0 && !!data;
  const noun = level.name.toLowerCase();
  const save = () =>
    void run(
      (clear) => orgApi.createUnit({ levelId: level.id, name: name.trim(), parentId: parent || null, leadEmployeeId: lead, ...(clear ? { clearLeadRoles: true } : {}) }),
      `${level.name} ${name.trim()} created`,
    );
  return (
    <Modal title={`New ${noun}`} desc="A unit of the organization. Its lead reports to the lead above it, else the CEO; people you put in it report to the lead." onClose={onClose} testId="unit-create-dialog">
      <label className="gs-label">
        Name
        <input className="gs-input" data-testid="unit-create-name" value={name} maxLength={100} autoFocus placeholder={`${level.name} name`} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && save()} />
      </label>
      <div className="gs-label">
        Inside
        <Dropdown value={parent} options={parentOptions(data?.units ?? [], parents)} onChange={setParent} label="Inside" width="100%" testId="unit-create-parent" />
      </div>
      <div className="gs-label">
        Lead
        <PersonSelect people={withoutCeo(data?.employees ?? [], s.workspace.ceoEmployeeId)} value={lead} onChange={setLead} none="No lead" placeholder="No lead" label="Lead" testId="unit-create-lead" />
      </div>
      <Problem text={problem} />
      <Actions busy={busy} ok={ok} label={`Create ${noun}`} onBack={onClose} onSave={save} testId="unit-create-save" />
      {asking}
    </Modal>
  );
}

/** What an Admin does with a unit on the chart. */
export type UnitAction =
  | { kind: 'create'; level: ApiOrgLevel; parentId: string | null }
  | { kind: 'lead'; unit: ApiOrgUnit }
  | { kind: 'rename'; unit: ApiOrgUnit }
  | { kind: 'move'; unit: ApiOrgUnit }
  | { kind: 'delete'; unit: ApiOrgUnit }
  | { kind: 'addPeople'; unit: ApiOrgUnit };

/** The sheet for `action`. */
export function UnitDialog({ action, data, onClose }: { action: UnitAction; data: OrgStructure; onClose: () => void }) {
  switch (action.kind) {
    case 'create':
      return <CreateUnitDialog level={action.level} parentId={action.parentId} onClose={onClose} />;
    case 'lead':
      return <LeadDialog unit={action.unit} data={data} onClose={onClose} />;
    case 'rename':
      return <RenameUnit unit={action.unit} onClose={onClose} />;
    case 'move':
      return <MoveUnit unit={action.unit} data={data} onClose={onClose} />;
    case 'delete':
      return <DeleteUnit unit={action.unit} onClose={onClose} />;
    case 'addPeople':
      return <AddPeople unit={action.unit} data={data} onClose={onClose} />;
  }
}

function RenameUnit({ unit, onClose }: { unit: ApiOrgUnit; onClose: () => void }) {
  const [name, setName] = useState(unit.name);
  const { busy, problem, run, asking } = useRun(onClose);
  const ok = !!name.trim() && name.trim() !== unit.name;
  const save = () => void run(() => orgApi.updateUnit(unit.id, { name: name.trim() }), `Renamed to ${name.trim()}`);
  return (
    <Modal title={`Rename ${unit.name}`} desc="The new name shows everywhere the unit is used." onClose={onClose} testId="unit-rename-dialog">
      <label className="gs-label">
        Name
        <input className="gs-input" data-testid="unit-rename-name" value={name} maxLength={100} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && save()} />
      </label>
      <Problem text={problem} />
      <Actions busy={busy} ok={ok} label="Save" onBack={onClose} onSave={save} testId="unit-rename-save" />
      {asking}
    </Modal>
  );
}

/**
 * Change the lead. The preview says what the org rules will do: who the lead reports to, who will
 * report to the lead (members who had no manager or reported to the previous lead), who keeps their
 * manager because of a loop, and the unit the person stops leading.
 */
function LeadDialog({ unit, data, onClose }: { unit: ApiOrgUnit; data: OrgStructure; onClose: () => void }) {
  const { s } = useStore();
  const [lead, setLead] = useState<string | null>(unit.leadEmployeeId);
  const [preview, setPreview] = useState<(LeadPreview & { lead: string }) | null>(null);
  const { busy, problem, run, asking } = useRun(onClose);
  useEffect(() => {
    if (!lead || lead === unit.leadEmployeeId) return;
    let alive = true;
    orgApi.leadPreview(unit.id, lead).then(
      (p) => alive && setPreview({ lead, ...p }),
      () => alive && setPreview({ lead, managerId: null, managerName: null, members: [], loops: [], leavesUnit: null }),
    );
    return () => {
      alive = false;
    };
  }, [unit.id, unit.leadEmployeeId, lead]);
  const leadName = data.employees.find((e) => e.id === lead)?.fullName ?? '';
  const changed = lead !== unit.leadEmployeeId;
  const shown = lead && preview?.lead === lead ? preview : null;
  const ready = changed && (!lead || !!shown);
  const save = () => void run((clear) => orgApi.updateUnit(unit.id, { leadEmployeeId: lead, ...(clear ? { clearLeadRoles: true } : {}) }), lead ? `${leadName} leads ${unit.name}` : `${unit.name} has no lead`);
  return (
    <Modal title={`Lead of ${unit.name}`} desc="The lead joins the unit and is shown on top of it on the chart." onClose={onClose} testId="unit-lead-dialog">
      <div className="gs-label">
        Lead
        <PersonSelect people={withoutCeo(data.employees, s.workspace.ceoEmployeeId, unit.leadEmployeeId)} value={lead} onChange={setLead} none="No lead" placeholder="No lead" label="Lead" testId="unit-lead" />
      </div>
      {changed && shown && (
        <div className="emo-note" data-testid="unit-lead-preview">
          <span>{shown.managerName ? `${leadName} will report to ${shown.managerName}.` : `${leadName} keeps their manager.`}</span>
          {shown.members.length > 0 && (
            <span>
              {names(shown.members)} will report to {leadName}.
            </span>
          )}
          {shown.loops.map((l) => (
            <span key={l.id}>
              {l.fullName} keeps their manager: {l.message.replace(/^This would create/, 'reporting to the lead would create')}.
            </span>
          ))}
          {shown.leavesUnit && (
            <span>
              {leadName} stops leading {shown.leavesUnit.name}.
            </span>
          )}
        </div>
      )}
      <Problem text={problem} />
      <Actions busy={busy} ok={ready} label="Save" onBack={onClose} onSave={save} testId="unit-lead-save" />
      {asking}
    </Modal>
  );
}

/** Move a unit under another one (of a higher level), or directly under the company. Its people move with it. */
function MoveUnit({ unit, data, onClose }: { unit: ApiOrgUnit; data: OrgStructure; onClose: () => void }) {
  const choices = parentChoices(data.levels, data.units, unit.levelId, unitsBelow(data.units, unit.id));
  const [to, setTo] = useState<string>(unit.parentId ?? COMPANY);
  const { busy, problem, run, asking } = useRun(onClose);
  const target = to ? unitPathLabel(data.units, to) : 'directly under the company';
  return (
    <Modal title={`Move ${unit.name}`} desc="The unit moves with its people and the units inside it. Its lead reports to the lead above the new place." onClose={onClose} testId="unit-move-dialog">
      <div className="gs-label">
        Inside
        <Dropdown value={to} options={parentOptions(data.units, choices)} onChange={setTo} label="Inside" width="100%" testId="unit-move-parent" />
      </div>
      <Problem text={problem} />
      <Actions busy={busy} ok={(to || null) !== unit.parentId} label="Move" onBack={onClose} onSave={() => void run(() => orgApi.updateUnit(unit.id, { parentId: to || null }), `${unit.name} moved ${to ? 'to ' + target : target}`)} testId="unit-move-save" />
      {asking}
    </Modal>
  );
}

/** Delete a unit: refused while units are inside it or something uses it; its members keep their managers. */
function DeleteUnit({ unit, onClose }: { unit: ApiOrgUnit; onClose: () => void }) {
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof orgApi.unitUsage>> | null>(null);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const { busy, problem, run, asking } = useRun(onClose);
  useEffect(() => {
    orgApi.unitUsage(unit.id).then(setUsage, (err) => setLoadProblem(orgError(err)));
  }, [unit.id]);
  const blocked = !!usage && (usage.units.length > 0 || usage.usedBy.length > 0);
  let text = 'Checking what is in it.';
  if (usage?.units.length) text = `${unit.name} has ${plural(usage.units.length, 'unit')} inside (${names(usage.units.map((t) => ({ fullName: t.name })))}). Move or delete them first.`;
  else if (usage?.usedBy.length) text = `${unit.name} is used by ${usage.usedBy.join(', ')}, so it can't be deleted.`;
  else if (usage) text = usage.members.length ? `Its ${plural(usage.members.length, 'member')} will have no team and keep their managers: ${names(usage.members)}.` : 'Nobody is in it.';
  return (
    <>
      <Confirm
        title={blocked ? `${unit.name} can't be deleted` : `Delete ${unit.name}?`}
        text={
          <>
            {loadProblem ?? text}
            {problem && (
              <>
                <br />
                <Problem text={problem} />
              </>
            )}
          </>
        }
        confirmLabel="Delete unit"
        cancelLabel="Back"
        blocked={!usage || blocked || busy}
        testId="unit-delete-dialog"
        onCancel={onClose}
        onConfirm={() => void run(() => orgApi.deleteUnit(unit.id), `${unit.name} deleted`)}
      />
      {asking}
    </>
  );
}

/** "[job title], [team]", or "[job title], no team". */
function candidateSub(e: ApiDirectoryRow): string {
  if (!e.jobTitle) return e.unitName ?? 'No team';
  return `${e.jobTitle}, ${e.unitName ?? 'no team'}`;
}

/**
 * "Add people" (board HRM-Org-Add): a search and ticked rows of active employees. Each gets the unit's
 * lead as manager (else the nearest lead above, else the CEO), as the sheet says; people in another team move from it.
 */
function AddPeople({ unit, data, onClose }: { unit: ApiOrgUnit; data: OrgStructure; onClose: () => void }) {
  const { s } = useStore();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const { busy, problem, run, asking } = useRun(onClose);
  const ceoId = s.workspace.ceoEmployeeId;
  const candidates = useMemo(() => {
    const q = fold(search.trim());
    // The CEO sits in the company node, never in a team.
    return data.employees.filter((e) => e.unitId !== unit.id && e.id !== unit.leadEmployeeId && e.id !== ceoId && (!q || foldIncludes(`${e.fullName} ${e.jobTitle ?? ''} ${e.unitName ?? ''}`, q)));
  }, [data.employees, search, unit.id, unit.leadEmployeeId, ceoId]);
  const togglePick = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((p) => p !== id) : [...x, id]));
  const level = data.levels.find((l) => l.id === unit.levelId);
  const lead = unit.leadEmployeeId ? data.employees.find((e) => e.id === unit.leadEmployeeId) : undefined;
  const managerId = managerForUnit(data.units, unit.id, '', ceoId);
  const managerName = data.employees.find((e) => e.id === managerId)?.fullName;
  const desc = lead
    ? `Each gets the ${(level?.name ?? 'unit').toLowerCase()}'s lead, ${lead.fullName}, as manager. People in another team move from it.`
    : managerName
      ? `They will report to ${managerName}.`
      : 'Their managers stay as they are: the unit has no lead above it and there is no CEO.';
  const n = picked.length;
  return (
    <Modal title={`Add people to ${unit.name}`} desc={desc} onClose={onClose} testId="unit-add-dialog">
      <input className="gs-input" placeholder="Search people" aria-label="Search people" data-testid="unit-add-search" value={search} autoFocus onChange={(e) => setSearch(e.target.value)} />
      <div className="emo-cands" role="group" aria-label="People">
        {candidates.length === 0 && <span className="emo-cands-empty">{search.trim() ? 'Nobody matches.' : 'Everybody is here already.'}</span>}
        {candidates.slice(0, 200).map((e) => {
          const on = picked.includes(e.id);
          return (
            <label key={e.id} className={'emo-cand' + (on ? ' on' : '')} data-testid="unit-add-candidate" data-employee={e.id}>
              <input type="checkbox" checked={on} onChange={() => togglePick(e.id)} />
              <Face e={e} small />
              <span className="emo-pcard-text">
                <b>{e.fullName}</b>
                <span>{candidateSub(e)}</span>
              </span>
            </label>
          );
        })}
      </div>
      <Problem text={problem} />
      <Actions
        busy={busy}
        ok={n > 0}
        label={n ? `Add ${plural(n, 'person', 'people')}` : 'Add people'}
        onBack={onClose}
        onSave={() => void run((clear) => orgApi.assign({ unitId: unit.id, employeeIds: picked, ...(clear ? { clearLeadRoles: true } : {}) }), `${plural(n, 'person', 'people')} added to ${unit.name}`)}
        testId="unit-add-save"
      />
      {asking}
    </Modal>
  );
}
