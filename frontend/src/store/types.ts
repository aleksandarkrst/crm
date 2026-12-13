import type { ApiCustomerEmailLanguage, ApiCustomField, ApiDateFormat, ApiLanguage, ApiOnboarding, ApiStageChange, ApiStartPage, CustomFieldEntity, CustomFieldValues, DealOutcome, LostReason, ApiVisitScope, WorkspaceTerms, ApiTimesheetSettings, ApiCompanyDetails } from '../lib/api';
import type { DealDoc, DocTemplate } from './documents';
import type { TimesheetSummaryResult } from './employeeCard';
import type { MeetingDialogSeed, MeetingList } from './meetings';
import type { ApiEmployeeCard, ApiInternalMinutes, ApiMeeting } from '../lib/api';
import type { PeoplePickers } from './employeeCard';
import type { PeopleState } from './people';
import type { VisitPlan } from './visitPlans';

/** A funnel's backend id (CD-10: any number of funnels, not just the two personas). */
export type SegKey = string;
export type ChannelCode = 'RS' | 'EM' | 'LI' | 'WA' | 'MT' | 'PH' | 'NT';

export interface Stage {
  id: string;
  /** Stable slug from the funnel template ("proposal", "won", ...). */
  key?: string;
  name: string;
  activity: string;
  channel: ChannelCode;
  doc: string; // "None" | "Proposal" | ...
  checklist: string[];
  /** Ids of the checklist items, parallel to `checklist` (CD-32): to-dos are matched by id. */
  checklistIds: string[];
  prob: number | '';
  /** The terminal "won" stage. */
  won?: boolean;
  /** Stage owner (user id; null: the opportunity's owner) and target days (CD-363). */
  ownerId: string | null;
  targetDays: number | null;
  /** Advance gates (CD-363): documentation marked complete; every to-do done. */
  gateDocs: boolean;
  gateTodos: boolean;
}

export interface Funnel {
  /** Backend funnel id (the key of State.funnels). */
  id: string;
  label: string;
  note: string;
  /** Default target days for its stages (CD-363). */
  targetDays: number | null;
  /** Proposals need approval before they are sent, by `approverId` (CD-120). */
  proposalApproval: boolean;
  approverId: string | null;
  stages: Stage[];
}

export interface LeadDoc {
  name: string;
  state: 'draft' | 'sent' | 'signed';
  meta: string;
}

/** A lead is a deal: one company + primary contact moving through a funnel. */
export interface Lead {
  id: string;
  /** Backend references (the UI shows the company and primary contact inline on the lead). */
  companyId?: string | null;
  contactId?: string | null;
  title?: string;
  company: string;
  contact: string;
  role: string;
  initials: string;
  email: string;
  phone: string;
  buyerRole?: string;
  /** Notes on the primary contact (from the New contact dialog or the contact screen). */
  contactNotes?: string;
  /** The primary contact's LinkedIn (a URL or whatever was typed); '' when none. */
  contactLinkedin?: string;
  /** Owner of the primary contact (user id, and last known name from the API). */
  contactOwnerId?: string | null;
  /** The primary contact's details and personal details (CD-361). */
  contactExtra?: ContactExtra;
  contactOwner?: string;
  /**
   * The primary contact's own company (the contact row's), which is where they belong and count. It
   * differs from the deal's company once the contact moved to another company (CD-533); null when the
   * contact has none.
   */
  contactCompanyId?: string | null;
  contactCompany?: string;
  /** Last known name of the deal owner, from the API. Show it with ownerOf(), match by ownerId. */
  owner?: string;
  /** User id of the deal owner. */
  ownerId?: string | null;
  segment: SegKey;
  stage: string;
  value: string; // "€14,000"
  /** ISO 4217 code of the deal amount; the workspace currency when unset. */
  currency?: string;
  /** How the deal's prices treat tax, its discounts and installments (CD-83). */
  taxMode: TaxMode;
  discounts: DealDiscount[];
  installments: Installment[];
  /** Days past the current stage's target (CD-363); 0 when on time. */
  lateDays: number;
  /** "Documentation complete" per stage id, with who (user id) and when (CD-363). */
  docsComplete: Record<string, { at: string; by: string | null }>;
  /** Its proposal's approval and sending (CD-120): ISO times and user ids; see approvalStatusOf. */
  approval: { requestedAt: string | null; requestedBy: string | null; approvedAt: string | null; approvedBy: string | null; sentAt: string | null };
  /** ISO date-time the deal entered its current stage. */
  stageSince?: string;
  /** When it was added (ISO), for the Opportunity page's "Created" (CD-536). */
  createdAt?: string;
  score: number;
  stall: number; // days since last contact
  industry: string;
  hq: string;
  size: string;
  source: string;
  /** Capital or transactional (CD-360); '' when not set (older opportunities). */
  saleType: SaleType | '';
  need: string;
  constraint: string;
  decisionMaker: string;
  discoveryDate: string;
  headline: string;
  /** Qualification (CD-362): sponsors are backend contact ids, '' when unset. */
  sponsorContactId: string;
  powerSponsorContactId: string;
  pain: string;
  painSolution: string;
  qualificationSteps: string[];
  qualificationOther: string;
  /** ISO date-time the deal was marked Qualified, and by whom (user id). */
  qualifiedAt?: string;
  qualifiedBy?: string;
  lines: [string, string][];
  total: string;
  docs?: LeadDoc[];
  closeDate?: string;
  /** Won while in the won stage; lost deals keep the stage they were lost in. */
  outcome: DealOutcome;
  lostReason?: LostReason;
  lostNote?: string;
  /** ISO date-time the deal was marked lost. */
  lostAt?: string;
}

