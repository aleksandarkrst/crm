import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Platform tables (owned by the identity module). These are NOT tenant-scoped by RLS:
 * they are how we figure out which tenants a user may access in the first place.
 */

/**
 * The modules a workspace can turn on or off (CD-279); Workspace settings is always there. CD-521
 * split Workforce into Employees, Timesheet and Time off (drizzle/0130_split_workforce.sql).
 */
export const WORKSPACE_MODULES = ['planning', 'crm', 'projects', 'employees', 'timesheet', 'timeoff', 'finance', 'reporting'] as const;
export type WorkspaceModule = (typeof WORKSPACE_MODULES)[number];

/**
 * Expand, then contract (CD-521): for one release the rows also keep `workforce`, on exactly when
 * any of its three modules is, so an app rolled back to before CD-521 still finds Workforce. The
 * API never shows it (`shownModules`) and saving sets it (`storedModules`). The contract migration
 * removes it from the rows and from `tenants_modules_ck`.
 */
const WORKFORCE_PARTS: readonly string[] = ['employees', 'timesheet', 'timeoff'];
/** Modules that can't be turned off (CD-590: Employees). A workspace that turned one off before still shows it on, and saving keeps it. */
export const ALWAYS_ON_MODULES: readonly WorkspaceModule[] = ['employees'];
const withAlwaysOn = <T extends string>(list: readonly T[]): T[] => [...list, ...ALWAYS_ON_MODULES.filter((m) => !list.includes(m as T))] as T[];
export const shownModules = (stored: readonly string[]): WorkspaceModule[] => withAlwaysOn(stored.filter((m): m is WorkspaceModule => (WORKSPACE_MODULES as readonly string[]).includes(m)));
export const storedModules = (chosen: readonly WorkspaceModule[]): string[] => {
  const all = withAlwaysOn(chosen);
  return all.some((m) => WORKFORCE_PARTS.includes(m)) ? [...all, 'workforce'] : all;
};

export const CUSTOMER_EMAIL_LANGUAGES = ['en', 'sr'] as const;
/** How the timesheet shows hours (CD-153): 7.50 or 7:30. */
export const TIME_FORMATS = ['decimal', 'clock'] as const;
/** Whether a week is due in the same week or the next one (CD-153). */
export const DEADLINE_WEEKS = ['same', 'next'] as const;
/** How managers approve timesheets (CD-156): the whole week, or day by day. */
export const APPROVAL_MODES = ['week', 'day'] as const;
export type CustomerEmailLanguage = (typeof CUSTOMER_EMAIL_LANGUAGES)[number];

/** The legal basis of a vacation decision (spec 11.2): article 75 of the Labor Law with its amendments. */
export const DEFAULT_LEGAL_BASIS = 'člana 75. Zakona o radu („Službeni glasnik RS“, br. 24/2005, 61/2005, 54/2009, 32/2013, 75/2014, 13/2017 – odluka US, 113/2017 i 95/2018 – autentično tumačenje)';

