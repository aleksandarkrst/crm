import { useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../store/store';
import { useTerms } from '../store/terms';
import { ICONS, useCommands } from './commands';
import { currentModule } from './modules';
import { Popover } from './Popover';

/**
 * The header's "+" menu (CD-66, CD-80): creates a deal, contact, company, task or product from any
 * screen (on a deal's screen, a new task or contact is for that deal). While it is open, the
 * letter next to an item runs it. In the Projects module it is "Create in Projects" with that
 * module's own items (CD-229; Task and Work order join with CD-146 and CD-265); in Time off "Create in
 * Time off" with "Time off request" (CD-576), which no other module's menu has; in Employees "Create in
 * Employees" with "Invite people" for owners and admins (CD-590). With nothing to create (Time off without
 * an employee record, Employees for members) there is no "+".
 */
export function NewMenu() {
  const { session } = useStore();
  const terms = useTerms();
  const { pathname } = useLocation();
  const moduleId = currentModule(pathname, session.userId).id;
  const inProjects = moduleId === 'projects';
  const inTimeOff = moduleId === 'timeoff';
  const inEmployees = moduleId === 'employees';
  const own = inProjects ? 'projects' : inTimeOff ? 'timeoff' : inEmployees ? 'employees' : null;
  const items = useCommands().filter((c) => c.group === 'Create' && (own ? c.module === own : c.module !== 'timeoff' && c.module !== 'employees'));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);

  const pick = (i: number) => {
    // The + button gets focus back first: the modal the item opens returns it there on close (CD-490).
    ref.current?.focus();
    setOpen(false);
    items[i]!.run();
  };

  if (!items.length) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(0);
        setOpen(true);
      }
      return;
    }
    const byKey = items.findIndex((it) => it.key && it.key.toLowerCase() === e.key.toLowerCase());
    if (byKey >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      pick(byKey);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="new-menu" onKeyDown={onKeyDown}>
      <button
        ref={ref}
        type="button"
        className="round-btn new-menu-btn"
        data-testid="new-menu"
        aria-label="Create new"
        title="Create new"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setActive(0);
          setOpen(!open);
        }}
      >
        {open ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        ) : (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        )}
      </button>
      {open && (
        // Placed by the Popover so it stays on screen at phone width (CD-490).
        <Popover anchor={ref} onClose={() => setOpen(false)} className="menu-pop new-menu-pop" role="menu" label="Create new">
          {own && (
            <span className="caps-muted" style={{ display: 'block', padding: '6px 10px 4px' }}>
              Create in {inTimeOff ? 'Time off' : inEmployees ? 'Employees' : terms.Projects}
            </span>
          )}
          {items.map((it, i) => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              data-testid={it.id}
              className={i === active ? 'menu-item active' : 'menu-item'}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(i)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'var(--text-2)' }}>
                <path d={ICONS[it.icon]} />
              </svg>
              <span className="menu-item-title">{it.label}</span>
              <kbd className="kbd" style={{ marginLeft: 'auto' }} aria-label={`Shortcut ${it.key}`}>
                {it.key}
              </kbd>
            </button>
          ))}
        </Popover>
      )}
    </div>
  );
}
