import { VISIT_PLANS_ENABLED } from '../lib/features';
import { paths } from '../lib/paths';
import type { Terms } from '../store/terms';
import type { IconName } from './icons';

/**
 * Why a module can't be picked: not built yet, not for your role, turned off for this workspace
 * (CD-279, Settings → General → Modules), or (later, with plans) not in your plan.
 */
export type LockReason = 'soon' | 'role' | 'off' | 'plan';
export const LOCK_LABEL: Record<LockReason, string> = { soon: 'Coming soon', role: 'Owners and admins', off: 'Not in this workspace', plan: 'Not in your plan' };

/**
 * The modules a workspace turns on or off (the API's `modules`); Workspace settings is always there.
 * Workforce was split into Employees, Timesheet and Time off (CD-521).
 */
export const WORKSPACE_MODULES = ['planning', 'crm', 'projects', 'employees', 'timesheet', 'timeoff', 'finance', 'reporting'] as const;
export type WorkspaceModule = (typeof WORKSPACE_MODULES)[number];

/** One page in a module's sidebar (CD-223). */
export interface NavDef {
  to: string;
  label: string;
  /** A 24×24 stroke path. */
  icon: string;
  /** In the bottom bar on phones; the others are under "More" there (CD-70). */
  phone?: boolean;
  /** Owners, admins and managers (people who see their team) only: Reports (CD-135, CD-142). */
  managers?: boolean;
  /** Owners and admins only: Team (CD-521), as Members was in Settings (CD-523). */
  admins?: boolean;
  /** Owners and admins of a workspace whose country is Serbia: Time off's Decisions (vacation decisions exist only there, CD-167, CD-576). */
  serbianAdmins?: boolean;
  /** The label is the workspace's name for projects or tasks (CD-143). */
  term?: 'Projects' | 'Tasks';
}

export interface ModuleDef {
  id: string;
  name: string;
  description: string;
  icon: IconName;
  /** Where picking it goes; none while the module isn't built. */
  to?: string;
  /** The screens that belong to it (path prefixes): it is the current module there. */
  screens: string[];
  /** Its own sidebar: each module is its own app (CD-223). */
  nav: NavDef[];
  /** Owners and admins only. */
  managers?: boolean;
  /**
   * Workspace settings (CD-279, CD-280): a tile that opens Settings, always there (not turned on or
   * off). Settings keeps the sidebar of the module it was opened from, so it owns no screens.
   */
  settings?: boolean;
  /** More words "Find a module" on Home matches (CD-288), besides the name and the description. */
  keywords?: string;
  /** Home's second group, "Planning and management, a few times a year" (CD-288); the rest is daily work. */
  planning?: boolean;
}

