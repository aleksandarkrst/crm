import { useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import { Popover } from '../../components/Popover';
import { Chevron } from '../../components/ui';
import type { ApiOrgLevel, ApiOrgUnit } from '../../lib/api';
import { orgApi } from '../../lib/orgApi';
import { orgError } from '../../store/org';
import { pickerEntries, type PickerOption } from '../../store/teamTable';
import { useEscape } from '../settings/parts';

/**
 * The Team field (CD-590 "The Team picker", boards HRM-Team-Invite-Team and -NewTeam; the Person page
 * reuses it, CD-589): a glass dropdown showing the picked team with its department in grey, whose menu
 * has a search and only the lowest-level units, teams under their department, each with its lead and
 * how many people it has. With no units yet the menu offers to add the first team: it goes into the Org
 * chart at the lowest level, under the company, with no lead, and becomes the picked one.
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
}) {
  const [q, setQ] = useState('');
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
      // The lowest level ("Team" by default), so it can be moved under a department later.
      let lowest = [...levels].sort((a, b) => a.position - b.position).at(-1);
      if (!lowest) lowest = (await orgApi.createLevel('Team')).at(-1);
      if (!lowest) throw new Error('The Org chart has no levels');
      const { unit } = await orgApi.createUnit({ levelId: lowest.id, name: trimmed, parentId: null });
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
        data-testid="invite-team"
        data-value={value ?? ''}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Team: ${picked ? picked.name : 'not set'}`}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className={'v' + (picked ? '' : ' gs-placeholder')}>
          {picked ? (
            <>
              {picked.name}
              {parent && <span className="tp-path"> in {parent.name}</span>}
            </>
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
          </div>
        </Popover>
      )}
    </div>
  );
}