export const tenants = pgTable(
  'tenants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    // Workspace settings (Settings → Workspace). Owners and admins change them.
    currency: text('currency').notNull().default('EUR'), // ISO 4217 code
    timezone: text('timezone').notNull().default('Europe/Belgrade'), // IANA time zone
    fiscalYearStartMonth: smallint('fiscal_year_start_month').notNull().default(1), // 1 = January
    // Language of the fixed text in emails to customers, e.g. external meeting minutes (CD-208).
    customerEmailLanguage: text('customer_email_language', { enum: CUSTOMER_EMAIL_LANGUAGES }).notNull().default('en'),
    // Settings → Employees (milestone 13, spec 10.3): prefill of new employees' weekly hours, whether
    // an employee number is required, and whether employees may change their own bank account.
    employeeDefaultWeeklyHours: smallint('employee_default_weekly_hours').notNull().default(40),
    employeeNumberRequired: boolean('employee_number_required').notNull().default(false),
    employeeSelfEditBank: boolean('employee_self_edit_bank').notNull().default(true),
    // The CEO (CD-225): the top of the org chart's company node, an active employee of this
    // workspace. Not a "No manager" data issue. The foreign key (id, ceo_employee_id) → employees
    // (tenant_id, id) ON DELETE SET NULL (ceo_employee_id) is in drizzle/0046_tenant_ceo.sql;
    // deactivating the CEO clears it (people's applyDeactivation).
    ceoEmployeeId: uuid('ceo_employee_id'),
    /**
     * The modules turned on for this workspace (CD-279, Settings → General → Modules): the switcher
     * shows the others as "Not in this workspace". All on by default.
     */
    modules: text('modules').array().notNull().default(sql`'{planning,crm,projects,employees,timesheet,timeoff,workforce,finance,reporting}'::text[]`),
    /** "Create a project when a deal is won" (CD-233, Settings → Workspace): off by default. */
    autoCreateProjects: boolean('auto_create_projects').notNull().default(false),
    /**
     * Hour limit mode (CD-149, spec 10.4): `warn` saves time beyond someone's hour limit on a task
     * (flagged "Over limit"); `block` refuses an entry that takes them past it.
     */
    hourLimitMode: text('hour_limit_mode', { enum: ['warn', 'block'] }).notNull().default('warn'),
    /** Whose public holidays are preloaded each year (milestone 16, spec 4.3): Serbia's, or none. New workspaces get Serbia. */
    holidayPreload: text('holiday_preload', { enum: ['none', 'serbia'] }).notNull().default('none'),
    /** Paid leave: working days per calendar year for the reasons that count toward the group limit (spec 7.2, A10). */
    timeoffPaidLeaveYearlyLimit: integer('timeoff_paid_leave_yearly_limit').notNull().default(5),
    /** The workspace's names for the built-in Vacation and Unpaid leave types (CD-584, CD-582); null is the default name. */
    timeoffVacationName: text('timeoff_vacation_name'),
    timeoffUnpaidLeaveName: text('timeoff_unpaid_leave_name'),
    /**
     * The company's country (CD-167, Settings → Workspace), ISO 3166-1 alpha-2, or null when not
     * set. Serbia ('RS') turns the vacation decision document on: Serbian employers must issue one.
     */
    country: text('country'),
    /**
     * The workspace logo (CD-378, Settings → Workspace): a PNG or JPEG of at most 1 MB under
     * STORAGE_DIR/<tenant id>/<key>, printed in the header of the external minutes PDF. A
     * replacement gets a new key; `logo_updated_at` is its version.
     */
    logoStorageKey: text('logo_storage_key'),
    logoContentType: text('logo_content_type'),
    logoUpdatedAt: timestamp('logo_updated_at', { withTimezone: true }),
    // Company details printed on generated documents (spec 10.1, Settings → Workspace → Company).
    companyLegalName: text('company_legal_name'),
    /** Street and number, postal code and city, on one line. */
    companyAddress: text('company_address'),
    /** PIB, the tax id: 9 digits with a check digit. */
    companyPib: text('company_pib'),
    /** MB, the registration number: 8 digits. */
    companyMb: text('company_mb'),
    /** Place of issue printed on documents ("Beograd"). */
    companyPlace: text('company_place'),
    companySignatoryName: text('company_signatory_name'),
    companySignatoryTitle: text('company_signatory_title'),
    /** The Labor Law citation printed on decisions; editable, the gazette numbers change. */
    decisionLegalBasis: text('decision_legal_basis').notNull().default(DEFAULT_LEGAL_BASIS),
    // Who gets a copy of decision documents besides the employee (spec 12): the Admins, and up to five addresses.
    decisionCopyAdmins: boolean('decision_copy_admins').notNull().default(false),
    decisionCopyEmails: text('decision_copy_emails').array().notNull().default(sql`'{}'::text[]`),
    /**
     * What this workspace calls projects and tasks (CD-143, Settings → Project types): singular and
     * plural, shown everywhere the words appear (sidebar, screens, buttons, dialogs, emails).
     */
    projectTerm: text('project_term').notNull().default('Project'),
    projectTermPlural: text('project_term_plural').notNull().default('Projects'),
    taskTerm: text('task_term').notNull().default('Task'),
    taskTermPlural: text('task_term_plural').notNull().default('Tasks'),
    /**
     * Timesheet settings (CD-153, Settings → Workforce → Employees and Approvals): the standard
     * working day (hours as minutes, start, end, ISO weekdays 1 Monday … 7 Sunday), how hours are
     * shown, the most a person may enter on one day, the submission deadline (weekday, local time,
     * same or next week) and whether draft weeks are submitted at the deadline. `timesheet_auto_
     * submit_since`: when that was last turned on; deadlines before it are left alone.
     */
    timesheetDayMinutes: smallint('timesheet_day_minutes').notNull().default(480),
    timesheetDayStart: text('timesheet_day_start').notNull().default('08:00'),
    timesheetDayEnd: text('timesheet_day_end').notNull().default('16:00'),
    timesheetWorkingDays: smallint('timesheet_working_days').array().notNull().default(sql`'{1,2,3,4,5}'::smallint[]`),
    timesheetTimeFormat: text('timesheet_time_format', { enum: TIME_FORMATS }).notNull().default('decimal'),
    timesheetMaxDayHours: smallint('timesheet_max_day_hours').notNull().default(12),
    timesheetDeadlineWeekday: smallint('timesheet_deadline_weekday').notNull().default(5),
    timesheetDeadlineTime: text('timesheet_deadline_time').notNull().default('17:00'),
    timesheetDeadlineWeek: text('timesheet_deadline_week', { enum: DEADLINE_WEEKS }).notNull().default('same'),
    timesheetAutoSubmit: boolean('timesheet_auto_submit').notNull().default(false),
    timesheetAutoSubmitSince: timestamp('timesheet_auto_submit_since', { withTimezone: true }),
    /** Approval mode (CD-156): `week` (only Submit week) or `day` (single days too). Changing it never changes a day's status. */
    timesheetApprovalMode: text('timesheet_approval_mode', { enum: APPROVAL_MODES }).notNull().default('week'),
    /** Reminders (CD-154): hours before the deadline (null: off), and the emails after it. */
    timesheetReminderHours: smallint('timesheet_reminder_hours').default(2),
    timesheetAfterDeadlineEmails: boolean('timesheet_after_deadline_emails').notNull().default(true),
    /** Time on a project without a task (CD-350, Settings → Workforce): off by default. */
    timesheetProjectTime: boolean('timesheet_project_time').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('tenants_hour_limit_mode_ck', sql`${t.hourLimitMode} in ('warn', 'block')`),
    check('tenants_holiday_preload_ck', sql`${t.holidayPreload} in ('none', 'serbia')`),
    check('tenants_timeoff_paid_leave_limit_ck', sql`${t.timeoffPaidLeaveYearlyLimit} between 0 and 60`),
    check('tenants_timeoff_vacation_name_ck', sql`${t.timeoffVacationName} is null or length(btrim(${t.timeoffVacationName})) between 1 and 100`),
    check('tenants_timeoff_unpaid_leave_name_ck', sql`${t.timeoffUnpaidLeaveName} is null or length(btrim(${t.timeoffUnpaidLeaveName})) between 1 and 100`),
    check('tenants_fiscal_month_ck', sql`${t.fiscalYearStartMonth} between 1 and 12`),
    // `workforce` (before CD-521) stays for one release, in step with its three modules (`storedModules`), so a rolled-back app keeps working.
    check('tenants_modules_ck', sql`${t.modules} <@ '{planning,crm,projects,employees,timesheet,timeoff,workforce,finance,reporting}'::text[]`),
    check('tenants_customer_email_language_ck', sql`${t.customerEmailLanguage} in ('en', 'sr')`),
    check('tenants_employee_weekly_hours_ck', sql`${t.employeeDefaultWeeklyHours} between 1 and 60`),
    check('tenants_timesheet_approval_mode_ck', sql`${t.timesheetApprovalMode} in ('week', 'day')`),
    check('tenants_timesheet_reminder_ck', sql`${t.timesheetReminderHours} is null or ${t.timesheetReminderHours} between 1 and 72`),
    check(
      'tenants_timesheet_ck',
      sql`${t.timesheetDayMinutes} between 15 and 1440 and ${t.timesheetDayMinutes} % 15 = 0
        and ${t.timesheetDayStart} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ${t.timesheetDayEnd} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ${t.timesheetDayEnd} > ${t.timesheetDayStart}
        and ${t.timesheetWorkingDays} <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(${t.timesheetWorkingDays}) between 1 and 7
        and ${t.timesheetTimeFormat} in ('decimal', 'clock') and ${t.timesheetMaxDayHours} between 1 and 24
        and ${t.timesheetDeadlineWeekday} between 1 and 7 and ${t.timesheetDeadlineTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ${t.timesheetDeadlineWeek} in ('same', 'next')`,
    ),
    check('tenants_terms_ck', sql`char_length(${t.projectTerm}) between 1 and 30 and char_length(${t.projectTermPlural}) between 1 and 30 and char_length(${t.taskTerm}) between 1 and 30 and char_length(${t.taskTermPlural}) between 1 and 30`),
  ],
);

