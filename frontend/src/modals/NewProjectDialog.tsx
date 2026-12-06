import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DateRangePicker } from '../components/DateRangePicker';
import { CompanyPick } from '../components/MeetingPickers';
import { paths } from '../lib/paths';
import { projectsApi } from '../lib/projectsApi';
import { Dropdown, Modal, Switch } from '../screens/settings/parts';
import { projectError, useProjectTypes } from '../store/projects';
import { companyLabels, companyRecords, memberLabels, todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { useTerms } from '../store/terms';

const req = (
  <span className="gs-req" aria-hidden="true">
    *
  </span>
);

/**
 * New project (CD-234, CD-275; the glass sheet since CD-564, board P-New). Opened with `s.newProject`:
 * - from a won opportunity ("Create project", the Projects hint): "New project from opportunity",
 *   the opportunity and its company fixed, the name starting as its title, no code or dates;
 * - from a company page ("+ Project"): the company fixed;
 * - from the Projects board or the "+" menu: pick the company.
 * The opportunity list has the company's won opportunities first, then open ones ("[title], Won",
 * "[title], Open"); lost ones aren't offered. Nothing is created until Create project, which says
 * on hover what is missing. Its primary button is the colour of the module it opens in (blue in
 * Projects, through `body.pj-mod`; green on a CRM page).
 */
export function NewProjectDialog() {
  const { s, set, session, flash } = useStore();
  const terms = useTerms();
  const navigate = useNavigate();
  const seed = s.newProject ?? {};
  const fromDeal = seed.dealId ? s.leads.find((l) => l.id === seed.dealId) : undefined;
  const { data: types, error } = useProjectTypes();
  const records = useMemo(() => companyRecords(s), [s]);
  const companies = useMemo(() => {
    const labels = companyLabels(records);
    return records.map((c) => ({ id: c.id, label: labels.get(c.id) ?? c.name, pib: c.pib })).sort((a, b) => a.label.localeCompare(b.label));
  }, [records]);

  const [companyId, setCompanyId] = useState(fromDeal?.companyId ?? seed.companyId ?? '');
  const [dealId, setDealId] = useState(fromDeal?.id ?? '');
  const [name, setName] = useState(fromDeal ? fromDeal.title || fromDeal.company : '');
  const [typeId, setTypeId] = useState('');
  const [leadUserId, setLeadUserId] = useState(session.userId);
  const [code, setCode] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [saving, setSaving] = useState(false);
  // "Add starter tasks from the products" (CD-263): off unless asked for.
  const [starterTasks, setStarterTasks] = useState(false);
  const close = () => set({ newProject: null });

  const type = types?.find((t) => t.id === typeId) ?? types?.[0];
  const leads = [...memberLabels(s)].map(([value, label]) => ({ value, label }));
  const companyDeals = s.leads
    .filter((l) => l.companyId === companyId && l.outcome !== 'lost')
    .sort((a, b) => Number(b.outcome === 'won') - Number(a.outcome === 'won') || (a.title || '').localeCompare(b.title || ''));
  const dealName = fromDeal ? fromDeal.title || fromDeal.company : '';
  const blocked =
    fromDeal && !fromDeal.companyId
      ? `Add a company to the opportunity first: ${terms.aProject} always belongs to a company.`
      : !companyId
        ? `Pick the company the ${terms.project} is for.`
        : !name.trim()
          ? `Give the ${terms.project} a name.`
          : startDate && endDate && endDate < startDate
            ? "The end date can't be before the start date."
            : null;

  const create = async () => {
    if (blocked || !type || saving) return;
    setSaving(true);
    try {
      const project = await projectsApi.createProject({
        name: name.trim(),
        projectTypeId: type.id,
        companyId,
        dealId: dealId || null,
        leadUserId,
        code: code.trim() || null,
        startDate: startDate || null,
        endDate: endDate || null,
        ...(dealId && starterTasks ? { starterTasks: true } : {}),
      });
      flash(fromDeal ? `${terms.Project} created from ${dealName}` : `${terms.Project} ${project.name} created`);
      close();
      navigate(paths.project(project.id));
    } catch (err) {
      flash(projectError(err), 7000, true);
      setSaving(false);
    }
  };

  const company = companies.find((c) => c.id === companyId);
  const month = todayIso(s.workspace.timezone).slice(0, 7);
  return (
    <Modal
      title={fromDeal ? `New ${terms.project} from opportunity` : `New ${terms.project}`}
      desc={fromDeal ? `The company, contact, emails and files from the opportunity are linked to the ${terms.project}.` : `${terms.AProject} for one of your companies, optionally linked to the opportunity it came from. Nothing is created until Create ${terms.project}.`}
      onClose={close}
      wide
      testId="new-project-dialog"
    >
      {fromDeal ? (
        <div className="gs-glass np-summary" data-testid="project-deal-summary">
          {[fromDeal.company, dealName, fromDeal.value].filter(Boolean).join(', ')}
        </div>
      ) : (
        <div className="np-row two">
          <div className="gs-label">
            <span>Company{req}</span>
            {seed.companyId ? (
              <input className="gs-input" value={company?.label ?? ''} disabled data-testid="project-company-fixed" aria-label="Company" />
            ) : (
              <CompanyPick
                testId="project-company"
                value={companyId}
                label={company?.label ?? 'Pick a company'}
                placeholder={!company}
                companies={companies}
                invalid={false}
                onPick={(id) => {
                  setCompanyId(id);
                  setDealId('');
                }}
              />
            )}
          </div>
          <div className="gs-label">
            <span>Opportunity</span>
            <Dropdown
              label="Opportunity"
              value={dealId}
              width="100%"
              disabled={!companyId}
              testId="project-deal"
              options={[{ value: '', label: 'No opportunity' }, ...companyDeals.map((l) => ({ value: l.id, label: `${l.title || l.company}, ${l.outcome === 'won' ? 'Won' : 'Open'}` }))]}
              onChange={(id) => {
                setDealId(id);
                const d = s.leads.find((l) => l.id === id);
                if (d && !name.trim()) setName(d.title || d.company);
              }}
            />
          </div>
        </div>
      )}
      <label className="gs-label">
        <span>
          {terms.Project} name{req}
        </span>
        <input className="gs-input" data-testid="project-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="e.g. Service 2026" />
      </label>
      <div className="np-row two">
        <div className="gs-label">
          <span>{terms.Project} type</span>
          <Dropdown label={`${terms.Project} type`} value={type?.id ?? ''} width="100%" disabled={!types} testId="project-type" options={(types ?? []).map((t) => ({ value: t.id, label: t.name }))} onChange={setTypeId} />
        </div>
        <div className="gs-label">
          <span>{terms.Project} lead</span>
          <Dropdown label={`${terms.Project} lead`} value={leadUserId} width="100%" testId="project-lead" options={leads} onChange={setLeadUserId} />
        </div>
      </div>
      {!fromDeal && (
        <div className="np-row three">
          <label className="gs-label">
            <span>Code</span>
            <input className="gs-input" data-testid="project-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} placeholder="Optional" />
          </label>
          <div className="gs-label">
            <span>Start</span>
            <DateRangePicker glass single label="Start" value={startDate ? { from: startDate, to: startDate } : null} month={(startDate || month).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setStartDate(r.from)} onClear={() => setStartDate('')} testId="project-start" />
          </div>
          <div className="gs-label">
            <span>End</span>
            <DateRangePicker glass single label="End" value={endDate ? { from: endDate, to: endDate } : null} month={(endDate || startDate || month).slice(0, 7)} placeholder="dd.mm.yyyy" onChange={(r) => setEndDate(r.from)} onClear={() => setEndDate('')} testId="project-end" />
          </div>
        </div>
      )}
      <div className="gs-label">
        <span>Stages</span>
        <span className="np-stages" data-testid="project-stages">
          {error ? `Couldn't load ${terms.project} types: ${error}` : type ? type.stages.map((st) => st.name).join(' → ') : 'Loading'}
        </span>
      </div>
      {dealId && (
        <div className="np-starter" data-testid="starter-tasks">
          <Switch on={starterTasks} onChange={setStarterTasks} label={`Add starter ${terms.tasks} from the products`} testId="starter-tasks-switch" />
          <span className="np-starter-text">
            <b>Add starter {terms.tasks} from the products</b>
            <span className="gs-sub">{s.dealLines[dealId]?.length === 0 ? 'The opportunity has no products yet.' : `${terms.ATask} per product of the opportunity, at the first stage. Products sold in hours set the estimate.`}</span>
          </span>
        </div>
      )}
      {fromDeal && !fromDeal.companyId && (
        <span className="gs-error" role="alert">
          {blocked}
        </span>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={close}>
          Cancel
        </button>
        {/* A disabled button shows no tooltip in every browser: the reason sits on its wrapper. */}
        <span title={blocked ?? undefined} data-testid="create-project-reason">
          <button type="button" className="gs-btn primary" disabled={!!blocked || !type || saving} data-testid="create-project-submit" onClick={() => void create()}>
            {saving ? 'Creating…' : `Create ${terms.project}`}
          </button>
        </span>
      </div>
    </Modal>
  );
}
