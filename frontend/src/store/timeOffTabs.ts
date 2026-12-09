// Time off's pages (milestone 16, CD-350, CD-503; one route each since CD-576): which pages the caller sees, which
// one a URL opens, and where an old `?tab=` link lands. Kept free of React and the API so Node's test runner reads it as is.
import type { ApiPeopleAccess } from '../lib/api';
import type { PeopleState } from './people';

export type TimeOffPage = 'my' | 'approvals' | 'timeline' | 'balances' | 'decisions';

/** Each page's route (the sidebar's order); `lib/paths.ts` builds them with their parameters. */
export const TIME_OFF_PAGE_PATH: Record<TimeOffPage, string> = {
  my: '/timeoff',
  approvals: '/timeoff/approvals',
  timeline: '/timeoff/timeline',
  balances: '/timeoff/balances',
  decisions: '/timeoff/decisions',
};

export interface TimeOffViewer {
  /** Workspace owner or admin (the session's role). */
  admin: boolean;
  /** The caller's own access (`GET /people/access`); null until it has been read. */
  access: ApiPeopleAccess | null | undefined;
  /** The workspace's country: vacation decisions (rešenje) exist only in Serbia (CD-167). */
  country: string | null | undefined;
}

/** The pages past My time off and Timeline: Approvals and Balances for managers and Admins, Decisions for Serbian Admins. */
export function timeOffAccess({ admin, access, country }: TimeOffViewer): { approvals: boolean; decisions: boolean } {
  const manager = !!access?.roles.includes('manager');
  return { approvals: admin || manager, decisions: admin && country === 'RS' };
}

/** Whether the caller may open `page` (My time off and the Timeline: everyone). */
export function canOpenTimeOff(page: TimeOffPage, viewer: TimeOffViewer): boolean {
  const can = timeOffAccess(viewer);
  if (page === 'approvals' || page === 'balances') return can.approvals;
  if (page === 'decisions') return can.decisions;
  return true;
}

/** The page a route names; anything else under /timeoff is My time off. */
export function timeOffPageOf(pathname: string): TimeOffPage {
  const path = pathname.replace(/\/+$/, '');
  const page = (Object.keys(TIME_OFF_PAGE_PATH) as TimeOffPage[]).find((p) => TIME_OFF_PAGE_PATH[p] === path);
  return page ?? 'my';
}

/**
 * The page an old `?tab=` link means (the tabs before CD-576, with the names of CD-350 and the emails'
 * `requests` and `sick`), or null for a tab that names none.
 */
export function tabPage(tab: string | null): TimeOffPage | null {
  if (tab === 'timeline' || tab === 'calendar') return 'timeline';
  if (tab === 'approvals' || tab === 'requests' || tab === 'sick') return 'approvals';
  if (tab === 'balances') return 'balances';
  if (tab === 'decisions') return 'decisions';
  if (tab === 'my') return 'my';
  return null;
}

/** The page a URL asks for: its `?tab=` when that names one, else its route. */
export function wantedTimeOffPage(pathname: string, search: string): TimeOffPage {
  return tabPage(new URLSearchParams(search).get('tab')) ?? timeOffPageOf(pathname);
}

/**
 * Where a Time off URL lands, or null when it stays as it is: an old `?tab=` link goes to its page with
 * the other parameters kept (`year`, `month`, `unit`, `manager`, `policy`, `expiring`, `request`), and a
 * page the caller can't open, or a route that names none, goes to My time off.
 */
export function timeOffTarget(pathname: string, search: string, viewer: TimeOffViewer): string | null {
  const params = new URLSearchParams(search);
  let page = wantedTimeOffPage(pathname, search);
  params.delete('tab');
  if (!canOpenTimeOff(page, viewer)) page = 'my';
  const query = params.toString();
  const target = TIME_OFF_PAGE_PATH[page] + (query ? `?${query}` : '');
  const current = new URLSearchParams(search).toString();
  return target === pathname + (current ? `?${current}` : '') ? null : target;
}

/**
 * Whether the page should wait before showing anything: the URL asks for a managers' page, the caller
 * isn't an Admin and their access hasn't been read yet (`myEmployeeId` is undefined until it was, null
 * when it failed). Without the wait, a manager's link to Approvals flashes My time off first (CD-503).
 */
export function timeOffWaits(page: TimeOffPage, viewer: TimeOffViewer, myEmployeeId: string | null | undefined): boolean {
  const managersPage = page === 'approvals' || page === 'balances';
  return managersPage && !viewer.admin && !viewer.access && myEmployeeId === undefined;
}

/** What My time off shows: the no-record text, Loading, the load error, or the page. */
export type MyTimeOffState = 'no-record' | 'loading' | 'error' | 'ready';

/**
 * My time off's state from the caller's employee id (undefined until `/people/access` was read, null without an
 * employee record) and the balance read: null until it answered, `{ balance: null }` when it answered 403 or 404.
 * The no-record text shows only once it is known: on a fresh load both reads are still out and the page says
 * Loading (CD-587; it showed "You have no employee record" for about a second before).
 */
export function myTimeOffState(myEmployeeId: string | null | undefined, read: { balance: unknown } | null, error: string | null): MyTimeOffState {
  if (myEmployeeId === null) return 'no-record';
  if (error) return 'error';
  if (!myEmployeeId || !read) return 'loading';
  return read.balance === null ? 'no-record' : 'ready';
}

/**
 * The directory state with the caller's own access in it (CD-503). Time off reads the caller's roles
 * before the directory has been, so this leaves `loaded` and the rows alone: People still reads them.
 */
export const withCallerAccess = (people: PeopleState, access: ApiPeopleAccess): PeopleState => ({ ...people, access });
