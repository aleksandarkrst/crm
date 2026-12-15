import { createContext, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { paths } from '../lib/paths';
import { Modals } from '../modals/Modals';
import { overdueTasks } from '../store/selectors';
import { usePendingApprovals } from '../screens/timeoff/parts';
import { useStore } from '../store/store';
import { useTerms } from '../store/terms';
import { timeOffAccess } from '../store/timeOffTabs';
import { GettingStarted } from './GettingStarted';
import { CommandPalette } from './CommandPalette';
import { ConfirmHost } from './ConfirmDialog';
import { HeaderCenter, HeaderRight } from './HeaderTools';
import { Icon } from './icons';
import { Logo } from './Logo';
import { ICONS } from './commands';
import { currentModule, MODULES, navFor, type NavDef, rememberModule, routeModule } from './modules';
import { ModuleSwitcher, SWITCHER_KEYS } from './ModuleSwitcher';

/** Home (CD-288): the rail's first item in every module (and the Pultly mark); on phones, first under "More". */
const HOME: NavDef = { to: paths.home, label: 'Home', icon: ICONS.home };

const SETTINGS = {
  to: '/settings',
  label: 'Settings',
  icon: 'M19.14 12.94a7.07 7.07 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.03 7.03 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.59.24-1.13.56-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.63 8.84a.5.5 0 0 0 .12.64l2.03 1.58a7.07 7.07 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.12.22.39.3.61.22l2.39-.96c.5.38 1.04.7 1.63.94l.36 2.54c.04.24.25.42.5.42h3.84c.25 0 .46-.18.5-.42l.36-2.54c.59-.24 1.13-.56 1.63-.94l2.39.96c.22.08.49 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4Z',
};
const PROFILE_ICON = 'M12 11a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6ZM5 20c1.2-3.1 4-4.7 7-4.7s5.8 1.6 7 4.7';
/** The gap between sidebar items, and an item's height before one has been measured. */
const NAV_GAP = 6;
const NAV_ITEM_HEIGHT = 66;
const PHONE = '(max-width: 700px)';
/** Whether the screen at `pathname` is the page `to` (or one under it). */
const onPage = (pathname: string, to: string) => {
  const path = to.split('?')[0]!;
  return pathname === path || pathname.startsWith(path + '/');
};

/**
 * One sidebar item. `badge`: a count on the icon (overdue tasks on Today). `className`: where it
 * shows (`nav-desktop`: not in the phone bar; `nav-overflow`: under "More" on desktop).
 */
function NavItem({ to, label, icon, badge, badgeTitle = 'overdue', className = '' }: { to: string; label: string; icon: string; badge?: number; badgeTitle?: string; className?: string }) {
  return (
    <NavLink to={to} className={('nav-item ' + className).trim()} style={{ textDecoration: 'none', width: '100%' }}>
      {({ isActive }) => {
        const fg = isActive ? '#F5F7F6' : '#93A39B';
        return (
          <span className="nav-item-inner" style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, width: '100%', padding: '2px 0 4px', color: fg }}>
            <span className="nav-icon" style={{ width: 46, height: 42, borderRadius: 11, background: isActive ? 'var(--green-500)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke={fg} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d={icon} />
              </svg>
              {!!badge && (
                <span data-testid="nav-badge" title={`${badge} ${badgeTitle}`} style={{ position: 'absolute', top: 0, right: 14, minWidth: 17, height: 17, padding: '0 5px', borderRadius: 9, background: '#B42318', color: '#FFFFFF', fontSize: 10.5, fontWeight: 600, lineHeight: '17px', textAlign: 'center' }}>
                  {badge}
                </span>
              )}
            </span>
            <span className="nav-label" style={{ fontSize: 10.5, fontWeight: 500, letterSpacing: '0.01em', lineHeight: 1.2, textAlign: 'center' }}>{label}</span>
          </span>
        );
      }}
    </NavLink>
  );
}

/**
 * How many of `count` sidebar items fit in `nav` on desktop (CD-223): all of them, or as many as
 * fit next to a "More" item. Measured again whenever the sidebar's height changes. On phones (the
 * bottom bar) everything counts as fitting: the phone bar has its own "More".
 */
function useFit(nav: RefObject<HTMLElement | null>, count: number) {
  const [fit, setFit] = useState(count);
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    const measure = () => {
      if (window.matchMedia(PHONE).matches) return setFit(count);
      const item = el.querySelector<HTMLElement>('.nav-item:not(.nav-overflow)');
      const h = item?.offsetHeight || NAV_ITEM_HEIGHT;
      const room = el.clientHeight;
      if (count * h + (count - 1) * NAV_GAP <= room) return setFit(count);
      setFit(Math.max(0, Math.floor((room + NAV_GAP) / (h + NAV_GAP)) - 1));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [nav, count]);
  return Math.min(fit, count);
}

/**
 * The sidebar (CD-223): the Pultly mark (home), the module switcher showing the module you're in,
 * that module's pages, and Settings at the bottom. Each module is its own app: the sidebar shows
 * only its pages; those that don't fit go under "More". On phones it is the bottom bar (CD-70).
 */
function Sidebar() {
  const { s, session, canEditWorkspace } = useStore();
  const { pathname } = useLocation();
  // The profile name follows edits on the Profile screen; the session name is the signed-in user.
  const name = s.profile.name || session.userName;
  const overdue = overdueTasks(s, session.userId).length;
  const module = currentModule(pathname, session.userId);
  const terms = useTerms();
  const items = [HOME, ...navFor(module, session.tenant.role, s.visitScope.seesTeam, terms)];
  // Settings and the profile keep the module you came from.
  const own = routeModule(pathname);
  useEffect(() => {
    if (own) rememberModule(session.userId, own);
  }, [own, session.userId]);
  const nav = useRef<HTMLElement>(null);
  const fit = useFit(nav, items.length);
  const [switcher, setSwitcher] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Closing hands focus back to the switcher button (when it's on screen: not on phones).
  const closeSwitcher = useCallback(() => {
    setSwitcher(false);
    if (trigger.current?.offsetParent) trigger.current.focus();
  }, []);
  // ⌘J / Ctrl J opens (and closes) the module switcher from anywhere (CD-214).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setSwitcher((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <aside className="app-sidebar" style={{ width: 96, flex: '0 0 96px', background: 'var(--forest)', color: '#F5F7F6', padding: '18px 8px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, position: 'sticky', top: 0, height: '100vh', zIndex: 10 }}>
      <div className="nav-desktop side-top">
        <Link to={paths.home} className="ws-logo" aria-label="Pultly home" title="Home">
          <Logo height={26} onDark wordmark={false} />
        </Link>
        <button
          ref={trigger}
          type="button"
          className="mod-trigger"
          data-testid="module-switcher"
          data-current-module={module.id}
          title={`${session.tenant.name} · modules and workspaces (${SWITCHER_KEYS})`}
          aria-label={`${module.name}: switch module or workspace`}
          aria-haspopup="dialog"
          aria-expanded={switcher}
          onClick={() => (switcher ? closeSwitcher() : setSwitcher(true))}
        >
          <span className="mod-trigger-tile">
            <Icon name={module.icon} size={18} />
          </span>
          <span className="mod-trigger-name">
            <span className="mod-trigger-text">{module.name}</span>
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </button>
      </div>
      {switcher && <ModuleSwitcher onClose={closeSwitcher} trigger={trigger} />}
      <nav ref={nav} aria-label={module.name} className="side-nav" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: NAV_GAP, width: '100%', flex: '1 1 0', minHeight: 0 }}>
        {items.map((n, i) => (
          <NavItem key={n.to} {...n} badge={n.to === paths.today ? overdue : undefined} badgeTitle="of your tasks overdue" className={(n.phone ? '' : 'nav-desktop ') + (i >= fit ? 'nav-overflow' : '')} />
        ))}
        {fit < items.length && <SideMore items={items.slice(fit)} />}
        <MoreMenu name={name} items={items.filter((n) => !n.phone)} onModules={() => setSwitcher(true)} />
      </nav>
      {/* Workspace settings: owners and admins only; members don't see it (CD-523). */}
      {canEditWorkspace && (
        <div className="nav-desktop" style={{ width: '100%' }}>
          <NavItem {...SETTINGS} />
        </div>
      )}
    </aside>
  );
}