export interface Person {
  id: string;
  /** The deal this person is shown under; '' when their company has no deal yet. */
  leadId: string;
  /** Backend contact id (a primary contact's Person id is "<leadId>:p"). */
  contactId?: string;
  companyId?: string | null;
  company?: string;
  primary: boolean;
  name: string;
  role: string;
  email: string;
  phone: string;
  linkedin?: string;
  buyerRole?: string;
  notes?: string;
  initials: string;
  /** Owner of the contact (user id); ownerName is their last known name, from the API. */
  ownerId?: string | null;
  ownerName?: string;
  /** Details and personal details (CD-361); '' when not filled in. */
  orgUnit?: string;
  source?: string;
  influence?: string;
  birthday?: string;
  spouseName?: string;
  children?: string;
  pets?: string;
}

/** A contact's details and personal details (CD-361), as Person carries them; '' when empty. */
export type ContactExtra = Required<Pick<Person, 'orgUnit' | 'source' | 'influence' | 'birthday' | 'spouseName' | 'children' | 'pets'>>;
export const CONTACT_EXTRA_KEYS = ['orgUnit', 'source', 'influence', 'birthday', 'spouseName', 'children', 'pets'] as const satisfies readonly (keyof ContactExtra)[];

export interface CompanyExtra {
  id?: string;
  name: string;
  industry: string;
  hq: string;
  size: string;
  source: string;
  /** Website domain, e.g. "acme.com" (CD-209); '' when none. */
  domain: string;
  notes: string;
  /** Identity (CD-357), '' when not filled in; ownershipType is 'private', 'state' or ''. */
  pib: string;
  mb: string;
  address: string;
  city: string;
  postalCode: string;
  activityCode: string;
  ownershipType: string;
  /** Last known name of the owner, from the API (see memberName). */
  owner: string;
  ownerId?: string | null;
  /** Status from the API (CD-358; 'lead' until it says otherwise); statusManual while set back by hand. */
  status?: CompanyStatus;
  statusManual?: boolean;
  /** When the status last changed (ISO): a past client's "Last project done" month (CD-359). */
  statusChangedAt?: string | null;
  /** Its latest activity (CD-533): a timeline channel and an ISO time; null when nothing happened yet. */
  lastActivity?: { channel: ChannelCode; at: string } | null;
  /** When it was added (ISO), for the company page's "Created" (CD-534). */
  createdAt?: string;
}

/** How an opportunity is sold (CD-360). */
export type SaleType = 'capital' | 'transactional';

/** A company's status (CD-358). */
export type CompanyStatus = 'lead' | 'opportunity' | 'client' | 'past_client' | 'not_interested';

