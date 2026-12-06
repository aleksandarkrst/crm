import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChangeHistory } from '../components/ChangeHistory';
import { CompanyContactDialog } from '../components/CompanyContactDialog';
import { GlassMenu, type GlassMenuItem } from '../components/GlassMenu';
import { DateRangePicker } from '../components/DateRangePicker';
import { RecordTabs } from '../components/GlassRecord';
import { Icon } from '../components/icons';
import { Screen } from '../components/Layout';
import { TimePick } from '../components/MeetingPickers';
import { mapsUrl } from '../lib/maps';
import { paths } from '../lib/paths';
import {
  type ApiWorkOrder,
  durationError,
  durationText,
  WORK_ORDER_PLACE_LABEL,
  WORK_ORDER_STATUSES,
  WORK_ORDER_TYPE_LABEL,
  type WorkOrderPatch,
  type WorkOrderPlace,
  type WorkOrderStatus,
  type WorkOrderType,
  workOrderId,
  workOrdersApi,
  workOrderStatusLabel,
} from '../lib/workOrdersApi';
import { projectError, useProject, useProjects } from '../store/projects';
import { companyContacts, curOf, EMPTY, initialsOf, todayIso as todayInZone } from '../store/selectors';
import { useStore } from '../store/store';
import type { Person } from '../store/types';
import { useWorkOrderTime } from '../store/timesheet';
import { useTerms } from '../store/terms';
import { completedNotice, createdText, customerOf, dotDate } from '../store/workOrderBoard';
import { useWorkOrder, useWorkOrderChecklist } from '../store/workOrders';
import { NumberField, TextField } from './project/fields';
import { Confirm, Dropdown, Modal, RemoveX } from './settings/parts';
import { PeoplePicker } from './task/parts';
import { ChecklistCard } from './task/TaskNotes';
import { TimeCard } from './timesheet/TimeCard';
import { HoldDialog } from './WorkOrders';

/** The start times offered, every quarter hour; any typed time is taken too. */
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);
const TABS = [
  { key: 'job', label: 'Job' },
  { key: 'schedule', label: 'Schedule' },
  { key: 'report', label: 'Report and sign-off' },
  { key: 'time', label: 'Time' },
  { key: 'activity', label: 'Activity' },
] as const;
type Tab = (typeof TABS)[number]['key'];
const tabOf = (p: string | null): Tab => (TABS.some((t) => t.key === p) ? (p as Tab) : 'job');

/**
 * A work order's page (CD-266; the glass page since CD-569, boards W-Order, W-Order-Schedule,
 * W-Order-Report, W-Order-Time, W-Order-History, W-Hold, W-AddTech), laid out as the Project page:
 * - "Work orders / WO-1044", the title (inline) with no meta line under it; Mark completed
 *   (or Reopen) and the ⋯ glass menu with Delete (Aleksandar's local check, 6 Dec);
 * - the status bar, whose On hold step opens Put on hold, with the On hold box or the Completed notice;
 * - the tabs (kept in `?tab=`, Job by default): Job (the job and the checklist), Schedule (technicians,
 *   the first one leads, with no control to change it; date, start, duration), Report and sign-off, Time, Activity;
 * - on the right Details, the Project card and the Site contact (a contact of the company, picked in a glass
 *   menu, and the site address in a field with Map beside it).
 * Whoever can change the order (owners, admins, the project lead, its technicians, its creator) edits
 * it; everyone else reads it. A Completed order is locked until it is reopened (CD-148).
 */
