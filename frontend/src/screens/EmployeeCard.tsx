import { useCallback, useEffect, useMemo, useState } from 'react';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { RecordCrumb } from '../components/GlassRecord';
import { Screen } from '../components/Layout';
import type { ApiEmployeeCard, EmployeeField } from '../lib/api';
import { paths } from '../lib/paths';
import { changedFields, type Draft, draftValues } from '../store/cardDraft';
import { initialsOf } from '../store/selectors';
import { useStore } from '../store/store';
import { useEmployeeCard } from '../store/useEmployeeCard';
import { DeactivateDialog, ReactivateDialog } from './employee/dialogs';
import { CardEditContext } from './employee/parts';
import { cardInitial, cardPatch, FamilySection, PersonalSection, WorkSection } from './employee/sections';
import { SickLeaveCard } from './employee/SickLeaveCard';
import { TimeOffSection } from './employee/TimeOffSection';
import { TimesheetSection } from './employee/TimesheetSection';
import { useGlassAsk } from './meeting/useGlassAsk';
import { type MenuItem, RowMenu } from './settings/parts';
import { Tag, type TagTone } from './timesheet/tags';

type Dialog = 'deactivate' | 'reactivate' | null;
type Ask = ReturnType<typeof useGlassAsk>[0];

/** Where the page sits (CD-589, round 2): Team for Admins and the owner, the Org chart for the others (who can't open Team). */
function useParent() {
  const { session } = useStore();
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  return admin ? { label: 'Team', to: paths.team() } : { label: 'Org chart', to: paths.org() };
}

/**
 * The Person page (CD-140, CD-225; redesigned by CD-589, boards HRM-Person*): `/people/:id` in the
 * Employees shell. The breadcrumb "Team / [name]" (Admins) or "Org chart / [name]" (the others), the
 * header card with the initials, the name and one status tag, one Save and the "⋯" with the actions
 * the caller may take; then two columns: the tabs Overview (Time off, Sick leave, Timesheet) and
 * Personal (Personal details, Family information) on the left, Work on the right of both. Every field
 * the caller may change is an input; Save sends what changed, and leaving with unsaved changes asks
 * "Discard your changes?". `?deactivate=1` opens Deactivate (Team's "also left the company"). On
 * phones one column: the tabs, the tab's cards, then Work.
 *
 * Not shown: Bank account (CD-589; `BankSection` stays in sections.tsx, its data and API too), App
 * access (CD-225: its actions are in the menu), History, Roles and Reporting (CD-228: the manager is
 * set in Work and on the Org chart), the Leads row (CD-589: the Org chart shows who leads what).
 */
export function EmployeeCard() {
  const { id = '' } = useParams();
  const card = useEmployeeCard(id);
  const parent = useParent();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialog>(null);
  const wantsDeactivate = params.get('deactivate') === '1';
  useEffect(() => {
    if (!wantsDeactivate || !card || card === 'error' || !card.permissions.canDeactivate) return;
    setDialog('deactivate');
    setParams({}, { replace: true });
  }, [wantsDeactivate, card, setParams]);

  if (card === undefined || card === null || card === 'error')
    return (
      <Screen title="Employee" parent={parent}>
        <div className="emr-page">
          <div className="gs-glass emr-card emr-alone">{card === undefined ? 'Loading' : card === null ? 'This employee does not exist, or you cannot see them.' : 'The employee could not be loaded. Try again in a moment.'}</div>
        </div>
      </Screen>
    );

  return (
    <Screen title="Employee" parent={parent}>
      <CardBody key={card.id} card={card} parent={parent} open={setDialog} />
      {dialog === 'deactivate' && <DeactivateDialog card={card} onClose={() => setDialog(null)} />}
      {dialog === 'reactivate' && <ReactivateDialog card={card} onClose={() => setDialog(null)} />}
    </Screen>
  );
}

const DISCARD = 'Discard your changes?';