/** How often a product is billed (CD-83). */
export type BillingFrequency = 'one_time' | 'weekly' | 'monthly' | 'quarterly' | 'annually';
/** Whether the prices of a deal exclude tax, include it, or have none. */
export type TaxMode = 'exclusive' | 'inclusive' | 'none';
export type DiscountKind = 'percent' | 'amount';

/** A product or service of the catalog (CD-83). Products have no currency: the deal has one. */
export interface CatalogItem {
  id: string;
  name: string;
  description: string;
  /** What one unit is ("hour", "seat"); '' when not set. */
  unit: string;
  /** Unit price. */
  price: number;
  /** Default quantity; the product's price is unit price × quantity. */
  qty: number;
  vat: number;
  frequency: BillingFrequency;
  /** Recurring only: how many times it is billed; null renews until canceled. */
  cycles: number | null;
  /** Archived (CD-539): left out of the catalog and the product pickers, kept on deals that have it. */
  archived?: boolean;
  /** ISO time it was added: the Products page lists in this order. */
  createdAt?: string;
}

/** A product on a deal. Numbers stay as typed while the products dialog edits them. */
export interface DealLine {
  id: string;
  itemId: string;
  description: string;
  qty: number | string;
  price: number | string;
  discountKind: DiscountKind;
  discount: number | string;
  vat: number | string;
  frequency: BillingFrequency;
  cycles: number | null;
  /** Billing start date (ISO), '' when not set. */
  start: string;
}

/** A discount on the whole deal: it lowers the one-time products only. */
export interface DealDiscount {
  id: string;
  label: string;
  kind: DiscountKind;
  value: number | string;
}

/** A dated part payment of the one-time products of a deal. */
export interface Installment {
  id: string;
  description: string;
  /** ISO date, '' when not set. */
  date: string;
  amount: number | string;
}


export interface TaskState {
  done?: boolean;
  at?: string;
  by?: string;
  outcome?: string;
  note?: string;
}

/**
 * A task from the "New task" dialog: it belongs to a lead and a stage, has an owner and a due
 * date, shows in Today and on the lead's To-Do list, and does not block stage advance.
 */
export interface LeadTask {
  id: string;
  leadId: string;
  stageId: string;
  title: string;
  channel: ChannelCode;
  /** ISO date (yyyy-mm-dd), '' when none. */
  due: string;
  /** User id of the owner (a workspace member), '' when none. */
  ownerId: string;
  /** Last known name of the owner, from the API. */
  ownerName?: string;
  note: string;
  done: boolean;
  at?: string;
  by?: string;
  /** When it was ticked (an ISO instant): Today keeps a to-do ticked today on screen until the day ends (CD-532). */
  doneAt?: string;
}

/** A stage or outcome change from the stage history; `at` is epoch ms. */
export type StageChange = Pick<ApiStageChange, 'dealId' | 'kind' | 'fromStageId' | 'toStageId' | 'outcome'> & { at: number };

export interface LogEntry {
  date: string;
  channel: string;
  title: string;
  detail: string;
  /** Who did it (CD-318); null for the system (the deadline job, an import). */
  actor: string | null;
  /** When, as an ISO time, for merging with other entries (CD-358); entries just made have none. */
  at?: string;
  /** The entry's id and its writer's user id, once read from the API (the Notes tab edits a note, CD-558). */
  id?: string;
  actorId?: string | null;
}

export interface TeamMember {
  /** user id for members, invitation id for pending invitations */
  id: string;
  name: string;
  email: string;
  role: 'Owner' | 'Admin' | 'Member';
  status: 'Active' | 'Invited';
  /** Pending invitations only: where their email is (CD-7). */
  invite?: { emailStatus: 'queued' | 'sent' | 'failed' | null; emailSentAt: string | null; emailError: string | null; hasLink: boolean };
  /** Their employee record (milestone 13; invitations too since CD-590): a Team row opens its Person page. */
  employeeId?: string | null;
}

/** A custom field of deals, companies or contacts (CD-15), as the API returns it. */
export type CustomFieldDef = Omit<ApiCustomField, 'position'>;

