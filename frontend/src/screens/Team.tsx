import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { GlassMenu, type GlassMenuItem } from '../components/GlassMenu';
import { Screen } from '../components/Layout';
import { Popover } from '../components/Popover';
import { paths } from '../lib/paths';
import { useTeamDirectory } from '../store/org';
import { initialsOf } from '../store/selectors';
import { useStore } from '../store/store';
import { DEFAULT_STATUSES, filterTeamRows, NO_TEAM, TEAM_STATUS_LABEL, teamFilterChanged, type TeamFilter, type TeamRoleId, type TeamRow, teamRows, type TeamStatus } from '../store/teamTable';
import type { TeamMember } from '../store/types';
import { usePageFilters } from '../store/usePageFilters';
import type { FilterValue } from '../store/filters';
import { Confirm, Modal } from './settings/parts';
import { ValueChip } from './timeoff/parts';
import { Tag, type TagTone } from './timesheet/tags';

/**
 * Employees → Team (CD-590, board HRM-Team; Members in Settings before CD-521): everyone in this
 * workspace with their team, role and status, the invitations still open and the people who left.
 * Owners and admins only (anyone else goes home). One row of chips (Status, Role, Team) and Invite
 * people, then the glass table; a row opens the Person page, its ⋯ has the account actions. Below
 * 600 px one block per person (board HRM-Team-Phone). `?invite=1` opens Invite people (meeting guests,
 * Home's "Invite your team", Settings).
 */
export function Team() {
  const { canEditWorkspace, set } = useStore();
  const [params, setParams] = useSearchParams();
  const wantsInvite = params.get('invite') === '1';
  useEffect(() => {
    if (!wantsInvite || !canEditWorkspace) return;
    set({ inviteOpen: true });
    setParams(
      (p) => {
        p.delete('invite');
        return p;
      },
      { replace: true },
    );
  }, [wantsInvite, canEditWorkspace, set, setParams]);
  if (!canEditWorkspace) return <Navigate to="/" replace />;
  return (
    <Screen title="Team">
      <TeamPage />
    </Screen>
  );
}

const STATUS_TONE: Record<TeamStatus, TagTone> = { active: 'green', pending: 'amber', inactive: 'grey' };
const ROLE_OPTIONS: { value: TeamRoleId; label: string }[] = [
  { value: 'owner', label: 'Owner' },
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
];
const STATUSES: TeamStatus[] = ['active', 'pending', 'inactive'];
const DEFAULTS: FilterValue = { order: ['status', 'role', 'team'], f: { status: { vals: [...DEFAULT_STATUSES] } } };

