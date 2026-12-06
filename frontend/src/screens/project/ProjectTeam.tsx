import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/icons';
import { type ApiDirectoryRow, orgApi } from '../../lib/orgApi';
import { type ApiProjectMember, projectsApi } from '../../lib/projectsApi';
import { loadOf } from '../../store/projectPage';
import { projectError } from '../../store/projects';
import { EMPTY, initialsOf } from '../../store/selectors';
import { useStore } from '../../store/store';
import { useTerms } from '../../store/terms';
import { Dropdown, Modal, RemoveX } from '../settings/parts';

/** The hours-a-week choices (design v2). */
const HOURS = [0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40];

/**
 * The Team tab (CD-271; the glass table since CD-565, board PR-Team): people from the org chart with
 * their role on the project, the hours a week they give it, and their load across every open project
 * ("36 h of 40 h, 90%", red over 100 %). The lead, owners and admins add and remove people and change
 * roles and hours; everyone else reads it.
 */
export function ProjectTeam({ projectId, team, canEdit, onChange }: { projectId: string; team: ApiProjectMember[] | null; canEdit: boolean; onChange: (team: ApiProjectMember[]) => void }) {
  const { flash } = useStore();
  const terms = useTerms();
  const [adding, setAdding] = useState(false);

  const save = async (change: () => Promise<ApiProjectMember[]>, done?: string) => {
    try {
      onChange(await change());
      if (done) flash(done);
    } catch (err) {
      flash(projectError(err), 7000, true);
    }
  };

  return (
    <div className="pj-tab" data-testid="project-team">
      <div className="pj-toolrow">
        <span className="pj-muted">People come from the org chart in Employees. Load adds up weekly hours across all open {terms.projects}.</span>
        {canEdit && (
          <span className="pj-toolrow-actions">
            <button type="button" className="gs-btn primary" data-testid="add-people" onClick={() => setAdding(true)}>
              Add people
            </button>
          </span>
        )}
      </div>
      <section className="gs-glass cl-card">
        {!team ? (
          <div className="cl-empty">Loading the team</div>
        ) : team.length === 0 ? (
          <div className="cl-empty">No one is on this {terms.project} yet.</div>
        ) : (
          <div className="cl-scroll pj-fit">
            <table className="cl-table pj-table pj-team">
              <thead>
                <tr>
                  <th>Person</th>
                  <th className="pj-c-team">Team</th>
                  <th>{terms.Project} role</th>
                  <th>Hours a week</th>
                  <th className="pj-c-load">Load, all {terms.projects}</th>
                  {canEdit && <th aria-label="Remove" />}
                </tr>
              </thead>
              <tbody>
                {team.map((m) => {
                  const l = loadOf(m);
                  return (
                    <tr key={m.employeeId} data-testid="team-row" data-employee={m.employeeId}>
                      <td>
                        <span className="pj-person">
                          <span className="gs-face pj-face" aria-hidden="true">
                            {initialsOf(m.name)}
                          </span>
                          <span className="cp-contact-text">
                            <b>{m.name}</b>
                            <span className="cp-sub">{m.active ? (m.jobTitle ?? '') : 'Left the company'}</span>
                          </span>
                        </span>
                      </td>
                      <td className="pj-muted pj-c-team">{m.team ?? EMPTY}</td>
                      <td>{canEdit ? <RoleField value={m.role ?? ''} onSave={(role) => void save(() => projectsApi.updateMember(projectId, m.employeeId, { role: role || null }))} /> : <span>{m.role || EMPTY}</span>}</td>
                      <td>
                        {canEdit ? (
                          <Dropdown
                            label="Hours a week"
                            value={String(m.hoursPerWeek)}
                            width={96}
                            testId="team-hours"
                            options={[...new Set([...HOURS, m.hoursPerWeek])].sort((a, b) => a - b).map((h) => ({ value: String(h), label: `${h} h` }))}
                            onChange={(v) => void save(() => projectsApi.updateMember(projectId, m.employeeId, { hoursPerWeek: Number(v) }))}
                          />
                        ) : (
                          <span>{m.hoursPerWeek} h</span>
                        )}
                      </td>
                      <td className="pj-c-load">
                        <span className={'pj-load' + (l.over ? ' over' : '')} data-testid="team-load">
                          <span>{l.text}</span>
                          <span className="pj-bar" aria-hidden="true">
                            <span style={{ width: `${Math.min(100, l.pct)}%` }} />
                          </span>
                        </span>
                      </td>
                      {canEdit && (
                        <td className="pj-x-cell">
                          <RemoveX label={`Remove ${m.name} from the ${terms.project}`} onClick={() => void save(() => projectsApi.removeMember(projectId, m.employeeId), `${m.name} removed from the ${terms.project}`)} />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {adding && (
        <AddPeopleDialog
          taken={new Set((team ?? []).map((m) => m.employeeId))}
          onClose={() => setAdding(false)}
          onAdd={async (ids) => {
            await save(() => projectsApi.addMembers(projectId, ids), ids.length === 1 ? `Added to the ${terms.project}` : `${ids.length} people added to the ${terms.project}`);
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

/** The role on the project: saves on blur or Enter; Escape puts the saved value back. */
function RoleField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const terms = useTerms();
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="gs-input s pj-role"
      aria-label={`${terms.Project} role`}
      placeholder={`Role on this ${terms.project}`}
      value={draft}
      maxLength={100}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onSave(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          // Only the field is undone, not the page around it.
          e.stopPropagation();
          setDraft(value);
        }
      }}
    />
  );
}

/** "Add people" (glass since CD-565): active employees not on the team yet, searchable, several at once. */
function AddPeopleDialog({ taken, onClose, onAdd }: { taken: Set<string>; onClose: () => void; onAdd: (ids: string[]) => Promise<void> }) {
  const terms = useTerms();
  const [people, setPeople] = useState<ApiDirectoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    orgApi
      .directory()
      .then((rows) => setPeople(rows.filter((r) => r.status !== 'inactive')))
      .catch((err: unknown) => setError(projectError(err)));
  }, []);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (people ?? []).filter((p) => !taken.has(p.id)).filter((p) => !needle || `${p.fullName} ${p.jobTitle ?? ''} ${p.unitName ?? ''}`.toLowerCase().includes(needle));
  }, [people, taken, q]);
  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Modal title="Add people" desc="Pick people from the org chart. Set their role and hours a week on the Team tab." onClose={onClose} testId="add-people-dialog">
      <input className="gs-input" autoFocus placeholder="Search by name, job title or team" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} data-testid="add-people-search" />
      <div className="gs-glass pj-pick-list" data-testid="add-people-list">
        {error ? (
          <div className="cp-empty gs-error">{error}</div>
        ) : !people ? (
          <div className="cp-empty">Loading people</div>
        ) : shown.length === 0 ? (
          <div className="cp-empty">{taken.size && !q ? `Everyone is on this ${terms.project} already.` : 'No one matches.'}</div>
        ) : (
          shown.map((p) => {
            const on = picked.has(p.id);
            return (
              <button key={p.id} type="button" className={'pj-pick' + (on ? ' on' : '')} role="checkbox" aria-checked={on} data-employee={p.id} onClick={() => toggle(p.id)}>
                <span className="pj-pick-box" aria-hidden="true">
                  <Icon name="check" size={12} />
                </span>
                <span className="gs-face pj-face" aria-hidden="true">
                  {initialsOf(p.fullName)}
                </span>
                <span className="cp-contact-text">
                  <b>{p.fullName}</b>
                  <span className="cp-sub">{[p.jobTitle, p.unitName].filter(Boolean).join(', ')}</span>
                </span>
              </button>
            );
          })
        )}
      </div>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="gs-btn primary"
          disabled={!picked.size || saving}
          data-testid="add-people-submit"
          onClick={async () => {
            setSaving(true);
            await onAdd([...picked]);
            setSaving(false);
          }}
        >
          {picked.size > 1 ? `Add ${picked.size} people` : `Add to ${terms.project}`}
        </button>
      </div>
    </Modal>
  );
}
