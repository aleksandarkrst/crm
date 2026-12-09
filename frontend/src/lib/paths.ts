/**
 * The Calendar's state in its URL (CD-130): view, period, filters, and a prefilled New meeting dialog.
 * `ids` (CD-211): exactly these meetings in the table (a report's number); `report=N`: the filter
 * stands in for a report's N meetings, too many to list by id.
 */
export type CalendarParams = Partial<
  Record<'view' | 'date' | 'from' | 'to' | 'ids' | 'report' | 'user' | 'type' | 'status' | 'company' | 'deal' | 'contact' | 'notClosed' | 'missingMinutes' | 'sort' | 'new' | 'companyId' | 'dealId' | 'contactId' | 'organizer' | 'start', string | null | undefined>
>;
/** The New meeting page's prefill (CD-221): ISO `start`/`end`, ids, the type and the title. */
export type NewMeetingParams = Partial<Record<'companyId' | 'dealId' | 'contactId' | 'type' | 'organizer' | 'start' | 'end' | 'title', string | null | undefined>>;
/** The Org structure page's state in its URL (CD-137), so a link shows the same view. */
export type OrgParams = Partial<Record<'tab' | 'mode' | 'q' | 'unit' | 'dept' | 'team' | 'manager' | 'scope' | 'status' | 'account' | 'issues' | 'sort' | 'dir' | 'new', string | null | undefined>>;
const query = (params: Partial<Record<string, string | null | undefined>> = {}) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? '?' + s : '';
};

export const paths = {
  /** Home (CD-288): one tile per module this person can open; where everyone lands. */
  home: '/',
  overview: '/overview',
  pipeline: '/pipeline',
  today: '/today',
  calendar: (params?: CalendarParams) => '/calendar' + query(params),
  meeting: (id: string) => '/meetings/' + encodeURIComponent(id),
  /** The New meeting page (CD-221), prefilled; the quick create's guests, location and agenda come in the history state. */
  newMeeting: (params: NewMeetingParams = {}) => '/meetings/new' + query(params),
  visitPlans: '/visit-plans',
  visitPlan: (id: string) => '/visit-plans/' + encodeURIComponent(id),
  companies: '/companies',
  company: (id: string) => '/companies/' + encodeURIComponent(id),
  contacts: '/contacts',
  contact: (id: string) => '/contacts/' + encodeURIComponent(id),
  products: '/products',
  /** Org structure (CD-137): `tab` chart|list, `mode` department|reporting, and the filters (store/people.ts). */
  org: (params: OrgParams = {}) => '/org' + query(params),
  /** Reports (CD-135, owners and admins); `visit-plans` is the Visit-plan completion tab, with its filters. */
  reports: (tab = 'visit-plans', params: Partial<Record<'periodType' | 'periodStart' | 'salesperson' | 'company', string | null | undefined>> = {}) => `/reports/${tab}` + query(params),
  settings: (tab = 'general') => '/settings/' + tab,
  /** Employees → Team (CD-521; Settings → Members before): `invite` opens the Invite dialog. */
  team: (invite = false) => '/team' + (invite ? '?invite=1' : ''),
  /** Your account (CD-525): Profile, with Preferences and Notifications as its other pages. */
  profile: '/profile',
  account: (page?: 'preferences' | 'notifications') => '/profile' + (page ? '/' + page : ''),
  /** Your notification settings in your account (CD-523, CD-525), for every role (CD-489: they are yours, not the workspace's). */
  myNotifications: '/profile/notifications',
  /** An employee card (CD-140); `deactivate` opens its Deactivate dialog. */
  employee: (id: string, params?: { deactivate?: boolean }) => '/people/' + encodeURIComponent(id) + (params?.deactivate ? '?deactivate=1' : ''),
  /** An opportunity; `docs` opens it on the Documents tab (Today's Review button, CD-532). */
  lead: (id: string, tab?: 'docs') => '/deals/' + encodeURIComponent(id) + (tab ? '?tab=' + tab : ''),
  /** The Projects board and list (CD-234); `?type=` picks the board's project type. */
  projects: '/projects',
  /** A project's page (CD-275). */
  project: (id: string) => '/projects/' + encodeURIComponent(id),
  /** The Tasks page (CD-283): kanban and table of every task the caller can see. */
  tasks: '/tasks',
  /** A task's page. */
  task: (id: string) => '/tasks/' + encodeURIComponent(id),
  /** The Work orders page (CD-265): kanban and table. */
  workOrders: '/work-orders',
  /** A work order's page (CD-266). */
  workOrder: (id: string) => '/work-orders/' + encodeURIComponent(id),
  /** Reports · Workload (CD-261): remaining task hours per person and week. */
  workload: '/workload',
  /**
   * Time off (milestone 16), one route per page since CD-576 (the `?tab=` links before redirect): My time off, `year`
   * for the year shown; `new=request` opens New request (the top bar's +).
   */
  timeOff: (params: Partial<Record<'year' | 'new', string | null | undefined>> = {}) => '/timeoff' + query(params),
  /** Time off → Approvals (managers, Admins and the owner); `request` opens one request. */
  timeOffApprovals: (params: Partial<Record<'request', string | null | undefined>> = {}) => '/timeoff/approvals' + query(params),
  /** Time off → Timeline: the `month` (yyyy-mm) and the filters. */
  timeOffTimeline: (params: Partial<Record<'month' | 'unit' | 'manager', string | null | undefined>> = {}) => '/timeoff/timeline' + query(params),
  /** Time off → Balances (managers, Admins and the owner): the year and the filters. */
  timeOffBalances: (params: Partial<Record<'year' | 'unit' | 'manager' | 'policy' | 'expiring', string | null | undefined>> = {}) => '/timeoff/balances' + query(params),
  /** Time off → Decisions (Admins and the owner, Serbian workspaces). */
  timeOffDecisions: (params: Partial<Record<'year' | 'state', string | null | undefined>> = {}) => '/timeoff/decisions' + query(params),
  /** My timesheet (CD-152); `week` is its Monday, this week without one. `employee` (CD-317): an Admin entering time on that employee's behalf. */
  timesheet: (week?: string | null, employee?: string | null) => '/timesheet' + query({ week, employee }),
  /** Approvals (CD-157): the weeks the caller approves; without `week`, the latest whose deadline passed. */
  approvals: (week?: string | null) => '/approvals' + query({ week }),
  /** Today's status (CD-162): a date other than today and the list's filters. */
  teamStatus: (params: Partial<Record<'date' | 'department' | 'team' | 'manager' | 'status' | 'q' | 'all' | 'group', string | null | undefined>> = {}) => '/team-status' + query(params),
  /** One person's week on Approvals. */
  approval: (employeeId: string, week?: string | null) => '/approvals/' + encodeURIComponent(employeeId) + query({ week }),
};