/** How an invitation's email is doing (CD-7), as a short line under its address. */
function inviteEmailLine(invite: NonNullable<TeamMember['invite']>): { text: string; danger: boolean } {
  if (invite.emailStatus === 'sent') return { text: 'Email sent' + (invite.emailSentAt ? ' ' + new Date(invite.emailSentAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''), danger: false };
  if (invite.emailStatus === 'queued') return invite.emailError ? { text: 'Sending failed, trying again…', danger: true } : { text: 'Sending email…', danger: false };
  if (invite.emailStatus === 'failed') return { text: 'Email not delivered' + (invite.emailError ? ': ' + invite.emailError : ''), danger: true };
  return { text: 'Not emailed', danger: false };
}

function TeamPage() {
  const { s, set, session, flash, setMemberRole, setInvitationRole, removeMember, revokeInvitation, resendInvitation, copyInvitationLink, refreshTeam } = useStore();
  const navigate = useNavigate();
  const { data } = useTeamDirectory(true);
  const [saved, save] = usePageFilters('employees-team', DEFAULTS);
  const statuses = STATUSES.filter((st) => (saved.f.status?.vals ?? DEFAULT_STATUSES).includes(st));
  const units = [...(data?.units ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'sr'));
  const savedTeam = saved.f.team?.vals?.[0] ?? null;
  const filter: TeamFilter = {
    statuses: statuses.length ? statuses : DEFAULT_STATUSES,
    role: (saved.f.role?.vals?.[0] as TeamRoleId | undefined) ?? null,
    // A unit that was deleted since is no filter.
    team: savedTeam && (savedTeam === NO_TEAM || !data || units.some((u) => u.id === savedTeam)) ? savedTeam : null,
  };
  const patch = (field: 'status' | 'role' | 'team', vals: string[]) => save({ ...saved, f: { ...saved.f, [field]: { vals } } });
  const rows = filterTeamRows(teamRows(s.team, data?.employees ?? [], session.userId), filter);
  const changed = teamFilterChanged(filter);
  const clear = () => save(DEFAULTS);

  const canManage = session.tenant.role !== 'member';
  const isOwner = session.tenant.role === 'owner';
  // Remove asks whether they also left the company (spec 4.8); Leave and Withdraw ask in the glass confirm.
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [withdrawing, setWithdrawing] = useState<TeamMember | null>(null);

  // While an invitation email is on its way, check back every 3 seconds (for up to 2 minutes).
  const sending = s.team.some((m) => m.invite?.emailStatus === 'queued');
  useEffect(() => {
    if (!sending) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 120_000) clearInterval(timer);
      else void refreshTeam();
    }, 3000);
    return () => clearInterval(timer);
  }, [sending, refreshTeam]);

  const open = (r: TeamRow) => r.employeeId && navigate(paths.employee(r.employeeId));
  const roleItems = (r: TeamRow, m: TeamMember): GlassMenuItem[] =>
    (['Admin', 'Member'] as const).map((label) => ({
      label,
      on: m.role === label,
      testId: `team-role-${label.toLowerCase()}`,
      onClick: () => {
        if (m.role === label) return;
        const role = label.toLowerCase() as 'admin' | 'member';
        if (r.kind === 'pending') setInvitationRole(m.id, role);
        else setMemberRole(m.id, role);
        flash(`${r.self ? 'You are' : `${r.name} is`} now ${label === 'Admin' ? 'an Admin' : 'a Member'}`);
      },
    }));
  const menu = (r: TeamRow): GlassMenuItem[] => {
    const items: GlassMenuItem[] = [];
    if (r.employeeId) items.push({ label: 'Details', onClick: () => open(r), testId: 'team-details' });
    const m = r.member;
    if (!m) return items;
    if (r.kind === 'pending') {
      if (canManage) items.push({ label: 'Change role', items: roleItems(r, m), testId: 'team-change-role' });
      if (canManage && m.invite?.hasLink) {
        items.push({ label: 'Resend invitation', disabled: m.invite.emailStatus === 'queued' && !m.invite.emailError, onClick: () => void resendInvitation(m.id), testId: 'team-resend' });
        items.push({ label: 'Copy invite link', onClick: () => void copyInvitationLink(m.id), testId: 'team-copy-link' });
      }
      if (canManage) items.push({ label: 'Withdraw invitation', danger: true, divider: true, onClick: () => setWithdrawing(m), testId: 'team-withdraw' });
      return items;
    }
    // Owners manage everyone; admins can't touch owners (CD-523). An owner may change their own role, as before.
    const editable = r.self ? isOwner : canManage && (isOwner || m.role !== 'Owner');
    if (editable) items.push({ label: 'Change role', items: roleItems(r, m), testId: 'team-change-role' });
    if (r.self) items.push({ label: 'Leave workspace', danger: true, divider: true, onClick: () => setLeaving(true), testId: 'team-leave' });
    else if (canManage && (isOwner || m.role !== 'Owner')) items.push({ label: 'Remove from workspace', danger: true, divider: true, onClick: () => setRemoving(m), testId: 'team-remove' });
    return items;
  };
  const dots = (r: TeamRow) => (
    // The ⋯ is its own control: a click on it doesn't open the row.
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <GlassMenu label={`Actions for ${r.name}`} items={menu(r)} buttonClass="emg-dots" testId="team-row-menu" menuTestId="team-row-menu-list" minWidth={200} />
    </span>
  );
  const person = (r: TeamRow) => (
    <span className="emt-person-text">
      <b>
        {r.name}
        {r.self && <span className="emt-you"> (you)</span>}
      </b>
      {r.jobTitle && <span className="emt-sub">{r.jobTitle}</span>}
    </span>
  );
  const face = (r: TeamRow) => (
    <span className="emg-face" aria-hidden="true">
      {r.kind === 'pending' && r.name === 'Invitation sent' ? '@' : initialsOf(r.name)}
    </span>
  );
  const mailState = (r: TeamRow) => {
    const invite = r.kind === 'pending' ? r.member?.invite : undefined;
    if (!invite) return null;
    const line = inviteEmailLine(invite);
    return <span className={'emt-mail-state invite-email-status' + (line.danger ? ' bad' : '')}>{line.text}</span>;
  };
  const statusTag = (r: TeamRow) => (
    <Tag tone={STATUS_TONE[r.status]} testId="team-status">
      {TEAM_STATUS_LABEL[r.status]}
    </Tag>
  );
  const rowKeys = (r: TeamRow) => ({
    'data-testid': 'team-row',
    'data-status': r.status,
    'data-employee': r.employeeId ?? undefined,
    'data-invite-email': r.kind === 'pending' ? r.email : undefined,
    onClick: () => open(r),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && e.target === e.currentTarget) open(r);
    },
    tabIndex: r.employeeId ? 0 : undefined,
  });

  return (
    <div className="emt-page">
      <div className="emt-bar">
        <StatusChip value={filter.statuses} onChange={(v) => patch('status', v)} />
        <ValueChip id="role" label="Role" allLabel="Any" value={filter.role} options={ROLE_OPTIONS} onPick={(v) => patch('role', v ? [v] : [])} />
        <ValueChip id="team" label="Team" allLabel="Any" value={filter.team} options={[...units.map((u) => ({ value: u.id, label: u.name })), { value: NO_TEAM, label: 'No team' }]} onPick={(v) => patch('team', v ? [v] : [])} />
        {changed && (
          <button type="button" className="fr-clear" data-testid="filter-clear" onClick={clear}>
            Clear
          </button>
        )}
        <span className="emt-bar-spacer" />
        <button type="button" className="gs-btn primary" data-testid="team-invite" onClick={() => set({ inviteOpen: true })}>
          Invite people
        </button>
      </div>
      <div className="gs-glass emt-card">
        {!rows.length ? (
          <div className="emt-empty" data-testid="filter-empty">
            <b>Nobody matches these filters.</b>
            <button type="button" className="gs-btn small" onClick={clear}>
              Clear
            </button>
          </div>
        ) : (
          <>
            <div className="emt-scroll">
              <table className="emt-table" data-testid="team-table">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Email</th>
                    <th>Team</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th className="end" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} {...rowKeys(r)}>
                      <td>
                        <span className="emt-person">
                          {face(r)}
                          {person(r)}
                        </span>
                      </td>
                      <td>
                        <span className="emt-email">
                          <span>{r.email}</span>
                          {mailState(r)}
                        </span>
                      </td>
                      <td className={r.unitName ? undefined : 'emt-muted'}>{r.unitName ?? '-'}</td>
                      <td className={r.role ? undefined : 'emt-muted'}>{r.role ?? '-'}</td>
                      <td>{statusTag(r)}</td>
                      <td className="end">{dots(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="emt-list" data-testid="team-list">
              {rows.map((r) => (
                <div key={r.key} className="emt-prow" {...rowKeys(r)} data-testid="team-block">
                  <div className="emt-prow-head">
                    {face(r)}
                    <span className="emt-person-text">
                      <b>
                        {r.name}
                        {r.self && <span className="emt-you"> (you)</span>}
                      </b>
                      <span className="emt-sub">{r.email}</span>
                    </span>
                    {dots(r)}
                  </div>
                  <div className="emt-tags">
                    {r.role && <Tag tone="grey">{r.role}</Tag>}
                    {statusTag(r)}
                    {r.unitName && <Tag tone="grey">{r.unitName}</Tag>}
                  </div>
                  {mailState(r)}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {removing && <RemoveMemberDialog member={removing} onClose={() => setRemoving(null)} />}
      {leaving && (
        <Confirm
          title={`Leave ${session.tenant.name}?`}
          text="You will need a new invitation to come back."
          confirmLabel="Leave"
          cancelLabel="Back"
          icon="lock"
          testId="team-leave-confirm"
          onCancel={() => setLeaving(false)}
          onConfirm={() => {
            setLeaving(false);
            removeMember(session.userId);
          }}
        />
      )}
      {withdrawing && (
        <Confirm
          title={`Withdraw the invitation to ${withdrawing.name === withdrawing.email ? withdrawing.email : withdrawing.name}?`}
          text="They are taken off the Org chart."
          confirmLabel="Withdraw"
          cancelLabel="Back"
          testId="team-withdraw-confirm"
          onCancel={() => setWithdrawing(null)}
          onConfirm={() => {
            const id = withdrawing.id;
            setWithdrawing(null);
            revokeInvitation(id);
            set((x) => ({ orgRev: x.orgRev + 1 }));
          }}
        />
      )}
    </div>
  );
}

/** The Status chip: several values at once (Active, Pending, Inactive), Active and Pending by default; at least one stays picked. */
function StatusChip({ value, onChange }: { value: readonly TeamStatus[]; onChange: (v: TeamStatus[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const isDefault = value.length === DEFAULT_STATUSES.length && DEFAULT_STATUSES.every((st) => value.includes(st));
  return (
    <>
      <button ref={ref} type="button" className={'fr-chip tog-chip' + (isDefault ? '' : ' on')} data-testid="filter-chip-status" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fr-chip-label">Status</span>
        <span className="fr-chip-val">{value.map((st) => TEAM_STATUS_LABEL[st]).join(', ')}</span>
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label="Status" className="fr-pop emg-chip-pop" testId="filter-pop-status" keepOnScroll>
          <div className="fr-list">
            {STATUSES.map((st) => {
              const on = value.includes(st);
              return (
                <button
                  key={st}
                  type="button"
                  className="fr-opt"
                  data-testid="filter-option"
                  data-value={st}
                  aria-pressed={on}
                  disabled={on && value.length === 1}
                  onClick={() => onChange(on ? value.filter((v) => v !== st) : STATUSES.filter((x) => x === st || value.includes(x)))}
                >
                  <span className="fr-opt-text">{TEAM_STATUS_LABEL[st]}</span>
                  <span className={'emg-tick' + (on ? ' on' : '')} aria-hidden>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12.5 4.5 4.5L19 7.5" />
                    </svg>
                  </span>
                </button>
              );
            })}
          </div>
        </Popover>
      )}
    </>
  );
}

/**
 * "Remove from workspace" (spec 4.8): the employee record stays, with no account, unless they also
 * left the company: then the Person page's Deactivate takes over (it removes the membership too, and
 * moves their reports).
 */
function RemoveMemberDialog({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const { session, removeMember } = useStore();
  const navigate = useNavigate();
  const [left, setLeft] = useState(false);
  const go = () => {
    onClose();
    if (left && member.employeeId) navigate(paths.employee(member.employeeId, { deactivate: true }));
    else removeMember(member.id);
  };
  return (
    <Modal title={`Remove ${member.name}?`} desc={`They lose access to ${session.tenant.name}. Their employee record stays, with no account.`} onClose={onClose} narrow testId="team-remove-dialog">
      {member.employeeId && (
        <label className="emi-check">
          <input type="checkbox" name="alsoLeft" checked={left} onChange={(e) => setLeft(e.target.checked)} data-testid="team-also-left" />
          {member.name} also left the company
        </label>
      )}
      {left && <div className="emi-hint-box">Next, their page asks for their last working day and who their reports move to.</div>}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Back
        </button>
        <button type="button" className="gs-btn primary" onClick={go} data-testid="team-remove-go">
          {left ? 'Continue to Deactivate' : 'Remove'}
        </button>
      </div>
    </Modal>
  );
}