export const PROFILE_LANGUAGES = ['en', 'sr', 'de'] as const;
export const DATE_FORMATS = ['DD.MM.YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'] as const;
export const START_PAGES = ['pipeline', 'overview', 'today', 'contacts'] as const;
/** Onboarding steps that are stored (CD-115). The workspace step is done once the user has a membership. */
export const ONBOARDING_USER_STEPS = ['profile', 'team'] as const;
export type OnboardingUserStep = (typeof ONBOARDING_USER_STEPS)[number];

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // "<issuer>|<sub>" from the identity provider token. Stable per person per provider.
    authSubject: text('auth_subject').notNull().unique(),
    email: text('email'),
    displayName: text('display_name'),
    // True once the user has set their name in the profile; sign-ins then stop overwriting it.
    displayNameCustom: boolean('display_name_custom').notNull().default(false),
    // Profile settings. They are the user's own and apply in every workspace.
    jobTitle: text('job_title'),
    phone: text('phone'),
    language: text('language', { enum: PROFILE_LANGUAGES }).notNull().default('en'),
    dateFormat: text('date_format', { enum: DATE_FORMATS }).notNull().default('DD.MM.YYYY'),
    startPage: text('start_page', { enum: START_PAGES }).notNull().default('pipeline'),
    // Onboarding after the first sign-up (CD-115): the steps finished so far, so a refresh or a new
    // session resumes where the user left off, and when it was completed (null = still onboarding).
    onboardingSteps: text('onboarding_steps').array().$type<OnboardingUserStep[]>().notNull().default(sql`'{}'::text[]`),
    onboardedAt: timestamp('onboarded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Finds the account an email address already has, whichever way it signs in (CD-114).
  (t) => [index('users_email_lower_idx').on(sql`lower(${t.email})`)],
);