/** The CRM's pages, in the redesign's sidebar order (CD-530): Overview, Today, Companies, Pipeline, Contacts, Products, Meetings. */
const CRM_NAV: NavDef[] = [
  { to: paths.overview, label: 'Overview', icon: 'M4 19V5M4 19h16M8 16v-4M12 16V8M16 16v-6' },
  { to: paths.today, label: 'Today', icon: 'M5 5h14v14H5zM9 12l2 2 4-4', phone: true },
  // Before Pipeline (CD-359): the companies' statuses come before their opportunities.
  { to: paths.companies, label: 'Companies', icon: 'M4 20V6.5L11 4v16M11 20h9V10h-9M14.5 13h2M14.5 16.5h2M7 8.5h1M7 12h1M7 15.5h1', phone: true },
  { to: paths.pipeline, label: 'Pipeline', icon: 'M4 5h5v14H4zM15 5h5v9h-5z', phone: true },
  // Visit plans and Reports are switched off for now (CD-522, lib/features.ts).
  ...(VISIT_PLANS_ENABLED ? [{ to: paths.visitPlans, label: 'Visit plans', icon: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' }] : []),
  { to: paths.contacts, label: 'Contacts', icon: 'M12 11a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6ZM5 20c1.2-3.1 4-4.7 7-4.7s5.8 1.6 7 4.7' },
  { to: paths.products, label: 'Products', icon: 'M20 8.5 12 4 4 8.5v7L12 20l8-4.5v-7ZM4 8.5 12 13m0 0 8-4.5M12 13v7' },
  // The Calendar page is "Meetings" in the redesign (CD-530); salespeople use it every day (CD-223).
  { to: paths.calendar(), label: 'Meetings', icon: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', phone: true },
  ...(VISIT_PLANS_ENABLED ? [{ to: paths.reports(), label: 'Reports', icon: 'M5 20V10M10 20V4M15 20v-7M20 20v-4M3 20h18', managers: true }] : []),
];

/** Projects' pages: the board and list (CD-234), Tasks (CD-283) and Work orders (CD-265). The Workload report (CD-261) is hidden (owner, 17 Oct): its page stays at /workload, unlinked. */
const PROJECTS_NAV: NavDef[] = [
  { to: paths.projects, label: 'Projects', term: 'Projects', icon: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z', phone: true },
  { to: paths.tasks, label: 'Tasks', term: 'Tasks', icon: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2', phone: true },
  { to: paths.workOrders, label: 'Work orders', icon: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.4 2.4-2.3-.7-.7-2.3 2.4-2.4Z', phone: true },
];

/** Employees' pages (CD-521, in this order since CD-590): Team (Members, moved from Settings), the Org chart (CD-137, "Org structure" before) and Today's status (CD-162: managers and Admins). */
const EMPLOYEES_NAV: NavDef[] = [
  { to: paths.team(), label: 'Team', icon: 'M7 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM17 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20v-1a5 5 0 0 1 10 0v1M12 20v-1a5 5 0 0 1 10 0v1', admins: true },
  { to: paths.org(), label: 'Org chart', icon: 'M9.5 3.5h5v4h-5zM3.5 16.5h5v4h-5zM15.5 16.5h5v4h-5zM12 7.5v4.5M6 16.5v-2.5h12v2.5', phone: true },
  { to: paths.teamStatus(), label: "Today's status", icon: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM22 19v-1a4 4 0 0 0-3-3.9M16 3.1a3.5 3.5 0 0 1 0 6.8', managers: true },
];

/** Timesheet's pages (CD-521): Timesheet (CD-152) and Approvals (CD-157: managers, Admins and the owner; the API refuses anyone else). */
const TIMESHEET_NAV: NavDef[] = [
  { to: paths.timesheet(), label: 'Timesheet', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2', phone: true },
  { to: paths.approvals(), label: 'Approvals', icon: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11', managers: true },
];

/**
 * Time off's pages (CD-576, the tabs before): My time off and the Timeline for everyone, Approvals and Balances for
 * managers, Admins and the owner, Decisions for Admins and the owner in Serbian workspaces. The icons are board TO-Approvals'.
 */
const TIMEOFF_NAV: NavDef[] = [
  { to: paths.timeOff(), label: 'My time off', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 12h6M12 9v6', phone: true },
  { to: paths.timeOffApprovals(), label: 'Approvals', icon: 'M9 12l2 2 4-4M5 5h14v14H5z', managers: true },
  { to: paths.timeOffTimeline(), label: 'Timeline', icon: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3M13 17h3', phone: true },
  { to: paths.timeOffBalances(), label: 'Balances', icon: 'M5 19V11M12 19V5M19 19v-6', managers: true },
  { to: paths.timeOffDecisions(), label: 'Decisions', icon: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6', serbianAdmins: true },
];

/**
 * The modules in the switcher (CD-214, CD-223, CD-279), in the design's grid order. Each is its own
 * app with its own sidebar. Employees goes to the Org chart page (milestone 13, CD-137), which
 * everyone may open; its employee cards (/people/…) belong to it too. Timesheet and Time off were
 * part of Workforce until CD-521. Workspace settings opens Settings, which (like Profile settings)
 * belongs to no module and has its own sidebar (CD-524, CD-525).
 */
export const MODULES: ModuleDef[] = [
  {
    id: 'crm',
    name: 'CRM',
    description: 'Pipeline, opportunities, companies',
    icon: 'crm',
    to: paths.pipeline,
    screens: ['/overview', '/pipeline', '/today', '/calendar', '/meetings', '/visit-plans', '/companies', '/contacts', '/products', '/deals', '/reports'],
    nav: CRM_NAV,
    keywords: 'sales deals leads clients customers contacts offers proposals',
  },
  { id: 'projects', name: 'Projects', description: 'Tasks, work orders, dispatch', icon: 'projects', to: paths.projects, screens: ['/projects', '/tasks', '/work-orders', '/workload'], nav: PROJECTS_NAV, keywords: 'jobs work service technicians' },
  { id: 'employees', name: 'Employees', description: 'Team, org chart, who is in today', icon: 'employees', to: paths.org(), screens: ['/team', '/org', '/people', '/team-status'], nav: EMPLOYEES_NAV, keywords: 'people staff hr members departments' },
  { id: 'timesheet', name: 'Timesheet', description: 'Hours and approvals', icon: 'timesheet', to: paths.timesheet(), screens: ['/timesheet', '/approvals'], nav: TIMESHEET_NAV, keywords: 'time hours weeks entries' },
  { id: 'timeoff', name: 'Time off', description: 'Vacation and balances', icon: 'timeoff', to: paths.timeOff(), screens: ['/timeoff'], nav: TIMEOFF_NAV, keywords: 'leave holiday absence sick days' },
  { id: 'settings', name: 'Workspace settings', description: 'Workspace and members', icon: 'settings', to: paths.settings(), screens: [], nav: [], managers: true, settings: true, keywords: 'settings preferences configuration modules' },
  { id: 'planning', name: 'Planning', description: 'Budgets and targets', icon: 'planning', screens: [], nav: [], planning: true },
  { id: 'finance', name: 'Finance', description: 'Receivables, payables, bank', icon: 'finance', screens: [], nav: [] },
  { id: 'reporting', name: 'Reporting', description: 'Schedule and utilisation', icon: 'reports', screens: [], nav: [] },
];

/** Where you land with nothing else to go by: the CRM. */
export const DEFAULT_MODULE = MODULES.find((m) => m.id === 'crm')!;

/** Modules a workspace can't turn off (CD-590: Employees); the API always lists them too. */
export const ALWAYS_ON_MODULES: readonly WorkspaceModule[] = ['employees'];

/** All on when the API didn't say (an older API, a tenant just created); Employees always. */
export const enabledModules = (modules: readonly string[] | undefined): readonly string[] => (modules ? [...modules, ...ALWAYS_ON_MODULES.filter((m) => !modules.includes(m))] : WORKSPACE_MODULES);

/**
 * Why this person can't open the module in a workspace with these modules turned on, or null when
 * they can (CD-279: Workspace settings for owners and admins; a module turned off for the
 * workspace; one not built yet).
 */
export function lockReason(m: ModuleDef, role: string, modules?: readonly string[]): LockReason | null {
  if (m.settings) return role === 'owner' || role === 'admin' ? null : 'role';
  if (!enabledModules(modules).includes(m.id)) return 'off';
  if (!m.to) return 'soon';
  if (m.managers && role !== 'owner' && role !== 'admin') return 'role';
  return null;
}

/** The tiles in the module switcher: members don't see Workspace settings at all (CD-523; it was locked for them before). */
export function switcherModules(role: string): ModuleDef[] {
  return MODULES.filter((m) => !m.settings || role === 'owner' || role === 'admin');
}

/**
 * The tiles on Home (CD-288): every module this person can open in this workspace, in the
 * switcher's order. Turned off, not built yet or not for their role: left out, not locked.
 * Workspace settings comes last, for owners and admins (CD-523).
 */
export function homeModules(role: string, modules?: readonly string[]): ModuleDef[] {
  const open = MODULES.filter((m) => !lockReason(m, role, modules));
  return [...open.filter((m) => !m.settings), ...open.filter((m) => m.settings)];
}

/** "Find a module" on Home (CD-288): the query in the module's name, description or keywords ("hours" finds Timesheet). */
export function moduleMatches(m: ModuleDef, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || `${m.name} ${m.description} ${m.keywords ?? ''}`.toLowerCase().includes(q);
}

/** The module the screen at `pathname` belongs to (none for settings and the profile). */
export function routeModule(pathname: string): ModuleDef | undefined {
  return MODULES.find((m) => m.screens.some((s) => pathname === s || pathname.startsWith(s + '/')));
}

/**
 * The sidebar items this person sees in a module: Reports and Approvals only for owners, admins and managers (CD-142, CD-521);
 * Team only for owners and admins; Time off's Decisions only for owners and admins in a workspace whose `country` is Serbia (CD-576).
 */
export function navFor(m: ModuleDef, role: string, seesTeam = false, terms?: Pick<Terms, 'Projects' | 'Tasks'>, country?: string | null): NavDef[] {
  const admin = role === 'owner' || role === 'admin';
  return m.nav
    .filter((n) => (!n.admins || admin) && (!n.managers || seesTeam || admin) && (!n.serbianAdmins || (admin && country === 'RS')))
    .map((n) => (n.term && terms ? { ...n, label: terms[n.term] } : n));
}

const lastKey = (userId: string) => `crm.module.${userId}`;

/** The last module this person was in, in this browser (so Settings keeps its sidebar). */
export function lastModule(userId: string): ModuleDef | undefined {
  try {
    const stored = localStorage.getItem(lastKey(userId));
    // Workforce (before CD-521) is Employees now: the page it opened, the Org chart, is there.
    const id = stored === 'workforce' ? 'employees' : stored;
    return MODULES.find((m) => m.id === id && m.to && !m.settings);
  } catch {
    return undefined;
  }
}

export function rememberModule(userId: string, m: ModuleDef) {
  try {
    localStorage.setItem(lastKey(userId), m.id);
  } catch {
    // No storage (private mode, blocked): Settings then shows the CRM.
  }
}

/** The module you're in: the screen's own, or on Settings and the profile the last one (else the CRM). */
export function currentModule(pathname: string, userId: string): ModuleDef {
  return routeModule(pathname) ?? lastModule(userId) ?? DEFAULT_MODULE;
}