/**
 * Desktop (CD-223): the sidebar's pages that don't fit, behind a "⋯ More" item that opens a menu
 * to its right (the phone sheet's look). Arrow keys move between the pages; Escape or an outside
 * click closes it.
 */
function SideMore({ items }: { items: NavDef[] }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const active = items.some((n) => onPage(pathname, n.to));
  const fg = active || open ? '#F5F7F6' : '#93A39B';
  const close = useCallback((focus: boolean) => {
    setOpen(false);
    if (focus) button.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    pop.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!pop.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open, close]);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const links = Array.from(pop.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
    const at = links.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? links.length - 1 : (at + (e.key === 'ArrowUp' ? -1 : 1) + links.length) % links.length;
    links[next]?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="side-more nav-desktop"
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="sidebar-more"
        title={items.map((n) => n.label).join(', ')}
        onClick={() => (open ? close(false) : setOpen(true))}
        style={{ color: fg }}
      >
        <span className="nav-icon" style={{ background: active ? 'var(--green-500)' : 'transparent' }}>
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke={fg} strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />
          </svg>
        </span>
        <span className="nav-label">More</span>
      </button>
      {open && (
        <div ref={pop} className="side-more-pop" role="menu" aria-label="More pages" data-testid="sidebar-more-pop" onKeyDown={onKeyDown}>
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} className="menu-item" role="menuitem" onClick={() => close(false)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={n.icon} />
              </svg>
              <span className="menu-item-title">{n.label}</span>
            </NavLink>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Phones only (CD-70): the bottom bar holds the module's everyday screens; "More" opens a sheet
 * with its other pages, Settings, the profile, the module switcher (a bottom sheet there, CD-214)
 * and the workspace switch. Hidden on wider screens by CSS.
 */
function MoreMenu({ name, items, onModules }: { name: string; items: NavDef[]; onModules: () => void }) {
  const { session, canEditWorkspace } = useStore();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const more = [...items, ...(canEditWorkspace ? [SETTINGS] : []), { to: paths.profile, label: `Profile · ${name}`, icon: PROFILE_ICON }];
  const active = more.some((n) => onPage(pathname, n.to));
  const fg = active || open ? '#F5F7F6' : '#93A39B';
  const others = session.tenants.filter((t) => t.id !== session.tenant.id);
  const navigate = useNavigate();
  return (
    <>
      <button type="button" className="nav-more" aria-expanded={open} aria-label="More" data-testid="nav-more" onClick={() => setOpen(!open)} style={{ color: fg }}>
        <span className="nav-icon" style={{ background: active ? 'var(--green-500)' : 'transparent' }}>
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke={fg} strokeWidth="1.7" strokeLinecap="round">
            <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />
          </svg>
        </span>
        <span className="nav-label">More</span>
      </button>
      {open && (
        <>
          <div className="more-backdrop" onClick={() => setOpen(false)} />
          <div className="more-sheet" role="menu" data-testid="more-sheet">
            {more.map((n) => (
              <NavLink key={n.to} to={n.to} className="menu-item" role="menuitem" onClick={() => setOpen(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d={n.icon} />
                </svg>
                <span className="menu-item-title">{n.label}</span>
              </NavLink>
            ))}
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              data-testid="more-modules"
              onClick={() => {
                setOpen(false);
                onModules();
              }}
            >
              <Icon name="apps" size={18} />
              <span className="menu-item-title">Modules and workspaces</span>
            </button>
            <div className="menu-divider" />
            <div className="caps-muted menu-label">Workspace · {session.tenant.name}</div>
            {others.map((t) => (
              <button key={t.id} type="button" className="menu-item" role="menuitem" onClick={() => {
                  // Every workspace switch lands on Home (CD-288).
                  navigate(paths.home);
                  session.switchTenant(t.id);
                }}>
                <span className="menu-item-title">Switch to {t.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** The modules drawn in the glass shell: the CRM (CD-530), Projects (CD-564), Timesheet (CD-571) and Time off (CD-576). */
type GlassModule = 'crm' | 'projects' | 'timesheet' | 'timeoff' | 'employees';

/**
 * What differs between the glass modules, one entry each, so the next module is one more entry:
 * the background blobs, the body class that recolours the page and what it portals (Projects blue
 * `pj-mod`, Timesheet amber `ts-mod`; the CRM stays green), whether the top bar has the "+" (Timesheet
 * has nothing to create, CD-571), the shell's extra class and the sidebar's test id.
 */
interface GlassConfig {
  blobs: CSSProperties[];
  body?: string;
  create: boolean;
  className?: string;
  testId: string;
}
const GLASS: Record<GlassModule, GlassConfig> = {
  crm: {
    blobs: [
      { width: 560, height: 560, left: -160, top: -200, background: 'var(--gs-blob-2)', opacity: 0.6 },
      { width: 440, height: 440, right: -100, top: 40, background: 'var(--lime)', opacity: 0.3 },
      { width: 520, height: 380, left: '35%', bottom: -200, background: 'var(--gs-blob-3)', opacity: 0.4 },
    ],
    create: true,
    testId: 'crm-sidebar',
  },
  // Blue top left, green top right, purple at the bottom (CD-564).
  projects: {
    blobs: [
      { width: 560, height: 560, left: -160, top: -200, background: 'var(--pj-blob-1)', opacity: 0.55 },
      { width: 440, height: 440, right: -100, top: 60, background: 'var(--gs-blob-2)', opacity: 0.5 },
      { width: 520, height: 380, left: '35%', bottom: -200, background: 'var(--pj-blob-3)', opacity: 0.45 },
    ],
    body: 'pj-mod',
    create: true,
    className: 'pj-gs',
    testId: 'projects-sidebar',
  },
  // Amber top left, green on the right, blue at the bottom (CD-571).
  timesheet: {
    blobs: [
      { width: 560, height: 560, left: -160, top: -200, background: 'var(--ts-blob-1)', opacity: 0.5 },
      { width: 440, height: 440, right: -100, top: 60, background: 'var(--gs-blob-2)', opacity: 0.55 },
      { width: 520, height: 380, left: '35%', bottom: -200, background: 'var(--gs-blob-3)', opacity: 0.4 },
    ],
    body: 'ts-mod',
    create: false,
    className: 'ts-gs',
    testId: 'timesheet-sidebar',
  },
  // Amber top left, green on the right, blue at the bottom, the page teal (CD-576, board TO-My).
  timeoff: {
    blobs: [
      { width: 520, height: 520, left: -140, top: -180, background: 'var(--to-blob-1)', opacity: 0.5 },
      { width: 480, height: 480, right: -120, top: 120, background: 'var(--gs-blob-2)', opacity: 0.55 },
      { width: 520, height: 380, left: '35%', bottom: -200, background: 'var(--gs-blob-3)', opacity: 0.4 },
    ],
    body: 'to-mod',
    create: true,
    className: 'to-gs',
    testId: 'timeoff-sidebar',
  },
  // Pink top left, purple on the right, blue at the bottom (CD-590, board HRM-Team). The + is for owners and admins only (Invite people).
  employees: {
    blobs: [
      { width: 560, height: 560, left: -160, top: -200, background: 'var(--em-blob-1)', opacity: 0.5 },
      { width: 440, height: 440, right: -100, top: 40, background: 'var(--em-blob-2)', opacity: 0.4 },
      { width: 520, height: 380, left: '35%', bottom: -200, background: 'var(--em-blob-3)', opacity: 0.35 },
    ],
    body: 'em-mod',
    create: true,
    className: 'em-gs',
    testId: 'employees-sidebar',
  },
};

/** The glass module a screen is in (the CRM's, CD-530, Projects', CD-564, Timesheet's, CD-571, Time off's, CD-576, or Employees', CD-590): Screen then draws the glass top bar. */
const GlassCrm = createContext<GlassModule | null>(null);
export const useGlassCrm = () => useContext(GlassCrm) !== null;

/**
 * Whether the sidebar row `to` is lit: an opportunity is under Pipeline, a meeting under Meetings. An
 * admin entering time for someone (`/timesheet?employee=`) came from Approvals, so Approvals is lit
 * there, not Timesheet (CD-571). The unlinked Workload page lights none. A Person page lights the list it
 * opens from (CD-589): Team for Admins and the owner, the Org chart for the others, who can't open Team.
 */
const navOn = (pathname: string, search: string, to: string, admin: boolean) => {
  if (onPage(pathname, '/people')) return to === (admin ? paths.team() : paths.org());
  if (pathname === paths.timesheet() && new URLSearchParams(search).has('employee')) return to === paths.approvals();
  // My time off is /timeoff, the parent of Time off's other pages (CD-576): lit on its own route only.
  if (to === paths.timeOff()) return pathname === to;
  return onPage(pathname, to) || (to === paths.pipeline && onPage(pathname, '/deals')) || (to === paths.calendar() && onPage(pathname, '/meetings'));
};

/**
 * A module's glass shell (CD-530 "Shared shell", built with CD-531; Projects since CD-564): the glass
 * sidebar (the logo tile back to Home, the module's name and the workspace, its pages, the current
 * one a white pill) and the page beside it; each screen's Screen draws the glass top bar. The
 * settings areas' `.gs` styles, so below 900 px the sidebar is a row of icons above the page. In
 * Projects the page is blue and in Timesheet amber: the module's body class (`pj-mod`, `ts-mod`)
 * points the green tokens at its colour for the page and for what it portals (menus, dialogs, the
 * + menu); the sidebar stays green.
 */
function GlassShell({ id }: { id: GlassModule }) {
  const { s, session } = useStore();
  const { pathname, search } = useLocation();
  const config = GLASS[id];
  const terms = useTerms();
  const module = MODULES.find((m) => m.id === id)!;
  // Time off's managers' pages follow the caller's own access, as its routes do (CD-576); Decisions only in Serbia.
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const timeOffManager = id === 'timeoff' && timeOffAccess({ admin, access: s.people.access, country: s.workspace?.country }).approvals;
  // Projects and Tasks are the workspace's words (CD-143).
  const items = navFor(module, session.tenant.role, id === 'timeoff' ? timeOffManager : s.visitScope.seesTeam, terms, s.workspace?.country);
  const name = id === 'projects' ? terms.Projects : module.name;
  const overdue = overdueTasks(s, session.userId).length;
  // Time off's Approvals carries the count of requests waiting for the caller (CD-576, as before the redesign).
  const waiting = usePendingApprovals(timeOffManager);
  useEffect(() => rememberModule(session.userId, module), [session.userId, module]);
  // Before the first paint, so a Projects or Timesheet page never flashes green (review on #270).
  const bodyClass = config.body;
  useLayoutEffect(() => {
    if (!bodyClass) return;
    document.body.classList.add(bodyClass);
    return () => document.body.classList.remove(bodyClass);
  }, [bodyClass]);
  // ⌘J / Ctrl J opens the module switcher (CD-214); Home's tiles and Ctrl K reach the other modules too.
  const [switcher, setSwitcher] = useState(false);
  // The glass shell has no switcher button, so there is no trigger to leave out of "click outside closes it".
  const noTrigger = useRef<HTMLElement>(null);
  // Closing it puts focus back where it was when Ctrl J opened it, as the button does elsewhere.
  const before = useRef<HTMLElement | null>(null);
  const closeSwitcher = useCallback(() => {
    setSwitcher(false);
    const el = before.current;
    before.current = null;
    if (el?.isConnected) el.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setSwitcher((open) => {
          if (!open) before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          return !open;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <GlassCrm.Provider value={id}>
      <div className={'gs crm-gs' + (config.className ? ` ${config.className}` : '')}>
        {config.blobs.map((b, i) => (
          <span key={i} className="gs-blob" aria-hidden="true" style={b} />
        ))}
        <aside className="gs-side gs-glass" aria-label={name} data-testid={config.testId}>
          <div className="gs-side-head">
            <Link className="gs-home" to={paths.home} aria-label="Back to Home" title="Home">
              <span className="mark" aria-hidden="true">
                <Logo height={14} onDark wordmark={false} />
              </span>
              <span className="back" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 12H5M11 6l-6 6 6 6" />
                </svg>
              </span>
            </Link>
            <div className="gs-side-who">
              <b>{name}</b>
              <span>{session.tenant.name}</span>
            </div>
          </div>
          <nav className="gs-nav" aria-label={`${name} pages`}>
            {items.map((n) => {
              const on = navOn(pathname, search, n.to, admin);
              // Overdue to-dos on the CRM's Today; Projects' items have no counts (CD-564); Time off's Approvals its waiting requests (CD-576).
              const badge = n.to === paths.today ? overdue : n.to === paths.timeOffApprovals() ? waiting : 0;
              const badgeTitle = n.to === paths.today ? `${badge} of your tasks overdue` : `${badge} waiting for approval`;
              return (
                <Link key={n.to} to={n.to} className={'gs-nav-row' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} title={n.label}>
                  <span className="ic">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={n.icon} />
                    </svg>
                  </span>
                  <span className="label">{n.label}</span>
                  {badge > 0 && (
                    <span className="crm-nav-badge" data-testid="nav-badge" title={badgeTitle}>
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </aside>
        <div className="gs-main crm-main">
          <Outlet />
        </div>
        {/* Anchored to the sidebar, so the switcher opens beside it as it does in the other modules. */}
        {switcher && (
          <div className="crm-switcher">
            <ModuleSwitcher onClose={closeSwitcher} trigger={noTrigger} />
          </div>
        )}
      </div>
    </GlassCrm.Provider>
  );
}

export function Layout() {
  const { s, set } = useStore();
  const { pathname } = useLocation();
  // Home has no sidebar (CD-288, as in its design): its tiles are the way into the modules.
  const home = pathname === paths.home;
  // Workspace settings is an area of its own with its own sidebar (CD-524, design G-Settings).
  // Profile settings (CD-525) is the same kind of area, in the same glass shell.
  const settings = pathname.startsWith('/settings/') || pathname === paths.profile || pathname.startsWith(paths.profile + '/');
  // The CRM's pages are in the glass shell (CD-530), and so are Projects' (CD-564) and Timesheet's (CD-571).
  const own = !home && !settings ? routeModule(pathname)?.id : undefined;
  const shell: GlassModule | null = own && own in GLASS ? (own as GlassModule) : null;
  const crm = !!shell;
  const full = home || settings;
  const glass = settings || crm;
  // Ctrl K / ⌘K opens (and closes) the command palette from anywhere (CD-80).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        set((x) => ({ paletteOpen: !x.paletteOpen }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [set]);
  return (
    <div style={{ display: 'flex', minHeight: '100vh', color: 'var(--ink)', background: 'var(--white)' }}>
      {!full && !crm && <Sidebar />}
      <main className={'app-main' + (full || crm ? ' app-main-full' : '')} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {shell ? (
          <GlassShell key={shell} id={shell} />
        ) : (
          <>
            {!settings && <GettingStarted />}
            <Outlet />
          </>
        )}
      </main>
      <Modals />
      {s.paletteOpen && <CommandPalette />}
      {s.toast &&
        (glass ? (
          // The glass areas' toast is the design's dark pill with a green check (CD-524, CD-525, CD-530).
          <div className={'toast toast-glass' + (s.toastError ? ' error' : '')} role={s.toastError ? 'alert' : 'status'}>
            {!s.toastError && <Icon name="check" size={14} />}
            {s.toast}
            {/* Undo after ticking a to-do on Today (CD-532). */}
            {s.toastAction && (
              <button type="button" className="toast-action" data-testid="toast-action" onClick={s.toastAction.run}>
                {s.toastAction.label}
              </button>
            )}
          </div>
        ) : (
          <div className="toast">
            {s.toast}
            {s.toastAction && (
              <button type="button" className="toast-action" data-testid="toast-action" onClick={s.toastAction.run}>
                {s.toastAction.label}
              </button>
            )}
          </div>
        ))}
      <ConfirmHost />
    </div>
  );
}

/**
 * Header + content frame for one screen (CD-80): the screen's name on the left ("Companies /
 * Company" on a record, with a link back), search and "+" in the middle, notifications and the
 * account menu on the right. Records show their own name in the page, not in the header.
 */
export function Screen({ title, parent, children }: { title: string; parent?: { label: string; to: string }; children: ReactNode }) {
  const glassModule = useContext(GlassCrm);
  const header = useRef<HTMLElement>(null);
  // The header sticks to the top of the window; what sticks below it (the minutes toolbar, CD-378)
  // reads its height from --screen-header-h, which changes on phones and when the header wraps.
  useLayoutEffect(() => {
    const el = header.current;
    if (!el) return;
    const root = document.documentElement;
    // Its sticky offset counts too: the CRM's glass bar sticks 12 px below the top (CD-531).
    const publish = () => root.style.setProperty('--screen-header-h', `${el.offsetHeight + (parseFloat(getComputedStyle(el).top) || 0)}px`);
    publish();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    watch?.observe(el);
    return () => {
      watch?.disconnect();
      root.style.removeProperty('--screen-header-h');
    };
  }, []);
  if (glassModule)
    // The CRM's glass top bar (CD-530): the page title (on a record page the list's name), the search
    // and + in the middle (not in Timesheet, CD-571), the bell and the avatar on the right.
    return (
      <>
        <header ref={header} className="gs-topbar gs-glass crm-topbar">
          <h1>{parent ? parent.label : title}</h1>
          <HeaderCenter create={GLASS[glassModule].create} />
          <HeaderRight />
        </header>
        {/* The Get started checklist (CD-115) under the top bar, as the glass pages have it. */}
        <GettingStarted />
        <div className="screen-content crm-content">{children}</div>
      </>
    );
  return (
    <>
      <header ref={header} className="screen-header">
        <div className="header-title">
          {parent && (
            <>
              <Link to={parent.to} className="crumb-link header-parent">
                {parent.label}
              </Link>
              <span className="header-sep" aria-hidden>
                /
              </span>
            </>
          )}
          <h1>{title}</h1>
        </div>
        <HeaderCenter />
        <HeaderRight />
      </header>
      <div className="screen-content" style={{ padding: '18px 30px 44px', flex: 1, background: 'var(--white)' }}>
        {children}
      </div>
    </>
  );
}