export const MEMBERSHIP_ROLES = ['owner', 'admin', 'member'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export const memberships = pgTable(
  'memberships',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: MEMBERSHIP_ROLES }).notNull().default('member'),
    // Profile settings that belong to one workspace: its funnels, and a digest of its pipeline.
    // No foreign key: funnels are RLS-protected CRM rows; ProfileService checks the id with the
    // tenant set, a trigger clears it when the funnel is deleted (0021), and the UI falls back to
    // the first funnel for an id it doesn't know.
    defaultFunnelId: uuid('default_funnel_id'),
    dailyDigest: boolean('daily_digest').notNull().default(true),
    // Email me when someone else makes me the owner of a deal (CD-16).
    notifyDealAssigned: boolean('notify_deal_assigned').notNull().default(true),
    // Email me (with an .ics) when someone else adds me to a meeting, or changes or cancels it (CD-207).
    notifyMeetingInvites: boolean('notify_meeting_invites').notNull().default(true),
    // Email me when someone else creates or changes my visit plan (CD-207).
    notifyVisitPlans: boolean('notify_visit_plans').notNull().default(true),
    // Email me about org changes: a new manager, a new direct report (milestone 13, spec 10.2).
    notifyOrgChanges: boolean('notify_org_changes').notNull().default(true),
    // Email me when someone else assigns me to a task (CD-146).
    notifyTaskAssigned: boolean('notify_task_assigned').notNull().default(true),
    // Email me "Hour limit almost reached" and "Hour limit reached" (CD-149).
    notifyHourLimits: boolean('notify_hour_limits').notNull().default(true),
    // Email me when approval of a proposal is requested from me, as a funnel's approver (CD-120).
    notifyProposalApprovals: boolean('notify_proposal_approvals').notNull().default(true),
    // Email me when someone adjusts my vacation balance, and when my carry-over is about to expire (CD-164).
    notifyTimeoffBalance: boolean('notify_timeoff_balance').notNull().default(true),
    // Email me the "Request waiting" summary and "Request withdrawn" as an approver (CD-166, spec 15.2 "Approval reminders").
    notifyTimeoffApprovals: boolean('notify_timeoff_approvals').notNull().default(true),
    // "Sick leave notices" (CD-169, spec 15.2): sick leave reported, ended, and the Admins' weekly check.
    notifySickLeave: boolean('notify_sick_leave').notNull().default(true),
    /** The getting-started checklist (CD-68) is dismissed per user, so each admin decides for themselves. */
    onboardingDismissedAt: timestamp('onboarding_dismissed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] }), index('memberships_user_idx').on(t.userId)],
);