/** Workspace settings, saved per tenant (see ApiWorkspace). */
export interface Workspace {
  name: string;
  /** ISO 4217 code, e.g. "EUR". */
  currency: string;
  /** IANA time zone. */
  timezone: string;
  /** Month the fiscal year starts, 1 = January. */
  fiscalMonth: number;
  /** Language of the fixed text in emails to customers (CD-208). */
  customerEmailLanguage: ApiCustomerEmailLanguage;
  /** Settings → Employees (CD-215): weekly hours new employees start with, 1–60. */
  employeeDefaultWeeklyHours: number;
  employeeNumberRequired: boolean;
  /** Employees change their own bank account. */
  employeeSelfEditBank: boolean;
  /** The CEO on the org chart's company node (CD-225); Admins pick them there. */
  ceoEmployeeId: string | null;
  /** "Create a project when a deal is won" (CD-233): the projects worker creates the deal's project. */
  autoCreateProjects: boolean;
  /** Hour limit mode (CD-149, Settings → Projects): `warn` asks before saving time beyond a limit, `block` refuses it. */
  hourLimitMode: 'warn' | 'block';
  /** The modules turned on for this workspace (CD-279, Settings → General → Modules). */
  modules: string[];
  /** What the workspace calls projects and tasks (CD-143, Settings → Project types). */
  terms: WorkspaceTerms;
  /** Timesheet settings (CD-153, Settings → Workforce). */
  timesheet: ApiTimesheetSettings;
  /** The company's country (CD-167): 'RS' turns vacation decisions on. */
  country: string | null;
  /** The logo's version (CD-378), null without one: printed on the minutes PDF. */
  logoUpdatedAt: string | null;
  /** Company details printed on generated documents (CD-167). */
  company: ApiCompanyDetails;
}

/** The signed-in user's profile (see ApiProfile). */
export interface Profile {
  name: string;
  title: string;
  /** From the sign-in provider; read-only here. */
  email: string;
  phone: string;
  language: ApiLanguage;
  dateFormat: ApiDateFormat;
  startPage: ApiStartPage;
  /** Backend funnel id; '' for none. Applies to this workspace only. */
  defaultFunnelId: string;
  /** Notification settings (Profile settings → Notifications, CD-16, CD-489). Apply to this workspace only. */
  digest: boolean;
  dealAssigned: boolean;
  meetingInvites: boolean;
  visitPlans: boolean;
  /** "New manager" / "New direct report" emails (milestone 13). */
  orgChanges: boolean;
  /** "Assigned to a task" emails (CD-146). */
  taskAssigned: boolean;
  /** "Balance adjusted" and "Carry-over expiring" emails (CD-164). */
  timeOffBalance: boolean;
  /** "Request waiting" and "Request withdrawn" emails as an approver (CD-166). */
  timeOffApprovals: boolean;
  /** "Sick leave notices" (CD-169): reported, ended, and the Admins' weekly check. */
  sickLeaveNotices: boolean;
  /** Hour limit warnings (CD-149): emails at 80 % and 100 % of an hour limit on a task. */
  hourLimits: boolean;
  proposalApprovals: boolean;
}

export interface BonusRule {
  rate: number | string;
  floor: number | string;
  fixed: number | string;
}

export interface Drill {
  kicker: string;
  title: string;
  leadIds: string[];
  /**
   * What to show per deal instead of its value, and the summary after the count (CD-365: the
   * payment-due funnel shows what falls due in its period, "€14,400 due in this period").
   */
  amounts?: Record<string, string>;
  summary?: string;
}

export interface NewContactDraft {
  name: string;
  role: string;
  email: string;
  phone: string;
  linkedin: string;
  /** '' until one is picked (CD-361). */
  buyerRole: string;
  notes: string;
  /** Owner of the new contact (user id); the dialog starts with whoever creates it. */
  ownerId?: string;
}

export interface NewFieldDraft {
  label: string;
  type: ApiCustomField['type'];
  entity: CustomFieldEntity;
  required: boolean;
  /** Single-select options, one per line. */
  options: string;
}

