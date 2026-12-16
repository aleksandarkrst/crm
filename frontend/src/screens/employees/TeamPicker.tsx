import { useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { Chevron } from '../../components/ui';
import type { ApiOrgLevel, ApiOrgUnit } from '../../lib/api';
import { orgError } from '../../store/org';
import { pickerEntries, type PickerOption } from '../../store/teamTable';
import { useStore } from '../../store/store';
import { useEscape } from '../settings/parts';

/**
 * The Team field (CD-590 "The Team picker", boards HRM-Team-Invite-Team and -NewTeam; the Person page
 * reuses it, CD-589): a glass dropdown showing the picked team with its department in grey, whose menu
 * has a search and only the lowest-level units, teams under their department, each with its lead and
 * how many people it has. With no units yet the menu offers to add the first team: it goes into the Org
 * chart at the lowest level, under the company, with no lead, and becomes the picked one.
 *
 * On the Person page (CD-589, board HRM-Person-Team) `noTeam` adds "No team" after a separator (picking it
 * empties the team, `onPick('')`), and the person's current unit is the field's value even when it is not
 * at the lowest level (a department's lead sits in the department): the menu doesn't list it.
 */
export function TeamPicker({
  units,
  levels,
  value,
  onPick,
  workspaceName,
  onCreated,
  open,
  setOpen,
  noTeam,
  testId = 'invite-team',
}: {
  units: ApiOrgUnit[];
  levels: ApiOrgLevel[];
  value: string | null;
  onPick: (unitId: string) => void;
  workspaceName: string;
  /** A team was added here: the caller reads the units again. */
  onCreated: (unit: ApiOrgUnit) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Offer "No team" last (the Person page keeps it for people who have none, CD-589). */
  noTeam?: boolean;
  /** The field's test id: `invite-team` in Invite, `emp-team` on the Person page. */
  testId?: string;
}) {
  const [q, setQ] = useState('');
  const { addTeam } = useStore();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const none = units.length === 0;
  const entries = pickerEntries(units, q);
  const picked = units.find((u) => u.id === value);
  const parent = picked?.parentId ? units.find((u) => u.id === picked.parentId) : undefined;
  const close = () => {
    setOpen(false);
    setQ('');
    setProblem(null);
  };
  // While the menu is open it is the top of the glass Escape stack: Escape closes it, not the dialog.
  useEscape(open, () => {
    close();
    ref.current?.focus();
  });
  const pick = (id: string) => {
    onPick(id);
    close();
  };
  const add = async () => {
    const trimmed = name.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    setProblem(null);
    try {
      // At the lowest level ("Team" by default), so it can be moved under a department later.
      const unit = await addTeam(trimmed, levels);
      setName('');
      onCreated(unit);
      pick(unit.id);
    } catch (err) {
      setProblem(orgError(err));
    } finally {
      setAdding(false);
    }
  };
  const option = (o: PickerOption, indented: boolean) => (
    <button key={o.id} type="button" role="option" aria-selected={o.id === value} className={'tp-opt' + (indented ? ' in' : '')} data-testid="team-picker-option" data-value={o.id} onClick={() => pick(o.id)}>
      <span className="tp-opt-text">
        <span className="tp-opt-name">{o.name}</span>
        <span className="tp-opt-sub">{o.sub}</span>
      </span>
      <span className="ok">
        <Icon name="check" size={13} />
      </span>
    </button>
  );
  return (
    <div className="gs-dd" style={{ width: '100%' }}>
      <button
        ref={ref}
        type="button"
        className="gs-ddb"
        style={{ width: '100%' }}
        data-testid={testId}
        data-value={value ?? ''}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Team: ${picked ? picked.name : noTeam ? 'No team' : 'not set'}`}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className={'v' + (picked || noTeam ? '' : ' gs-placeholder')}>
          {picked ? (
            <>
              {picked.name}
              {parent && <span className="tp-path"> in {parent.name}</span>}
            </>
          ) : noTeam ? (
            'No team'
          ) : none ? (
            'Pick or add a team'
          ) : (
            'Pick a team'
          )}
        </span>
        <Chevron />
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} className="gs-tokens nd-pop tp-menu-pop" label="Pick a team" testId="team-picker" keepOnScroll>
          {/* As wide as the field; 12 px is the menu's padding. */}
          <div className="tp-menu" style={{ width: Math.max(240, (ref.current?.offsetWidth ?? 332) - 12) }}>
            {none ? (
              <>
                <span className="tp-empty">No teams yet. Add the first one, or set up the Org chart.</span>
                <span className="tp-sep" role="separator" />
                <div className="tp-newrow">
                  <input
                    className="gs-input s"
                    value={name}
                    maxLength={100}
                    placeholder="Team name"
                    aria-label="Team name"
                    data-testid="team-new-name"
                    autoFocus
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void add();
                      }
                    }}
                  />
                  <button type="button" className="gs-btn primary small" disabled={!name.trim() || adding} data-testid="team-new-add" onClick={() => void add()}>
                    Add
                  </button>
                </div>
                {problem ? (
                  <span className="gs-error tp-new-hint" role="alert" data-testid="team-new-error">
                    {problem}
                  </span>
                ) : (
                  <span className="tp-new-hint">Goes into the Org chart under {workspaceName}, with no lead yet.</span>
                )}
              </>
            ) : (
              <>
                <input className="tp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teams" aria-label="Search teams" data-testid="team-picker-search" autoFocus />
                <div className="tp-list" role="listbox" aria-label="Teams">
                  {entries.map((e) =>
                    e.kind === 'option' ? (
                      option(e.option, false)
                    ) : (
                      <div key={`g:${e.name}:${e.options[0]?.id}`} role="group" aria-label={e.name}>
                        <span className="tp-grp">{e.name}</span>
                        {e.options.map((o) => option(o, true))}
                      </div>
                    ),
                  )}
                  {!entries.length && <span className="tp-none">No team matches.</span>}
                </div>
              </>
            )}
            {noTeam && (
              <>
                <span className="tp-sep" role="separator" />
                <button type="button" role="option" aria-selected={!value} className="tp-opt" data-testid="team-picker-none" onClick={() => pick('')}>
                  <span className="tp-opt-text">
                    <span className="tp-opt-name">No team</span>
                    <span className="tp-opt-sub">Shown under No team in the Org chart</span>
                  </span>
                  <span className="ok">
                    <Icon name="check" size={13} />
                  </span>
                </button>
              </>
            )}
          </div>
        </Popover>
      )}
    </div>
  );
}

/**
 * The info button after "Team" while the workspace has no Org chart yet (CD-590 board HRM-Team-Invite-NoOrg;
 * the Person page too, CD-589): a popover on how teams come from the Org chart, with Open Org chart and
 * Got it (which opens the picker, where the first team can be added).
 */
export function TeamInfo({ workspaceName, onOpenOrg, onGotIt }: { workspaceName: string; onOpenOrg: () => void; onGotIt: () => void }) {
  const [info, setInfo] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEscape(info, () => {
    setInfo(false);
    ref.current?.focus();
  });
  return (
    <>
      <button ref={ref} type="button" className="tp-i" aria-label="How teams work" aria-expanded={info} data-testid="team-info" onClick={() => setInfo(!info)}>
        {/* The outline info icon (Aleksandar, 15 Dec, CD-589): a ring with the "i" inside, all in the module's colour. */}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="11" x2="12" y2="16" />
          <circle cx="12" cy="7.8" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {info && (
        <Popover anchor={ref} onClose={() => setInfo(false)} className="gs-tokens nd-pop tp-pop" label="How teams work" testId="team-info-pop">
          <h3>Teams come from the Org chart</h3>
          <p>{workspaceName} has no teams yet. To set them up:</p>
          <ol>
            <li>Open Employees, Org chart.</li>
            <li>Add departments, and teams inside them if you need them.</li>
            <li>Give each one a lead. The lead becomes the manager of the people in it.</li>
          </ol>
          <p>You can also add a team right here. It goes into the Org chart under {workspaceName}, and you can move it later.</p>
          <div className="tp-pop-actions">
            <button
              type="button"
              className="gs-btn small"
              onClick={() => {
                setInfo(false);
                onOpenOrg();
              }}
            >
              Open Org chart
            </button>
            <button
              type="button"
              className="gs-btn primary small"
              onClick={() => {
                setInfo(false);
                onGotIt();
              }}
            >
              Got it
            </button>
          </div>
        </Popover>
      )}
    </>
  );
}