/** The page's one draft and Save (CD-225), the header and the cards. */
function CardBody({ card, parent, open }: { card: ApiEmployeeCard; parent: { label: string; to: string }; open: (d: Dialog) => void }) {
  const { employeeCard, flash } = useStore();
  const [ask, askDialog] = useGlassAsk();
  const initial = useMemo(() => cardInitial(card), [card]);
  const editable = useMemo(() => new Set<string>(card.permissions.editableFields), [card.permissions.editableFields]);
  const [edits, setEdits] = useState<Draft>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; conflict: boolean } | null>(null);
  // Overview | Personal (CD-361); one draft and one Save cover both tabs.
  const [tab, setTab] = useState<'overview' | 'personal'>('overview');
  const changed = changedFields(initial, edits, editable);
  const dirty = Object.keys(changed).length > 0;

  const setField = useCallback((key: string, value: string | boolean) => setEdits((e) => ({ ...e, [key]: value })), []);
  const can = useCallback((f: EmployeeField) => editable.has(f), [editable]);
  const edit = useMemo(() => ({ values: draftValues(initial, edits), setField, can }), [initial, edits, setField, can]);

  const save = async () => {
    const patch = cardPatch(changed);
    if (typeof patch === 'string') return setProblem({ text: patch, conflict: false });
    setBusy(true);
    setProblem(null);
    // Moving a unit's lead to another team asks first (the API's message), in the glass confirm.
    const result = await employeeCard.save(card.id, patch, (message) => ask({ title: 'Change the lead?', text: message, confirmLabel: 'Continue', cancelLabel: 'Back', icon: 'lock', testId: 'glass-confirm' }));
    setBusy(false);
    if ('cancelled' in result) return;
    if ('error' in result) return setProblem({ text: result.error, conflict: !!result.conflict });
    setEdits({});
    flash('Saved');
  };
  /** After a conflict: the page as it is now, without what was typed. */
  const reload = () => {
    setEdits({});
    setProblem(null);
    void employeeCard.load(card.id).catch(() => undefined);
  };

  // Leaving with unsaved changes asks first: another page of the app, or closing / reloading the tab.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  const blocked = blocker.state === 'blocked';
  useEffect(() => {
    if (!blocked) return;
    void ask({ title: DISCARD, text: 'What you changed on this page is not saved yet.', confirmLabel: 'Discard', cancelLabel: 'Back', testId: 'glass-confirm' }).then((ok) => (ok ? blocker.proceed?.() : blocker.reset?.()));
    // Asked once each time a leave is blocked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const tabs = card.personal ? (['overview', 'personal'] as const) : null;
  const panel = tabs ? { role: 'tabpanel', id: 'emp-tabpanel', 'aria-labelledby': `emp-tab-${tab}` } : {};
  return (
    <CardEditContext.Provider value={edit}>
      <div className="emr-page" data-testid="employee-card">
        <RecordCrumb parent={parent} name={card.fullName} />
        <CardHeader card={card} ask={ask} open={open} canSave={editable.size > 0} dirty={dirty} busy={busy} onSave={() => void save()} />
        {problem && (
          <div className="gs-glass emr-card emr-problem" role="alert" data-testid="emp-save-problem">
            <span>{problem.text}</span>
            {problem.conflict && (
              <button type="button" className="gs-btn" onClick={reload}>
                Reload
              </button>
            )}
          </div>
        )}
        <div className="emr-grid">
          <div className="emr-col">
            {/* Overview | Personal (CD-361): the tabs, with all personal details, are there for whoever may see them. */}
            {tabs && (
              <div className="gs-seg cp-tabs" role="tablist" aria-label="Person" data-testid="emp-tabs">
                {tabs.map((t) => (
                  <button key={t} type="button" role="tab" id={`emp-tab-${t}`} aria-controls="emp-tabpanel" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)} data-testid={`emp-tab-${t}`}>
                    {t === 'overview' ? 'Overview' : 'Personal'}
                  </button>
                ))}
              </div>
            )}
            {tab === 'personal' && card.personal ? (
              <div className="emr-col" {...panel}>
                <PersonalSection card={card} />
                <FamilySection card={card} />
              </div>
            ) : (
              <div className="emr-col" {...panel}>
                <TimeOffSection id={card.id} />
                <CardSickLeave employeeId={card.id} />
                <TimesheetSection id={card.id} />
              </div>
            )}
          </div>
          <div className="emr-col">
            <WorkSection card={card} />
          </div>
        </div>
      </div>
      {askDialog}
    </CardEditContext.Provider>
  );
}

/** The one status tag (CD-589), from the account: Active (linked), Pending (invited, not accepted yet), Inactive (neither). */
const STATUS: Record<ApiEmployeeCard['account'], { label: string; tone: TagTone }> = {
  linked: { label: 'Active', tone: 'green' },
  invited: { label: 'Pending', tone: 'amber' },
  none: { label: 'Inactive', tone: 'grey' },
};