export interface State {
  /** Every funnel by id, in the workspace's order. */
  funnels: Record<SegKey, Funnel>;
  /** The funnel open on the Pipeline and in the funnel builder. */
  segment: SegKey;
  leads: Lead[];
  extraCompanies: CompanyExtra[];
  extraPeople: Person[];
  links: Record<string, string[]>;
  catalog: CatalogItem[];
  dealLines: Record<string, DealLine[]>;
  tasks: Record<string, TaskState>;
  extraTodos: Record<string, string[]>;
  /** Backend ids of the off-playbook to-dos, parallel to extraTodos. */
  extraTodoIds: Record<string, string[]>;
  /** Tasks from the "New task" dialog (see LeadTask). */
  leadTasks: LeadTask[];
  log: Record<string, LogEntry[]>;
  /** Opportunities whose whole timeline is loaded (`log` may hold only entries made here before that). */
  logLoaded: Record<string, true>;
  /**
   * The version (updatedAt) of each deal, company and contact the screen shows, keyed
   * "deal:<id>" etc. Edits send it as If-Match, so the API can say when someone else changed the
   * same field meanwhile (CD-20). Updated when the workspace is (re)loaded.
   */
  versions: Record<string, string>;
  /** When a live update last touched a record (by id), so open views (history) re-read it. */
  changedAt: Record<string, number>;
  /** Stage history of every deal, oldest first; null until Overview loads it (see refreshHistory). */
  stageHistory: StageChange[] | null;
  team: TeamMember[];
  /** Custom field definitions (CD-15), in their order. */
  customFields: CustomFieldDef[];
  /** Custom field values by record type and record id (deal, company or contact id). */
  customValues: Record<CustomFieldEntity, Record<string, CustomFieldValues>>;
  workspace: Workspace;
  profile: Profile;
  /** Getting started (CD-68), for owners and admins; null for members. */
  onboarding: ApiOnboarding | null;
  /** Customer visit plans (CD-134) this user may see (members: their own), newest period first. */
  visitPlans: VisitPlan[];
  /** Whose visit plans this user sees and manages (CD-142): Admins all, managers their reports'. */
  visitScope: ApiVisitScope;
  /**
   * Sales bonus rules by user id (CD-17), saved in the workspace. null for members: the API
   * doesn't show them the rules, and the UI hides the bonus tab and the Overview card.
   */
  bonusRules: Record<string, BonusRule> | null;
  /** When a bonus counts as earned ("On contract signed" or "When fully billed"). */
  bonusTrigger: string;
  toast: string;
  /** The toast is an error (Workspace settings shows it red, CD-524). */
  toastError?: boolean;
  /** A button in the toast, e.g. Undo after ticking a to-do on Today (CD-532). */
  toastAction?: { label: string; run: () => void };
  /** Document templates (CD-13); null until loaded (see loadTemplates). */
  templates: DocTemplate[] | null;
  /** Why the templates didn't load, when the generation dialog says so itself (behind a move's Undo toast, CD-535). */
  templatesError: string | null;
  /** Generated documents per deal id, loaded when a deal opens (see ensureDocs). */
  dealDocs: Record<string, DealDoc[]>;

