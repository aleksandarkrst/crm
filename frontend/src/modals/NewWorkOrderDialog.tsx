import { useEffect, useMemo, useState } from 'react';
import { DateRangePicker } from '../components/DateRangePicker';
import { CompanyPick, TimePick } from '../components/MeetingPickers';
import { orgApi, type ApiDirectoryRow } from '../lib/orgApi';
import { durationError, WORK_ORDER_TYPE_LABEL, type WorkOrderPriority, type WorkOrderType, workOrderId, workOrdersApi } from '../lib/workOrdersApi';
import { Dropdown, Modal, RemoveX } from '../screens/settings/parts';
import { projectError, useProjects } from '../store/projects';
import { companyLabels, companyRecords, initialsOf, todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { useTerms } from '../store/terms';
import { scheduleProblem } from '../store/workOrderBoard';

const req = (
  <span className="gs-req" aria-hidden="true">
    *
  </span>
);
/** The start times offered, every quarter hour; any typed time is taken too. */
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

/**
 * New work order (CD-265; the glass sheet since CD-568, board W-New). Opened with `s.newWorkOrder`: from
 * a project's plan the project (and its company) is fixed, from a company page the company is picked
 * to start with. Technicians: only people with the Service or Both work type (CD-268); leave them empty
 * to schedule later. With technicians, a date and a start it is Scheduled (the API decides). The first
 * technician picked is the lead.
 */
export function NewWorkOrderDialog() {
  const { s, set, flash } = useStore();
  const terms = useTerms();
  const seed = s.newWorkOrder ?? {};
  const { data: projects } = useProjects();
  const records = useMemo(() => companyRecords(s), [s]);
  const companies = useMemo(() => {
    const labels = companyLabels(records);
    return records.map((c) => ({ id: c.id, label: labels.get(c.id) ?? c.name, pib: c.pib })).sort((a, b) => a.label.localeCompare(b.label));
  }, [records]);
  const seedProject = seed.projectId ? projects?.find((p) => p.id === seed.projectId) : undefined;

  const [title, setTitle] = useState('');
  const [companyId, setCompanyId] = useState(seed.companyId ?? '');
  const [projectId, setProjectId] = useState(seed.projectId ?? '');
  const [type, setType] = useState<WorkOrderType>('repair');
  const [priority, setPriority] = useState<WorkOrderPriority>('normal');
  const [duration, setDuration] = useState('2');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [people, setPeople] = useState<ApiDirectoryRow[] | null>(null);
  const [saving, setSaving] = useState(false);
  const close = () => set({ newWorkOrder: null });

  useEffect(() => {
    orgApi
      .directory()
      // Work orders go to service staff (CD-268): Service and Both.
      .then((rows) => setPeople(rows.filter((r) => r.status !== 'inactive' && r.workType !== 'office')))
      .catch(() => setPeople([]));
  }, []);
  // A project fixes the company.
  const company = seedProject?.companyId ?? companyId;
  const companyLabel = companies.find((c) => c.id === company)?.label;
  const projectsOfCompany = (projects ?? []).filter((p) => p.companyId === company && p.status === 'open');

  const durationNumber = Number(duration);
  const timeError = scheduleProblem(date, start);
  const blocked = !title.trim() ? 'Give the work order a title.' : !company ? 'Pick the company.' : (durationError(durationNumber) ?? timeError);
  const month = todayIso(s.workspace.timezone).slice(0, 7);

  const create = async () => {
    if (blocked || saving) return;
    setSaving(true);
    try {
      const order = await workOrdersApi.create({
        title: title.trim(),
        companyId: company,
        projectId: projectId || null,
        type,
        priority,
        technicianIds: picked,
        scheduledDate: date || null,
        scheduledStart: start || null,
        durationHours: durationNumber,
      });
      flash(`${workOrderId(order)} ${order.title} added`);
      close();
    } catch (err) {
      flash(projectError(err), 7000, true);
      setSaving(false);
    }
  };

  return (
    <Modal title="New work order" desc={`Service work for a company: installation, repair, maintenance or an inspection. From ${terms.aProject}'s plan, the ${terms.project} and its company are fixed.`} onClose={close} wide testId="new-work-order-dialog">
      <label className="gs-label">
        <span>Title{req}</span>
        <input className="gs-input" autoFocus data-testid="work-order-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="For example: Replace the compressor" />
      </label>
      <div className="np-row two">
        <div className="gs-label">
          <span>Company{req}</span>
          {seedProject ? (
            <input className="gs-input" value={seedProject.companyName} disabled aria-label="Company" data-testid="work-order-company-fixed" />
          ) : (
            <CompanyPick
              testId="work-order-company"
              value={companyId}
              label={companyLabel ?? 'Pick a company'}
              placeholder={!companyLabel}
              companies={companies}
              invalid={false}
              onPick={(id) => {
                setCompanyId(id);
                setProjectId('');
              }}
            />
          )}
        </div>
        <div className="gs-label">
          <span>{terms.Project}</span>
          {seedProject ? (
            <input className="gs-input" value={`${seedProject.name}, ${seedProject.companyName}`} disabled aria-label={terms.Project} data-testid="work-order-project" />
          ) : (
            <Dropdown label={terms.Project} value={projectId} width="100%" disabled={!company} testId="work-order-project" options={[{ value: '', label: `No ${terms.project}` }, ...projectsOfCompany.map((p) => ({ value: p.id, label: p.name }))]} onChange={setProjectId} />
          )}
        </div>
        <div className="gs-label">
          <span>Type</span>
          <Dropdown label="Type" value={type} width="100%" testId="work-order-type" options={(Object.keys(WORK_ORDER_TYPE_LABEL) as WorkOrderType[]).map((t) => ({ value: t, label: WORK_ORDER_TYPE_LABEL[t] }))} onChange={setType} />
        </div>
        <div className="gs-label">
          <span>Priority</span>
          <Dropdown
            label="Priority"
            value={priority}
            width="100%"
            testId="work-order-priority"
            options={[
              { value: 'normal', label: 'Normal' },
              { value: 'urgent', label: 'Urgent' },
            ]}
            onChange={setPriority}
          />
        </div>
        <label className="gs-label">
          <span>Duration, h</span>
          <input className="gs-input" type="number" min={0.25} step={0.25} data-testid="work-order-duration" aria-invalid={!!durationError(durationNumber)} value={duration} onChange={(e) => setDuration(e.target.value)} />
          {durationError(durationNumber) && <span className="gs-error">{durationError(durationNumber)}</span>}
        </label>
        <div className="gs-label">
          <span>Date and start</span>
          <span className="np-when">
            <DateRangePicker glass single label="Date" value={date ? { from: date, to: date } : null} month={(date || month).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setDate(r.from)} onClear={() => setDate('')} testId="work-order-date" />
            <span className="np-start">
              <TimePick label="Start" testId="work-order-start" value={start} options={QUARTERS.map((t) => ({ time: t, at: 0 }))} typed={(t) => ({ time: t, at: 0 })} onPick={(o) => setStart(o.time)} />
              {start && <RemoveX label="Clear the start" onClick={() => setStart('')} />}
            </span>
          </span>
        </div>
      </div>
      {timeError && <span className="gs-error">{timeError}</span>}
      <div className="gs-label">
        <span>Technicians{picked.length ? `, ${picked.length}` : ''}</span>
        <div className="gs-glass pj-pick-list np-techs" data-testid="technician-list">
          {!people ? (
            <div className="cp-empty">Loading people</div>
          ) : people.length === 0 ? (
            <div className="cp-empty">No one has the Service or Both work type yet. Set it in Workspace settings → Projects.</div>
          ) : (
            people.map((p) => (
              <label key={p.id} data-employee={p.id} className={'pj-pick' + (picked.includes(p.id) ? ' on' : '')}>
                <input type="checkbox" className="pj-check" checked={picked.includes(p.id)} onChange={() => setPicked((cur) => (cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id]))} />
                <span className="gs-face pj-face" aria-hidden="true">
                  {initialsOf(p.fullName)}
                </span>
                <span className="cp-contact-text">
                  <b>{p.fullName}</b>
                  <span className="cp-sub">{[p.jobTitle, p.unitName].filter(Boolean).join(', ')}</span>
                </span>
                {picked[0] === p.id && picked.length > 1 && <span className="gs-badge blue">Lead</span>}
              </label>
            ))
          )}
        </div>
        <span className="gs-sub">Only people with the Service or Both work type are listed. Leave the technicians empty to schedule it later. The first one picked leads.</span>
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        {/* A disabled button shows no tooltip in every browser: the reason sits on its wrapper. */}
        <span title={blocked ?? undefined}>
          <button type="button" className="gs-btn primary" disabled={!!blocked || saving} data-testid="create-work-order-submit" onClick={() => void create()}>
            {saving ? 'Adding…' : 'Add work order'}
          </button>
        </span>
      </div>
    </Modal>
  );
}
