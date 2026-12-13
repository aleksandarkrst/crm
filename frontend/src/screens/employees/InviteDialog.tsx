import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Popover } from '../../components/Popover';
import { paths } from '../../lib/paths';
import { useTeamDirectory } from '../../store/org';
import { managerHint, placementNote } from '../../store/teamTable';
import { useStore } from '../../store/store';
import { Dropdown, Modal, useEscape } from '../settings/parts';
import { TeamPicker } from './TeamPicker';

const ROLES = [
  { value: 'member' as const, label: 'Member' },
  { value: 'admin' as const, label: 'Admin' },
];

/**
 * Invite people (CD-590, boards HRM-Team-Invite, -Team, -NoOrg, -NewTeam): names, email, role and the
 * team they join, whose lead becomes their manager. Opened by the Team page, the Employees + menu, the
 * palette and `?invite=1` (`s.inviteOpen`). The worker emails the link (CD-7); the success view shows it
 * to copy as a fallback. Employees is always on, so the Team field always shows and is required.
 */
export function InviteDialog() {
  const { s, set, session, inviteMember } = useStore();
  const navigate = useNavigate();
  const { data, error, reload } = useTeamDirectory(true);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [unitId, setUnitId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [info, setInfo] = useState(false);
  const infoRef = useRef<HTMLButtonElement>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [teamNote, setTeamNote] = useState<string | null>(null);
  const close = () => set({ inviteOpen: false });
  useEscape(info, () => {
    setInfo(false);
    infoRef.current?.focus();
  });
  const units = data?.units ?? [];
  const noOrg = !!data && units.length === 0;
  const names = new Map((data?.employees ?? []).map((e) => [e.id, e.fullName]));
  const hint = unitId ? managerHint(unitId, units, names, s.workspace?.ceoEmployeeId ?? null) : '';
  const ready = /^\S+@\S+\.\S+$/.test(email.trim()) && !!firstName.trim() && !!lastName.trim() && !!unitId;
  const send = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const made = await inviteMember(email.trim(), role, { firstName: firstName.trim(), lastName: lastName.trim() }, unitId ?? undefined);
    setBusy(false);
    if (!made) return;
    setLink(made.link);
    setTeamNote(placementNote(made.placed, firstName.trim()));
  };
  const copy = () =>
    navigator.clipboard
      .writeText(link!)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));

  if (link)
    return (
      <Modal title="Invite people" onClose={close} testId="invite-dialog">
        <div className="emi-done">
          <div className="emi-hint-box">We are emailing an invitation to {email.trim()}. The Team list shows when it has been sent, and you can resend it or copy the link from there.</div>
          {teamNote && (
            <div className="emi-hint-box" data-testid="invite-team-note">
              {teamNote}
            </div>
          )}
          <label className="gs-label">
            <span>Or send them the link yourself</span>
            <input className="gs-input" readOnly value={link} data-testid="invite-link" onFocus={(e) => e.target.select()} />
          </label>
        </div>
        <div className="gs-sheet-actions">
          <button type="button" className="gs-btn" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
          <button type="button" className="gs-btn primary" onClick={close} data-testid="invite-done">
            Done
          </button>
        </div>
      </Modal>
    );

  return (
    <Modal
      title="Invite people"
      desc={`They join ${session.tenant.name} and see the same pipeline. The email greets them by first name; the link works once, for this email address, for 7 days.`}
      onClose={() => !busy && close()}
      testId="invite-dialog"
    >
      <div className="emi-form">
        <div className="emi-names">
          <label className="gs-label">
            <span>
              First name<span className="gs-req">*</span>
            </span>
            <input className="gs-input" autoFocus placeholder="Ana" value={firstName} maxLength={100} onChange={(e) => setFirstName(e.target.value)} data-testid="invite-first-name" />
          </label>
          <label className="gs-label">
            <span>
              Last name<span className="gs-req">*</span>
            </span>
            <input className="gs-input" placeholder="Petrović" value={lastName} maxLength={100} onChange={(e) => setLastName(e.target.value)} data-testid="invite-last-name" />
          </label>
        </div>
        <label className="gs-label">
          <span>
            Email<span className="gs-req">*</span>
          </span>
          <input className="gs-input" type="email" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="invite-email" />
        </label>
        <div className="gs-label">
          <span>Role</span>
          <Dropdown label="Role" value={role} width="100%" options={ROLES} onChange={setRole} testId="invite-role" />
        </div>
        <div className="gs-label">
          <span className="emi-label-row">
            <span>
              Team<span className="gs-req">*</span>
            </span>
            {noOrg && (
              <button ref={infoRef} type="button" className="tp-i" aria-label="How teams work" aria-expanded={info} data-testid="team-info" onClick={() => setInfo(!info)}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 11v6M12 7.5v.01" />
                </svg>
              </button>
            )}
          </span>
          {data ? (
            <TeamPicker
              units={units}
              levels={data.levels}
              value={unitId}
              onPick={setUnitId}
              workspaceName={session.tenant.name}
              onCreated={() => {
                set((x) => ({ orgRev: x.orgRev + 1 }));
                void reload();
              }}
              open={pickerOpen}
              setOpen={setPickerOpen}
            />
          ) : error ? (
            <span className="gs-error" role="alert">
              {error}
            </span>
          ) : (
            <span className="tp-hint">Loading teams…</span>
          )}
          {hint && (
            <span className="tp-hint" data-testid="invite-team-hint">
              {hint}
            </span>
          )}
        </div>
      </div>
      {info && (
        <Popover anchor={infoRef} onClose={() => setInfo(false)} className="gs-tokens nd-pop tp-pop" label="How teams work" testId="team-info-pop">
          <h3>Teams come from the Org chart</h3>
          <p>{session.tenant.name} has no teams yet. To set them up:</p>
          <ol>
            <li>Open Employees, Org chart.</li>
            <li>Add departments, and teams inside them if you need them.</li>
            <li>Give each one a lead. The lead becomes the manager of the people in it.</li>
          </ol>
          <p>You can also add a team right here. It goes into the Org chart under {session.tenant.name}, and you can move it later.</p>
          <div className="tp-pop-actions">
            <button
              type="button"
              className="gs-btn small"
              onClick={() => {
                setInfo(false);
                close();
                navigate(paths.org());
              }}
            >
              Open Org chart
            </button>
            <button
              type="button"
              className="gs-btn primary small"
              onClick={() => {
                setInfo(false);
                setPickerOpen(true);
              }}
            >
              Got it
            </button>
          </div>
        </Popover>
      )}
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" disabled={busy} onClick={close}>
          Back
        </button>
        <button type="button" className="gs-btn primary" disabled={!ready || busy} title={!unitId ? 'Pick or add a team first' : undefined} onClick={() => void send()} data-testid="invite-send">
          {busy ? 'Inviting…' : 'Send invitation'}
        </button>
      </div>
    </Modal>
  );
}