  // modals
  genOpen: boolean;
  genLead: string | null;
  /** The document the generation dialog follows (CD-13); null until it is generated. */
  genDocId: string | null;
  newLeadOpen: boolean;
  /** The New company dialog (CD-357). */
  newCompanyOpen: boolean;
  /**
   * The New project dialog (CD-234), open with what it starts from: a company (its page's "+ Project")
   * or a won deal ("Create project"); null when closed.
   */
  newProject: { companyId?: string; dealId?: string } | null;
  /** The New task dialog (CD-283), open with the project it is fixed to (from a project's Plan tab); null when closed. */
  newTask: { projectId?: string } | null;
  /** The New work order dialog (CD-265), open with what it starts out for; null when closed. */
  newWorkOrder: { projectId?: string; companyId?: string } | null;
  newLeadType: SegKey;
  /** Company and contact the New deal dialog starts with (from a company or contact page, CD-80). */
  newLeadCompanyId: string | null;
  newLeadContactId: string | null;
  /**
   * The New deal dialog was opened from the meeting form (CD-213: a meeting needs a deal): it keeps
   * the company, and creating stays on the meeting, which picks the new deal from `newLeadMade`.
   */
  newLeadForMeeting: boolean;
  newLeadMade: { companyId: string; dealId: string } | null;
  /** The command palette (Ctrl/⌘ K, CD-80). */
  paletteOpen: boolean;
  /** What is typed in the top bar search on a list page that filters as you type (Companies, CD-533). */
  listSearch: string;
  taskOpen: boolean;
  /** Deal the "New task" dialog opens on. */
  taskLeadId: string;
  /** Task the dialog edits (CD-27); null when it adds a new one. */
  taskEditId: string | null;
  /** Today's "+ To-do" (CD-532): the short dialog, Opportunity first with nothing preselected, then Title, Due date and Owner. */
  taskQuick?: boolean;
  contactOpen: boolean;
  /** Deal the New contact dialog links the new contact to: only when it was opened from that deal (CD-464). */
  contactDealId: string;
  /** Company the New contact dialog adds to without linking a deal (a company page, CD-80). */
  contactCompanyId: string | null;
  /** Opened from the Qualification tab's Sponsor or Power sponsor picker: the new contact becomes that sponsor of `contactDealId` (CD-557). */
  contactSponsor?: 'sponsorContactId' | 'powerSponsorContactId';
  newContact: NewContactDraft;
  personaOpen: boolean;
  /** Funnel id the "New funnel" dialog copies, or 'blank'. */
  personaBase: string;
  templateOpen: boolean;
  /** Template being edited in the New/Edit template dialog (null = new upload). CD-487. */
  templateEditing: DocTemplate | null;
  templateType: string;
  fieldOpen: boolean;
  newField: NewFieldDraft;
  /** The product dialog (CD-83): open, and the product it edits (null for a new one). */
  productOpen: boolean;
  /** Invite people (CD-590): opened by the Team page, the Employees + menu, the palette and `?invite=1`. */
  inviteOpen: boolean;
  productEditId: string | null;
  /** Deal the "Products" dialog is open for. */
  dealProductsId: string | null;
  drill: Drill | null;
  /** Deal the "Mark as lost" dialog is open for. */
  lostLeadId: string | null;

  /** Meetings read so far, by id (CD-130; see store/meetings.ts). */
  meetings: Record<string, ApiMeeting>;
  /** Employee cards read so far, by id (CD-140; see store/employeeCard.ts). */
  employeeCards: Record<string, ApiEmployeeCard>;
  employeeTimesheets: Record<string, TimesheetSummaryResult>;
  /** Active employees, org levels and units for the card's pickers; null until a card needs them. */
  peoplePickers: PeoplePickers | null;
  /** The signed-in member's own employee record (Profile → "My employee card"); undefined until read. */
  myEmployeeId: string | null | undefined;
  /** Results of the meeting queries on screen, by query key. */
  meetingLists: Record<string, MeetingList>;
  /** Internal minutes read so far, by meeting id (CD-132). */
  meetingMinutes: Record<string, ApiInternalMinutes>;
  /** The New / Edit meeting dialog; null when closed. */
  meetingDialog: MeetingDialogSeed | null;
  /**
   * Goes up on every meeting or visit plan change (live hints, this tab's own included): visit
   * plan progress on screen (CD-135) is counted again (store/useVisitProgress.ts).
   */
  visitRev: number;
  /**
   * Goes up on every employee, department or team change (live hints, this tab's own included):
   * the org structure on screen is read again (store/org.ts, CD-138).
   */
  orgRev: number;
  /**
   * Goes up on every project type, stage or project change (live hints, this tab's own included):
   * screens showing them read them again (store/projects.ts, CD-272).
   */
  projectRev: number;
  /** Goes up on every task change (live hints `task` and `project`): screens showing tasks read them again (store/tasks.ts). */
  taskRev: number;
  /** Raised by live hints for work orders (CD-265). */
  workOrderRev: number;
  /** Raised by any timesheet change (CD-152): the Timesheet reads its week again. */
  timesheetRev: number;
  /** Raised by time off changes (CD-163: policies, profiles, entitlements) and employee changes: Settings → Time off and the card's Time off section read again. */
  timeOffRev: number;
  /** Raised by time off, sick leave, timesheet, holiday and people changes: Today's status reads again (CD-162). */
  statusRev: number;
  /** Employees, org levels and units (milestone 13; see store/people.ts), read when a screen needs them. */
  people: PeopleState;
  /** Goes up on every employee and role change (live hints, resync): people lists re-read (CD-142). */
  peopleRev: number;
}