export function WorkOrder() {
  const { id = '' } = useParams();
  const store = useStore();
  const { s, flash } = store;
  const navigate = useNavigate();
  const terms = useTerms();
  const { data: order, error, set } = useWorkOrder(id);
  const { data: project } = useProject(order?.projectId ?? undefined);
  const { data: projects } = useProjects();
  const checklist = useWorkOrderChecklist(id);
  const time = useWorkOrderTime(id);
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get('tab'));
  const setTab = (next: Tab) => setParams(next === 'job' ? {} : { tab: next }, { replace: true });
  const [holding, setHolding] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // New contact at the order's company, from a picker: it comes back picked as the site contact or the customer.
  const [newContactFor, setNewContactFor] = useState<'site' | 'customer' | null>(null);
  // While a new site is saving, no link to the old one over it (CD-516).
  const [siteSaving, setSiteSaving] = useState(false);

  if (!order) {
    return (
      <Screen title="Work orders" parent={{ label: 'Work orders', to: paths.workOrders }}>
        <section className="gs-glass cl-card">
          <div className="cl-empty">{error ? `Couldn't load this work order: ${error}` : 'Loading the work order'}</div>
        </section>
      </Screen>
    );
  }

  // CD-148: a Completed order is locked until it is reopened; the status has its own rule.
  const canEdit = order.canChange && !order.locked;
  const siteUrl = mapsUrl(order.location);
  const canSetStatus = order.canSetStatus;
  const ref = workOrderId(order);
  const today = todayInZone(s.workspace.timezone);
  const save = async (patch: WorkOrderPatch, message?: (w: ApiWorkOrder) => string): Promise<boolean> => {
    try {
      const saved = await workOrdersApi.update(order.id, patch);
      set(saved);
      if (message) flash(message(saved));
      return true;
    } catch (err) {
      flash(projectError(err), 7000, true);
      return false;
    }
  };
  const setStatus = (status: WorkOrderStatus) => {
    if (status === order.status) return;
    if (status === 'on_hold') return setHolding(true);
    void save({ status }, (w) => (status === 'completed' ? `${workOrderId(w)} completed` : `${workOrderId(w)} moved to ${workOrderStatusLabel(w.status)}`));
  };
  // The lead first (the API keeps the first technician as the lead).
  const technicians = [...order.technicians].sort((a, b) => Number(b.isLead) - Number(a.isLead));
  const technicianIds = technicians.map((t) => t.employeeId);
  const remove = async () => {
    setDeleting(false);
    try {
      await workOrdersApi.remove(order.id);
      flash(`${ref} deleted`);
      navigate(paths.workOrders);
    } catch (err) {
      flash(projectError(err), 7000, true);
    }
  };
  const companyProjects = (projects ?? []).filter((p) => p.companyId === order.companyId && (p.status === 'open' || p.id === order.projectId));
  const at = WORK_ORDER_STATUSES.findIndex((x) => x.id === order.status);
  const contacts = companyContacts(s, order.companyId).filter((p) => !!p.contactId);
  // The end of a contact picker: why it is empty when it is (round 4), then New contact.
  const newContactItems = (kind: 'site' | 'customer'): GlassMenuItem[] => [
    ...(contacts.length ? [] : [{ label: `${order.companyName} has no contacts yet.`, disabled: true, divider: kind === 'site', onClick: () => undefined, testId: 'no-contacts' }]),
    { label: 'New contact', divider: contacts.length > 0, onClick: () => setNewContactFor(kind), testId: `${kind === 'site' ? 'site-contact' : 'customer'}-new` },
  ];

  return (
    <Screen title="Work orders" parent={{ label: 'Work orders', to: paths.workOrders }}>
      <div className="cp op pj-page pj-wopage" data-testid="work-order-page">
        <nav aria-label="Breadcrumb" className="cp-crumb">
          <Link to={paths.workOrders}>Work orders</Link>
          <span aria-hidden="true">/</span>
          <span className="cp-crumb-here">{ref}</span>
        </nav>

        <header className="cp-head">
          <div className="cp-title">
            {/* No meta line under the title (Aleksandar's local check, round 2, 6 Dec): the status bar shows the status, Details the priority. */}
            <TitleField value={order.title} disabled={!canEdit} onSave={(title) => save({ title })} />
          </div>
          <span className="cp-actions op-actions">
            {canSetStatus &&
              (order.status === 'completed' ? (
                <button type="button" className="gs-btn" data-testid="reopen-work-order" onClick={() => setStatus('in_progress')}>
                  Reopen
                </button>
              ) : (
                <button type="button" className="gs-btn primary" data-testid="complete-work-order" onClick={() => setStatus('completed')}>
                  <Icon name="check" size={13} />
                  Mark completed
                </button>
              ))}
            {order.canDelete && <GlassMenu label="More actions" testId="work-order-menu" items={[{ label: 'Delete work order', danger: true, onClick: () => setDeleting(true), testId: 'delete-work-order' }]} />}
          </span>
        </header>

        <section className="gs-glass cp-card op-stagecard pj-wocard" aria-label="Status">
          <ol className="op-stages" data-testid="work-order-status-bar" aria-label="Status">
            {WORK_ORDER_STATUSES.map((st, i) => (
              <li key={st.id}>
                <button
                  type="button"
                  className={'op-stg ' + (i === at ? 'current' : i < at ? 'done' : '')}
                  title={i === at ? `${st.label} (current status)` : `Move to ${st.label}`}
                  aria-current={i === at ? 'step' : undefined}
                  disabled={i === at || !canSetStatus}
                  onClick={() => setStatus(st.id)}
                >
                  {st.label}
                </button>
              </li>
            ))}
          </ol>
          {order.status === 'on_hold' && (
            <div className="pj-hold" data-testid="hold-box">
              <b>On hold</b>
              <TextField className="gs-input s pj-hold-input" label="Why the work is paused" value={order.holdReason ?? ''} disabled={!canSetStatus} required maxLength={200} onSave={(holdReason) => save({ holdReason }, (w) => `${workOrderId(w)} on hold, ${holdReason}`)} />
            </div>
          )}
          {order.locked && (
            <div className="pj-hintbox" data-testid="work-order-locked">
              {completedNotice(order.completedAt, canSetStatus, s.workspace.timezone)}
            </div>
          )}
        </section>

        <div className="op-grid pj-grid">
          <section className="op-main" aria-label="Work order">
            <RecordTabs label="Work order" tabs={TABS} tab={tab} counts={{}} onTab={setTab} testPrefix="work-order-tab-" />
            <div role="tabpanel" data-testid="work-order-panel">
              {tab === 'job' ? (
                <div className="pj-tab">
                  <section className="gs-glass cp-card">
                    <div className="cp-card-head">
                      <h2>Job</h2>
                    </div>
                    <div className="cp-row pj-desc-row">
                      <TextField multiline className="gs-input pj-desc" testId="work-order-job" label="Job" value={order.job ?? ''} disabled={!canEdit} placeholder="What needs doing on site" maxLength={10000} onSave={(v) => save({ job: v || null })} />
                    </div>
                  </section>
                  <ChecklistCard
                    items={checklist.data}
                    set={checklist.set}
                    canEdit={canEdit}
                    api={{ add: (text) => workOrdersApi.addItem(order.id, text), update: (itemId, patch) => workOrdersApi.updateItem(order.id, itemId, patch), remove: (itemId) => workOrdersApi.removeItem(order.id, itemId) }}
                  />
                </div>
              ) : tab === 'schedule' ? (
                <div className="pj-tab">
                  {/* The values start at one left edge, beside their labels like the technician chips (Aleksandar's local check, round 3). */}
                  <section className="gs-glass cp-card pj-sched" data-testid="work-order-schedule">
                    <div className="cp-card-head">
                      <h2>Schedule</h2>
                    </div>
                    <div className="cp-row op-srow pj-srow pj-assignees">
                      <span className="op-slabel pj-slabel">Technicians</span>
                      <span className="pj-chips pj-chips-left" data-testid="work-order-technicians">
                        {technicians.map((t) => (
                          <span key={t.employeeId} className="pj-chip person-chip" data-employee={t.employeeId}>
                            <span className="gs-face pj-face" aria-hidden="true">
                              {initialsOf(t.name)}
                            </span>
                            {t.name}
                            {/* The lead is neither tagged nor changed here (Aleksandar, 6 Dec): the first technician leads. */}
                            {canEdit && <RemoveX label={`Take ${t.name} off the work order`} onClick={() => void save({ technicianIds: technicianIds.filter((x) => x !== t.employeeId) }, () => `${t.name} is off ${ref}`)} />}
                          </span>
                        ))}
                        {canEdit && (
                          <button type="button" className="cp-link pj-add-link" data-testid="add-technician" onClick={() => setAdding(true)}>
                            <Icon name="plus" size={12} />
                            Add
                          </button>
                        )}
                        {!technicians.length && !canEdit && <span className="pj-muted">No technician yet</span>}
                      </span>
                    </div>
                    <SideRow label="Date">
                      {canEdit ? (
                        <DateRangePicker
                          glass
                          single
                          label="Date"
                          value={order.scheduledDate ? { from: order.scheduledDate, to: order.scheduledDate } : null}
                          month={(order.scheduledDate ?? today).slice(0, 7)}
                          placeholder="dd.mm.yyyy"
                          onChange={(r) => void save({ scheduledDate: r.from, scheduledStart: order.scheduledStart ?? '08:00' })}
                          onClear={() => void save({ scheduledDate: null, scheduledStart: null })}
                          testId="work-order-date"
                        />
                      ) : (
                        // Read only (completed, or no right to change it) it reads as the picker does: dd.mm.yyyy (QA on staging).
                        <span data-testid="work-order-date">{order.scheduledDate ? dotDate(order.scheduledDate) : EMPTY}</span>
                      )}
                    </SideRow>
                    <SideRow label="Start">
                      {canEdit && order.scheduledDate ? (
                        <TimePick label="Start" testId="work-order-start" value={order.scheduledStart ?? ''} options={QUARTERS.map((t) => ({ time: t, at: 0 }))} typed={(t) => ({ time: t, at: 0 })} onPick={(o) => void save({ scheduledStart: o.time })} />
                      ) : (
                        <input className="gs-input s" disabled aria-label="Start" data-testid="work-order-start" value={order.scheduledStart ?? ''} placeholder="HH:MM" />
                      )}
                    </SideRow>
                    <SideRow label="Duration, h">
                      <NumberField
                          className="gs-input s"
                          label="Duration in hours"
                          testId="work-order-duration"
                          value={String(order.durationHours)}
                          disabled={!canEdit}
                          step={0.25}
                          onSave={async (v) => {
                            const err = v == null ? 'Set a duration' : durationError(v);
                            if (err) {
                              flash(err, 7000, true);
                              return false;
                            }
                            return save({ durationHours: v! }, (w) => `${workOrderId(w)} takes ${durationText(w.durationHours)}`);
                          }}
                      />
                    </SideRow>
                  </section>
                  <p className="pj-foot">With a technician, a date and a start it is Scheduled. The first technician leads.</p>
                </div>
              ) : tab === 'report' ? (
                <ReportCard order={order} canEdit={canEdit} save={save} contacts={contacts} newContact={newContactItems('customer')} />
              ) : tab === 'time' ? (
                <div className="pj-tab">
                  <TimeCard
                    glass
                    kind="work_order"
                    target={{ workOrderId: order.id }}
                    code={ref}
                    card={time.data}
                    error={time.error}
                    reload={time.reload}
                    today={today}
                    defaultStart={order.scheduledDate === today ? order.scheduledStart : null}
                  />
                  <p className="pj-foot">Each entry is written to the timesheet of the person who logs it, so it shows there too.</p>
                </div>
              ) : (
                <section className="gs-glass cp-card pj-activity-old" data-testid="work-order-activity">
                  <div className="cp-card-head">
                    <h2>Activity</h2>
                  </div>
                  {/* Technician changes don't touch the order's version: they count as a change too. */}
                  <ChangeHistory entity="work_order" id={order.id} cur={curOf(s)} rev={`${order.version}:${order.technicians.map((t) => `${t.employeeId}${t.isLead}`).join()}`} />
                </section>
              )}
            </div>
          </section>

          <aside className="op-side" aria-label="Work order details">
            <div className="gs-glass cp-card" data-testid="work-order-details">
              <div className="cp-card-head">
                <h2>Details</h2>
              </div>
              <SideRow label="Number">
                <b>{ref}</b>
              </SideRow>
              <SideRow label="Type">
                <Dropdown label="Type" value={order.type} width="100%" disabled={!canEdit} testId="work-order-type-field" options={(Object.keys(WORK_ORDER_TYPE_LABEL) as WorkOrderType[]).map((t) => ({ value: t, label: WORK_ORDER_TYPE_LABEL[t] }))} onChange={(v) => void save({ type: v })} />
              </SideRow>
              <SideRow label="Priority">
                <Dropdown
                  label="Priority"
                  value={order.priority}
                  width="100%"
                  disabled={!canEdit}
                  testId="work-order-priority"
                  options={[
                    { value: 'normal', label: 'Normal' },
                    { value: 'urgent', label: 'Urgent' },
                  ]}
                  onChange={(v) => void save({ priority: v })}
                />
              </SideRow>
              <SideRow label="Where">
                <Dropdown label="Where" value={order.workPlace} width="100%" disabled={!canEdit} testId="work-order-place" options={(Object.keys(WORK_ORDER_PLACE_LABEL) as WorkOrderPlace[]).map((p) => ({ value: p, label: WORK_ORDER_PLACE_LABEL[p] }))} onChange={(v) => void save({ workPlace: v })} />
              </SideRow>
              <SideRow label="Equipment">
                <TextField className="gs-input s" label="Equipment" testId="work-order-equipment" value={order.equipment ?? ''} disabled={!canEdit} placeholder="e.g. 3 × split unit 3.5 kW" maxLength={300} onSave={(v) => save({ equipment: v || null })} />
              </SideRow>
              <SideRow label="Created">
                <span className="pj-muted" data-testid="work-order-created">
                  {createdText(order.createdAt, order.createdByName, s.workspace.timezone)}
                </span>
              </SideRow>
            </div>

            <div className="gs-glass cp-card" data-testid="work-order-project-card">
              <div className="cp-card-head">
                <h2>{terms.Project}</h2>
                {/* The project is set here only, not in Details too (Aleksandar's local check, round 3). */}
                <span className="pj-card-links">
                  {order.projectId && (
                    <Link to={paths.project(order.projectId)} className="cp-link">
                      Open
                    </Link>
                  )}
                  {canEdit && (
                    <GlassMenu
                      label={`Change the ${terms.project}`}
                      buttonClass="cp-link pj-change"
                      testId="work-order-project-change"
                      menuTestId="work-order-project-menu"
                      trigger="Change"
                      minWidth={240}
                      items={[
                        { label: `No ${terms.project}`, on: !order.projectId, onClick: () => void (order.projectId && save({ projectId: null }, (w) => `${workOrderId(w)} is not part of ${terms.aProject} now`)), testId: 'work-order-project-none' },
                        ...companyProjects.map((p) => ({
                          label: p.name,
                          sub: p.status === 'open' ? `${p.stageName} stage` : 'Closed',
                          on: p.id === order.projectId,
                          onClick: () => void (p.id !== order.projectId && save({ projectId: p.id }, (w) => `${workOrderId(w)} is part of ${p.name} now`)),
                          testId: 'work-order-project-option',
                        })),
                      ]}
                    />
                  )}
                </span>
              </div>
              {order.projectId ? (
                <div className="cp-row op-contact">
                  {project?.leadName && (
                    <span className="gs-face pj-face pj-face-blue" aria-hidden="true">
                      {initialsOf(project.leadName)}
                    </span>
                  )}
                  <span className="cp-contact-text">
                    <b>{order.projectName}</b>
                    {project && (
                      <span className="cp-sub pj-lead-line">
                        {project.stageName} stage
                        {/* The lead's name moves to the next line whole rather than breaking at a hyphen (round 4). */}
                        {project.leadName && (
                          <>
                            , <span className="pj-lead-name">{project.leadName} leads it</span>
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </div>
              ) : (
                <div className="cp-empty" data-testid="work-order-no-project">
                  Not part of {terms.aProject}.
                </div>
              )}
            </div>

            <div className="gs-glass cp-card" data-testid="work-order-site-card">
              <div className="cp-card-head">
                <h2>Site contact</h2>
                {canEdit && (
                  <GlassMenu
                    label="Change the site contact"
                    buttonClass="cp-link pj-change"
                    testId="work-order-site-contact-change"
                    menuTestId="site-contact-menu"
                    trigger="Change"
                    minWidth={240}
                    items={[
                      // "No site contact" first (Aleksandar, 6 Dec), then the company's contacts, the job title under the name.
                      { label: 'No site contact', on: !order.siteContactId, onClick: () => void (order.siteContactId && save({ siteContactId: null }, () => 'Site contact removed')), testId: 'site-contact-none' },
                      ...contacts.map((p) => ({ label: p.name, sub: p.role || undefined, on: p.contactId === order.siteContactId, onClick: () => void (p.contactId !== order.siteContactId && save({ siteContactId: p.contactId! }, (w) => `${w.siteContactName} is the site contact`)), testId: 'site-contact-option' })),
                      ...newContactItems('site'),
                    ]}
                  />
                )}
              </div>
              {order.siteContactId ? (
                <div className="cp-row op-contact" data-testid="work-order-site-contact">
                  <Link to={paths.contact(order.siteContactId)} className="op-contact-link">
                    <span className="gs-face pj-face" aria-hidden="true">
                      {initialsOf(order.siteContactName ?? '?')}
                    </span>
                    <span className="cp-contact-text">
                      <b>{order.siteContactName}</b>
                      <span className="cp-sub">{[order.siteContactJobTitle, order.companyName].filter(Boolean).join(', ')}</span>
                    </span>
                  </Link>
                </div>
              ) : (
                <div className="cp-empty">No site contact yet.</div>
              )}
              <div className="cp-row pj-site">
                {/* A field like the ones in Details, with the pin inside it (Aleksandar, 6 Dec); it saves on blur. */}
                <span className="pj-site-field">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
                  </svg>
                  <TextField
                    className="gs-input s pj-site-input"
                    testId="work-order-site"
                    label="Site"
                    value={order.location ?? ''}
                    disabled={!canEdit}
                    placeholder="Address or site"
                    maxLength={300}
                    onSave={async (v) => {
                      setSiteSaving(true);
                      try {
                        return await save({ location: v || null });
                      } finally {
                        setSiteSaving(false);
                      }
                    }}
                  />
                </span>
                {!siteSaving && siteUrl && (
                  <a className="cp-link" href={siteUrl} target="_blank" rel="noopener noreferrer" data-testid="work-order-site-map" aria-label="Show the site on a map">
                    Map
                  </a>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
      {holding && (
        <HoldDialog
          order={order}
          onClose={() => setHolding(false)}
          onHold={async (holdReason) => {
            if (await save({ status: 'on_hold', holdReason }, (w) => `${workOrderId(w)} on hold, ${holdReason}`)) setHolding(false);
          }}
        />
      )}
      {adding && <AddTechniciansDialog order={order} onClose={() => setAdding(false)} onAdd={async (ids) => (await save({ technicianIds: [...technicianIds, ...ids] }, (w) => `${ids.length === 1 ? 'Technician' : `${ids.length} technicians`} added to ${workOrderId(w)}`)) && setAdding(false)} />}
      {newContactFor && (
        <CompanyContactDialog
          companyName={order.companyName}
          onClose={() => setNewContactFor(null)}
          onSave={async (d) => {
            const contactId = await store.createContact({ name: d.name, role: d.role, email: d.email, phone: d.phone, linkedin: '', buyerRole: d.buyerRole, notes: '' }, undefined, undefined, order.companyId, `${d.name} added to ${order.companyName}`);
            if (!contactId) return false;
            // It comes back picked: the site contact, or the customer who signs (a name, as the sign-off stores it).
            const linked = newContactFor === 'site' ? await save({ siteContactId: contactId }, (w) => `${w.siteContactName} is the site contact`) : await save({ customerName: d.name });
            // The contact exists either way, so the dialog closes (a retry would add them twice); a failed link says so
            // instead of looking picked (Bugbot on #275).
            if (!linked) flash(`${d.name} was added to ${order.companyName} but isn't picked yet. Pick them from the list.`, 7000, true);
            return true;
          }}
        />
      )}
      {deleting && <Confirm title={`Delete ${ref}?`} text={`${order.title}, its checklist and history are deleted.`} confirmLabel="Delete work order" onConfirm={() => void remove()} onCancel={() => setDeleting(false)} testId="glass-confirm" />}
    </Screen>
  );
}

/**
 * The title, edited in place (required, max 200): a one-line text that wraps onto more lines instead of being cut at
 * narrow widths (Aleksandar's local check, round 3). Enter or leaving it saves; Escape puts the saved title back.
 */
function TitleField({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(value);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setDraft(value), [value]);
  // As tall as its lines: measured after every change and when the width changes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [draft]);
  const commit = async () => {
    const next = draft.replace(/\s+/g, ' ').trim();
    if (next === value.trim() || !next) return setDraft(value);
    if (!(await onSave(next))) setDraft(value);
  };
  return (
    <textarea
      ref={box}
      rows={1}
      className="pj-title pj-title-wrap"
      aria-label="Title"
      data-testid="work-order-title"
      value={draft}
      disabled={disabled}
      maxLength={200}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
}

/** A label row (120 px, grey) and its field. */
function SideRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="cp-row op-srow pj-srow">
      {/* The label is a text node of its span: the e2e harness finds a field by the span that reads its label. */}
      <span className="op-slabel pj-slabel">{label}</span>
      <span className="op-sval pj-sval">{children}</span>
    </div>
  );
}

/**
 * Report and sign-off (CD-266; glass since CD-569, board W-Order-Report): what was done, the materials, and the customer's
 * sign-off. The customer is picked from the company's contacts (Aleksandar's local check, round 3), the site contact until
 * someone else is picked; the sign-off still stores a name (`customer_name`), so names typed before stay as they were.
 */
function ReportCard({
  order,
  canEdit,
  save,
  contacts,
  newContact,
}: {
  order: ApiWorkOrder;
  canEdit: boolean;
  save: (patch: WorkOrderPatch, message?: (w: ApiWorkOrder) => string) => Promise<boolean>;
  contacts: Person[];
  newContact: GlassMenuItem[];
}) {
  const { s } = useStore();
  const signed = !!order.signedOffAt;
  const customer = customerOf(order);
  const tz = s.workspace.timezone;
  const when = order.signedOffAt ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz || undefined }).format(new Date(order.signedOffAt)) : '';
  return (
    <section className="gs-glass cp-card" data-testid="work-order-report">
      <div className="cp-card-head">
        <h2>Report and sign-off</h2>
      </div>
      <div className="cp-row pj-report-body">
        <label className="gs-label">
          <span>What was done</span>
          <TextField multiline className="gs-input pj-desc" testId="work-order-report-text" label="What was done" value={order.report ?? ''} disabled={!canEdit} placeholder="The work done, findings, what's left" maxLength={10000} onSave={(v) => save({ report: v || null })} />
        </label>
        <label className="gs-label">
          <span>Materials</span>
          <TextField multiline className="gs-input pj-desc" testId="work-order-materials" label="Materials" value={order.materials ?? ''} disabled={!canEdit} placeholder="Parts and materials used" maxLength={5000} onSave={(v) => save({ materials: v || null })} />
        </label>
        <div className="gs-label">
          <span>Customer</span>
          {canEdit && !signed ? (
            <GlassMenu
              label="Who signs for the customer"
              buttonClass="gs-ddb pj-customer"
              testId="work-order-customer"
              menuTestId="customer-menu"
              align="start"
              minWidth={260}
              trigger={
                <>
                  <span className={'v' + (customer ? '' : ' pj-placeholder')}>{customer || 'Who signs for the customer'}</span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M7 10l5 5 5-5" />
                  </svg>
                </>
              }
              items={[
                ...contacts.map((c) => ({ label: c.name, sub: c.role || undefined, on: c.name === customer, onClick: () => void (c.name !== order.customerName && save({ customerName: c.name })), testId: 'customer-option' })),
                ...newContact,
              ]}
            />
          ) : (
            <span className="gs-ddb pj-customer pj-readonly" data-testid="work-order-customer">
              <span className="v">{customer || EMPTY}</span>
            </span>
          )}
        </div>
        {signed ? (
          <div className="signed-box pj-signed" data-testid="signed-off">
            <span>
              Signed off by <b>{customer}</b> on {when}
              {order.signedOffByName ? `, recorded by ${order.signedOffByName}` : ''}
            </span>
            {canEdit && (
              <button type="button" className="cp-link pj-change" onClick={() => void save({ signedOff: false }, (w) => `${workOrderId(w)} sign-off undone`)}>
                Undo
              </button>
            )}
          </div>
        ) : (
          canEdit && (
            <span className="pj-signoff">
              {/* The site contact signs unless someone else was picked: the name is stored as it signs. */}
              <button type="button" className="gs-btn primary" disabled={!customer} data-testid="sign-off" onClick={() => void save({ signedOff: true, ...(order.customerName ? {} : { customerName: customer }) }, (w) => `${workOrderId(w)} signed off by ${w.customerName}`)}>
                Customer signs off
              </button>
              <span className="pj-muted">{customer ? "Signing off locks the customer's name." : 'Pick the customer first.'}</span>
            </span>
          )
        )}
      </div>
    </section>
  );
}

/** "Add technicians to WO-n" (glass since CD-569, board W-AddTech): the project team first (with a project), then others; Service and Both only (CD-268). */
function AddTechniciansDialog({ order, onClose, onAdd }: { order: ApiWorkOrder; onClose: () => void; onAdd: (ids: string[]) => Promise<unknown> }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  return (
    <Modal title={`Add technicians to ${workOrderId(order)}`} desc="Only people with the Service or Both work type are listed." onClose={onClose} testId="add-technicians-dialog">
      <PeoplePicker
        kind="work_order"
        projectId={order.projectId}
        taken={new Set(order.technicians.map((t) => t.employeeId))}
        allTaken="Everyone is already on this work order."
        picked={picked}
        onToggle={(id) =>
          setPicked((cur) => {
            const next = new Set(cur);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
      />
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="gs-btn primary"
          disabled={!picked.size || saving}
          data-testid="add-technician-submit"
          onClick={async () => {
            setSaving(true);
            await onAdd([...picked]);
            setSaving(false);
          }}
        >
          {picked.size > 1 ? `Add ${picked.size} technicians` : 'Add technician'}
        </button>
      </div>
    </Modal>
  );
}