/** Tenant-scoped (RLS). Append-only record of critical business actions. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    data: jsonb('data'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_tenant_created_idx').on(t.tenantId, t.createdAt),
    // A company's status history (CD-358) reads its status changes; the partial index stays small.
    index('audit_logs_company_status_idx').on(t.tenantId, t.entityId, t.createdAt).where(sql`${t.action} = 'company.status_changed'`),
    // A time off request's decision: was it an Admin override (CD-584, `decidedBy.override`)? The partial index stays small.
    index('audit_logs_timeoff_decision_idx').on(t.tenantId, t.entityId).where(sql`${t.entityType} = 'timeoff_request' and ${t.action} in ('timeoff.request_approved', 'timeoff.request_rejected')`),
  ],
);

export const INVITATION_ROLES = ['admin', 'member'] as const;
export type InvitationRole = (typeof INVITATION_ROLES)[number];
/** Where the invitation email is: queued (waiting for the worker or retrying), sent, or failed after its retries. */
export const INVITATION_EMAIL_STATUSES = ['queued', 'sent', 'failed'] as const;

/**
 * An invitation to join a tenant, sent to an email address. The token is looked up by its SHA-256
 * hash; it is also kept encrypted with APP_SECRET (`token_sealed`) so the worker can email the
 * link and an admin can resend or copy it later (CD-7). Invitations from before CD-7 have none. Not tenant-scoped by RLS: accepting one
 * means finding it before the user is a member (the service always filters by tenant otherwise).
 */
export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    email: text('email').notNull(), // stored lower-case
    role: text('role', { enum: INVITATION_ROLES }).notNull().default('member'),
    tokenHash: text('token_hash').notNull().unique(),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    tokenSealed: text('token_sealed'),
    emailStatus: text('email_status', { enum: INVITATION_EMAIL_STATUSES }),
    emailSentAt: timestamp('email_sent_at', { withTimezone: true }),
    emailError: text('email_error'),
    /**
     * The employee record the invitation was sent from (milestone 13, spec 4.7): accepting it links
     * the new member to that record. The foreign key (tenant_id, employee_id) → employees is in
     * drizzle/0039_people_rls.sql (ON DELETE SET NULL (employee_id)).
     */
    employeeId: uuid('employee_id'),
    /** The invitee's names as the inviter typed them (CD-318): the email greets them by first name, their employee record and display name start with them. */
    firstName: text('first_name'),
    lastName: text('last_name'),
    /**
     * Administration / Payroll the inviting Admin ticked (CD-224). Unused since CD-225 removed those
     * roles: always empty for new invitations, ignored on acceptance; a later migration may drop it.
     */
    assignedRoles: text('assigned_roles').array().$type<('administration' | 'payroll')[]>().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('invitations_tenant_idx').on(t.tenantId),
    index('invitations_employee_idx').on(t.employeeId),
    check('invitations_assigned_roles_ck', sql`${t.assignedRoles} <@ array['administration', 'payroll']::text[]`),
  ],
);

/**
 * Creating an account with email and password (CD-114): someone asked for a confirmation email.
 * The link's token is looked up by its SHA-256 hash and kept encrypted with APP_SECRET
 * (`token_sealed`) so the worker can email it. It works once (`used_at`) until `expires_at`; a new
 * request for the same address deletes the older ones. Not tenant-scoped: there is no user yet.
 */
export const signupRequests = pgTable(
  'signup_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(), // stored lower-case
    // 'signup': confirms the address before the account exists; 'reset': "Forgot password?".
    purpose: text('purpose').$type<'signup' | 'reset'>().notNull().default('signup'),
    tokenHash: text('token_hash').notNull().unique(),
    tokenSealed: text('token_sealed').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('signup_requests_email_idx').on(t.email)],
);