/**
 * The header card (CD-589): initials, name, the status tag, Save and the "⋯": Resend invitation and
 * Copy invite link (an open invitation with a stored link), Reactivate or Cancel leaving, then after a
 * separator the red ones: Withdraw invitation, Deactivate (not while leaving) and Delete (once
 * deactivated). No "⋯" when there is nothing in it. Withdraw and Delete go back to the Team page.
 */
function CardHeader({ card, ask, open, canSave, dirty, busy, onSave }: { card: ApiEmployeeCard; ask: Ask; open: (d: Dialog) => void; canSave: boolean; dirty: boolean; busy: boolean; onSave: () => void }) {
  const { employeeCard } = useStore();
  const navigate = useNavigate();
  const p = card.permissions;
  const status = STATUS[card.account];
  const invitation = card.appAccess?.invitation ?? null;
  const remove = async () => {
    if (!(await ask({ title: `Delete ${card.fullName}?`, text: 'Their record goes for good; history shows them as a deleted employee.', confirmLabel: 'Delete', cancelLabel: 'Back', testId: 'glass-confirm' }))) return;
    if (await employeeCard.remove(card.id)) navigate(paths.team());
  };
  // Withdrawing takes the person off the Org chart (CD-226), so the page closes.
  const withdraw = async (invitationId: string) => {
    if (!(await ask({ title: `Withdraw the invitation to ${card.fullName}?`, text: 'They are taken off the Org chart.', confirmLabel: 'Withdraw', cancelLabel: 'Back', testId: 'glass-confirm' }))) return;
    if (await employeeCard.withdrawInvitation(card.id, invitationId)) navigate(paths.team());
  };

  const plain: MenuItem[] = [];
  const red: MenuItem[] = [];
  if (invitation?.hasLink) {
    plain.push({ label: 'Resend invitation', onClick: () => void employeeCard.resendInvitation(card.id, invitation.id), testId: 'emp-resend' });
    plain.push({ label: 'Copy invite link', onClick: () => void employeeCard.copyInvitationLink(invitation.id), testId: 'emp-copy-link' });
  }
  if (p.canReactivate) plain.push({ label: card.status === 'inactive' ? 'Reactivate' : 'Cancel leaving', onClick: () => open('reactivate'), testId: 'emp-reactivate' });
  if (invitation) red.push({ label: 'Withdraw invitation', onClick: () => void withdraw(invitation.id), danger: true, testId: 'emp-withdraw' });
  if (p.canDeactivate && card.status !== 'leaving') red.push({ label: 'Deactivate', onClick: () => open('deactivate'), danger: true, testId: 'emp-deactivate' });
  // Only once deactivated (CD-225), then for anyone, former app users included.
  if (p.canDelete) red.push({ label: 'Delete', onClick: () => void remove(), danger: true, testId: 'emp-delete' });
  const items = [...plain, ...red.map((it, i) => (i === 0 && plain.length ? { ...it, divider: true } : it))];

  return (
    <section className="gs-glass emr-head" data-testid="emp-header">
      <span className="emr-face" aria-hidden="true">
        {initialsOf(card.fullName)}
      </span>
      <div className="emr-head-text">
        <h1 data-testid="emp-name">{card.fullName}</h1>
        <span className="emr-tags">
          <Tag tone={status.tone} testId="emp-status">
            {status.label}
          </Tag>
        </span>
      </div>
      {(canSave || items.length > 0) && (
        <span className="emr-head-actions">
          {canSave && (
            <button type="button" className="gs-btn primary" disabled={!dirty || busy} data-testid="emp-save" data-dirty={dirty || undefined} onClick={onSave}>
              {busy ? 'Saving' : 'Save'}
            </button>
          )}
          <RowMenu label={`More actions for ${card.fullName}`} items={items} testId="emp-menu" buttonClass="emg-dots emr-dots" />
        </span>
      )}
    </section>
  );
}

/** The Sick leave card (CD-169, spec 13.5): the employee, their managers and Admins; reporting for themselves, a direct report, or anyone as an Admin. */
function CardSickLeave({ employeeId }: { employeeId: string }) {
  const { s, session } = useStore();
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const canReport = admin || employeeId === s.myEmployeeId || !!s.people.access?.directReportIds.includes(employeeId);
  return <SickLeaveCard employeeId={employeeId} canReport={canReport} />;
}
