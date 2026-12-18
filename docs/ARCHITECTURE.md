# Architecture

## Contents

This file is long (about 230 KB). Read the section for the module you touch, not the whole file:
grep the heading below, then read from that line to the next heading of the same level.

- [Runtime](#runtime)
- [Backend layout (modular monolith)](#backend-layout-modular-monolith)
- [Multi-tenancy: three layers](#multi-tenancy-three-layers)
  - [Adding a tenant-scoped table](#adding-a-tenant-scoped-table)
- [Deal stage history](#deal-stage-history)
  - [Conversion metrics (Overview)](#conversion-metrics-overview)
- [Funnels and stages](#funnels-and-stages)
- [Deal outcome: open, won, lost](#deal-outcome-open-won-lost)
  - [Pipeline views (CD-274)](#pipeline-views-cd-274)
  - [Filter row (CD-366)](#filter-row-cd-366)
- [CSV import and export](#csv-import-and-export)
  - [Import (CD-64)](#import-cd-64)
  - [Export (CD-65)](#export-cd-65)
- [Documents: templates and generation (CD-13)](#documents-templates-and-generation-cd-13)
- [Auth](#auth)
  - [Sessions that don't end mid-work (CD-88)](#sessions-that-dont-end-mid-work-cd-88)
  - [Creating an account and signing in (CD-114)](#creating-an-account-and-signing-in-cd-114)
  - [Teams and invitations](#teams-and-invitations)
  - [Rate limits (CD-18)](#rate-limits-cd-18)
- [Background jobs](#background-jobs)
- [Email (CD-7, CD-16)](#email-cd-7-cd-16)
  - [Notification settings](#notification-settings)
  - [Daily digest](#daily-digest)
  - [Deal assigned to you](#deal-assigned-to-you)
- [Visit plans (CD-134)](#visit-plans-cd-134)
  - [Visit plan tracking (CD-135)](#visit-plan-tracking-cd-135)
  - [Monthly plans, quarters add up (CD-212)](#monthly-plans-quarters-add-up-cd-212)
- [Working together: live updates, conflicts, change history](#working-together-live-updates-conflicts-change-history)
  - [Change history (CD-69)](#change-history-cd-69)
  - [Optimistic concurrency (CD-20)](#optimistic-concurrency-cd-20)
  - [Live updates (CD-20)](#live-updates-cd-20)
- [Frontend: store → API](#frontend-store-api)
- [Custom fields (CD-15)](#custom-fields-cd-15)
- [Sales bonus rules (CD-17)](#sales-bonus-rules-cd-17)
- [Projects (milestone 14)](#projects-milestone-14)
  - [Tasks (CD-146)](#tasks-cd-146)
  - [Report tab and Workload (CD-261)](#report-tab-and-workload-cd-261)
  - [Effective time and hour limits (CD-149)](#effective-time-and-hour-limits-cd-149)
- [Timesheet (milestone 15)](#timesheet-milestone-15)
- [Time off (milestone 16)](#time-off-milestone-16)
- [Products, deal products and currency (CD-83)](#products-deal-products-and-currency-cd-83)
- [Header, command palette and record pages (CD-80)](#header-command-palette-and-record-pages-cd-80)
- [Company status (CD-358)](#company-status-cd-358)
- [Module and workspace switcher (CD-214)](#module-and-workspace-switcher-cd-214)
  - [Modules as separate apps (CD-223)](#modules-as-separate-apps-cd-223)
- [Meetings (CD-130)](#meetings-cd-130)
  - [Participants and meeting emails (CD-131)](#participants-and-meeting-emails-cd-131)
- [Deal page (CD-83)](#deal-page-cd-83)
- [Meetings: screens (CD-130)](#meetings-screens-cd-130)
- [Meeting minutes (CD-132)](#meeting-minutes-cd-132)
  - [External minutes (CD-133)](#external-minutes-cd-133)
- [People: employees and org structure (milestone 13)](#people-employees-and-org-structure-milestone-13)
  - [Model](#model)
  - [Every member is an employee (linking, spec 4.6)](#every-member-is-an-employee-linking-spec-46)
  - [Access: `PeopleAccess` (spec 9)](#access-peopleaccess-spec-9)
  - [Approver rule (spec 7.4)](#approver-rule-spec-74)
  - [Reporting lines](#reporting-lines)
  - [API (`/api/people`, any member; rules per caller)](#api-apipeople-any-member-rules-per-caller)
  - [Levels, units and reporting lines (CD-226; departments and teams before, CD-138, CD-139)](#levels-units-and-reporting-lines-cd-226-departments-and-teams-before-cd-138-cd-139)
  - [App access and leaving (CD-140, spec 4.6–4.8)](#app-access-and-leaving-cd-140-spec-4648)
  - [Person page (CD-140, redesigned by CD-589)](#person-page-cd-140-redesigned-by-cd-589)
  - [Import from Excel and CSV (CD-141; removed by CD-226)](#import-from-excel-and-csv-cd-141-removed-by-cd-226)
  - [Org structure page (CD-137)](#org-structure-page-cd-137)
  - [Roles and permissions (CD-142; Administration and Payroll removed by CD-225)](#roles-and-permissions-cd-142-administration-and-payroll-removed-by-cd-225)
- [Onboarding after sign-up (CD-115)](#onboarding-after-sign-up-cd-115)
- [First-run onboarding (CD-68)](#first-run-onboarding-cd-68)
- [Phones and tablets (CD-70)](#phones-and-tablets-cd-70)

## Runtime

```
Users → Cloudflare (DNS, WAF) → Cloudflare Tunnel → cloudflared ─┐   (outbound-only; no open ports)
                                                                 ▼
 Hetzner VPS (Docker Compose)                           frontend (nginx)
                                                        ├── /        → React SPA
                                                        └── /api/*   → api:3000
   edge network:  cloudflared, frontend, api, worker*, backup*        (*outbound internet only)
   data network (internal, no internet): api, worker, postgres, backup
```

- **api**: NestJS HTTP server (`dist/main.js`).
- **worker**: the same image, started as `dist/worker.js`. It processes background jobs and cron schedules.
- **migrate**: the same image as a one-off container (`docker compose run --rm migrate`).
- **postgres**: PostgreSQL 17, only on the internal network.
- **backup**: `pg_dump` and a tar.gz of the file storage (`app_storage`: templates and generated
  documents) on a schedule. Copies go off-server with rclone.

One hostname serves both UI and API (`app.yourdomain.com` and `app.yourdomain.com/api`), so there is no CORS and cookies stay simple.

## Backend layout (modular monolith)

```
backend/src/
  main.ts, app.module.ts        HTTP entry
  worker.ts, worker.module.ts   worker entry; worker/job-handlers.ts registers handlers + cron
  modules/                      business domains — each owns its tables, services, controllers
    identity/                   users, tenants, memberships, auth guard
    realtime/                   GET /api/events: live change hints (LISTEN/NOTIFY → SSE)
    crm/                        companies, contacts, funnels, deals (+activities), products, documents
    people/                     employees, departments, teams, functional roles, PeopleAccess (milestone 13)
    projects/                   project types and stages, client projects (milestone 14)
    health/
  shared/                       cross-cutting, domain-free
    database/                   schema/, DatabaseService.withTenant(), migrate.ts, errors
    authorization/              TenantContext, @RequireTenant(role), @Tenant(), @CurrentUser()
    audit/                      AuditService.record(tx, ctx, …)
    database/request-context.ts who acts (user, browser tab), handed to PostgreSQL by withTenant
    events/                     job types, JobsService (pg-boss), tenant provisioning hooks
    validation/                 ZodPipe, shared zod helpers
  infrastructure/               config (env validation), logging (pino), storage (files)
```

**Module boundaries.** Other modules may only import a module through its `index.ts`, and ESLint
enforces this. When one domain needs to react to another (for example, a won deal starting a
project), send a job (`shared/events/job-types.ts`) instead of writing the other module's tables.

## Multi-tenancy: three layers

1. **Membership check.** `AuthGuard` verifies the token and, on `@RequireTenant(role)` routes,
   requires an `X-Tenant-Id` the user belongs to with at least that role (owner > admin > member).
2. **Row-level security.** Every tenant-scoped table has an RLS policy
   (`drizzle/0001_rls.sql`). The API and worker connect as `app_runtime`, which does not own the
   tables, so the policies always apply. `DatabaseService.withTenant(tenantId, tx => …)` sets
   `app.tenant_id` for that transaction only. Without it, queries return nothing.
3. **Composite foreign keys.** References between tenant tables use `(tenant_id, id)`, so a row
   can never point at another tenant's row, even if application code has a bug.

This is verified end to end against real PostgreSQL. A second tenant sees none of the first
tenant's rows, cross-tenant inserts are rejected, and a non-member gets 403.

Two tables are **append-only** for the app: `record_changes` (change history) and `audit_logs`
(`0024_audit_logs_append_only.sql`). Their policies allow SELECT and INSERT only, and the runtime
role has no UPDATE, DELETE or TRUNCATE on `audit_logs`, so neither a bug nor a compromised API can
rewrite history.

**Time limits on runtime connections (CD-101).** The API's and worker's pool sets
`statement_timeout` (30 s, `DATABASE_STATEMENT_TIMEOUT_MS`) and
`idle_in_transaction_session_timeout` (60 s, `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS`; 0 turns
either off). A runaway query or a transaction a bug leaves open is cancelled instead of holding a
pooled connection and its locks until a restart. Keep slow work (rendering, sending mail, calls to
other services) outside `withTenant` transactions. Migrations, pg-boss and the live-update
listener use their own connections without these limits.

### Adding a tenant-scoped table

1. Define it in `shared/database/schema/<module>.ts` with a `tenant_id` column, `unique(tenant_id, id)`, and composite FKs.
2. `npm run db:generate -- --name <change>` creates the migration.
3. `npx drizzle-kit generate --custom --name <change>_rls` creates an empty migration. Add the three RLS statements (copy them from `0001_rls.sql`).
4. Access the table only inside `database.withTenant(ctx.tenantId, …)`.
5. Name the table in `test/integration/tenant-isolation.spec.ts` (no rows without a tenant, `42501` on a write into another tenant, `23503` on a cross-tenant reference).

CI's `guards` job (CD-311) refuses the pull request otherwise: `scripts/check-rls.sh` wants every
created table protected or listed with a reason in `scripts/rls-allowlist.txt`, and
`scripts/check-tenant-tests.sh` wants a changed integration spec that names a new `tenant_id`
table. `scripts/check-migrations.sh` stops `DROP COLUMN`, `DROP TABLE`, `ALTER COLUMN … TYPE`,
`RENAME COLUMN`, `RENAME TO` and `SET NOT NULL` without a default unless the pull request
description has a `migration-plan:` section (docs/WORKFLOW.md section 4).

## Deal stage history

`deal_stage_history` has one row per stage or outcome change of a deal: the deal, `from_stage_id`
(null on creation), `to_stage_id`, the deal's `outcome` after the change, `changed_at` and
`changed_by_user_id`. `kind` says what happened: `created` (the first stage), `moved` (drag and
drop, "Advance", including into the won stage), `funnel_changed` (restarts at the new funnel's first
stage), `lost` and `reopened` (the stage stays the same). `DealsService` writes the row in the same
transaction as the change, through `StageHistoryService.record`, so the history can't disagree with
the deal. Moving a deal to the stage it is already in writes nothing. A funnel change also writes
"Moved to funnel <label>" on the deal's timeline, with the stage it restarts at.

- Deals that existed before the table got one `created` row each (their current stage at their
  creation time, no user) in `drizzle/0008_deal_stage_history_rls.sql`.
- The stage references are composite FKs without cascade. Deleting a stage (CD-9) therefore keeps
  its row, marked `deleted_at` (see below), so the history is never nulled or rewritten. Deleting a
  deal deletes its history.
- `GET /api/crm/deal-stage-history` lists the workspace's history oldest first, paged like the other
  lists (`limit` ≤ 200, `offset`; `dealId` narrows it to one deal).

### Conversion metrics (Overview)

The **Stage conversion** card is computed in the browser (`store/metrics.ts`) from the stage history,
which Overview loads each time it opens (`refreshHistory`). The frontend already has every deal
and applies the Overview filters (audience/funnel, salesperson by user id, source, closing-date
range) to them, so the card uses exactly the deals the other panels use. A backend aggregate would
have to repeat those filters in SQL. Revisit this if the history outgrows a page load.

- Only a deal's path through the funnel it's in counts: from its last `created` or
  `funnel_changed` row.
- **Stage-to-stage conversion** for stage N: of the deals that entered N, the share that later
  entered any later stage. Skipping a stage counts as moving on from the stages before it, not as
  having reached the skipped one. Lost deals and deals still sitting in N count as not moved on,
  so this is conversion so far.
- **Win rate** = won / (won + lost) among the deals in view, from their current outcome.
- **Average time in stage**: per visit to the stage; a visit that is still going counts up to now,
  and the clock stops while a deal is lost.
- **Time to proposal**: from entering the funnel to first entering the proposal stage, averaged over
  the deals that got there. The proposal stage is the first stage whose entry document is
  "Proposal" (`documentOnEntry`, the same field that starts the proposal when a deal enters it),
  and otherwise the stage with the template key `proposal`. Neither depends on the stage's name or
  position, so renaming or reordering stages doesn't change it.
- With fewer than 5 deals in view that moved between stages, the card says so instead of
  showing rates.
- A stage deleted since (CD-9) isn't in the funnel any more: a visit to it counts nowhere, and a
  deal that went through it counts as having skipped it. The path still starts at the deal's last
  `created` / `funnel_changed` row, even when that row names a deleted stage.

## Funnels and stages

A workspace has any number of funnels (CD-10); new workspaces get two (`default-funnels.ts`).
Everyone reads them (`GET /api/crm/funnels`, deleted stages left out); owners and admins change
them (members get 403). The frontend keys funnels by id everywhere (`State.funnels`, `Lead.segment`,
the Overview audience filter).

- `POST /api/crm/funnels` `{ label, note?, copyFromFunnelId? }` creates a funnel after the others:
  a copy of another funnel's stages (new stage and checklist item ids, no deals) or a small default
  set (New deal, Discovery, Proposal, Won). `PATCH /api/crm/funnels/:id` renames it or changes the
  note; the key (a slug) stays. In the UI: **Settings → Funnel builder → New funnel**, and the name
  and "How they buy" fields above the stages.
- `DELETE /api/crm/funnels/:id` only deletes a funnel that never had deals: none in it, and no
  stage history row pointing at its stages (a deal moved to another funnel still does). The last
  funnel stays. A profile whose default funnel was deleted falls back to the first funnel.
- `POST /api/crm/funnels/:id/stages` `{ name, position?, … }` adds a stage (by default just before
  the won stage); `PUT /api/crm/funnels/:id/stages/order` `{ stageIds }` takes every stage once, in
  the new order. The builder has "+ Add stage" and ↑/↓ per stage.
- `DELETE /api/crm/funnels/:id/stages/:stageId?moveDealsTo=<stageId>` deletes a stage. If it holds
  deals (lost ones included), `moveDealsTo` is required and must be another stage of the funnel;
  each deal gets a `moved` stage history row by the caller and a timeline entry ("Moved to X · The
  stage Y was deleted."). Moving into the won stage wins them (as a drag would, including
  `crm.deal-won`); lost deals can't go there (409). The funnel's last stage and its only won stage
  can't be deleted (409). Playbook and stage to-dos of the stage go with it; tasks from the
  "New task" dialog move to the target stage (or the stage before). The builder's **Remove** asks
  where the deals go.
- **Deleted stages are soft-deleted** (`funnel_stages.deleted_at`, key suffixed with `~<id>` so it
  can be reused). Why not `ON DELETE SET NULL` on the history FKs: `to_stage_id` is NOT NULL, and a
  nulled stage would erase where deals were and for how long, which the conversion metrics read.
  Keeping the row keeps every history row valid and meaningful. Triggers
  (`drizzle/0012_stage_soft_delete.sql`) keep deals out of deleted stages and refuse to delete a
  stage that still holds deals, whatever code writes the rows. Code that reads `funnel_stages`
  directly must filter `deleted_at is null` (FunnelsService and DealsService do).

### Stage owner, target days and the advance gate (CD-363)

- Each stage has `owner_user_id` (null: the opportunity's owner answers for it), `target_days`
  (null: the funnel's `funnels.target_days`), and two gates: `gate_todos` (every to-do of the stage
  done: its checklist items, and off-playbook to-dos with `blocks_advance`) and
  `gate_docs_complete`. New stages start with `gate_todos` on; migration 0121 switched it off on the
  stages that existed before, so old funnels kept moving as they did.
- `DealsService.moveToStage` checks the gates of the stage the deal leaves on **forward** moves
  only (`stage-gate.ts`, pure): 409 `{ message, blockers: string[] }`. Backward moves, Lost and
  reopening are never gated. In a funnel with any gate on, Won is only reached from the last stage
  before it (and that stage's gates still apply); ungated funnels win from anywhere. A jump of two or
  more stages is refused while a stage in between has a gate on ("Move it through X first"). The frontend
  mirrors the same rules (`advanceBlockers`, `wonBlocker` in `selectors.ts`) to say why instead of
  moving and snapping back.
- A **pending proposal approval** (requested, not yet approved) stops every forward move too, from any
  stage, with the blocker "Proposal approval is pending" (`approvalBlocker`, Aleksandar 29 Nov,
  CD-535); Not required, Not requested and Approved don't block.
- **Undo** (the Pipeline's "Moved to [stage]." toast, CD-535) is a move back to where the deal's last
  move took it from, by the same person within a minute (`isUndo`, read from `deal_stage_history`):
  it passes the gate, so undoing a move back always works. Undo out of Won puts the old closing date
  back; the project the win created stays (Aleksandar, 29 Nov).
- **`deal_stage_states`** (tenant, deal, stage; RLS like every tenant table) holds per-deal, per-stage
  state: "Documentation complete, ready to send" with who and when.
  `PUT /api/crm/deals/:id/stages/:stageId/docs-complete` `{ complete }` sets or clears it and logs
  it on the timeline. Deal reads return `stageStates` and `stageLateDays` (days in the stage past
  its target; 0 for won and lost).
- `POST /api/crm/deals/:id/remind-stage-owner` (202) mails the stage owner (else the deal owner)
  via `crm.stage-reminder`; 400 when that is you, 409 when the deal is closed. The daily digest
  lists "Late in their stage" to the stage owner (or the deal owner when the stage has none).
- Test workspaces: integration `createTenant` and the e2e `createWorkspace` switch `gate_todos` off
  unless asked for `gated`, so suites that move deals don't tick every to-do first.

### Proposal approval (CD-120)

- One rule per **funnel**, not per stage: `funnels.proposal_approval` and `approver_user_id`
  (Settings → Funnels, below the stages; `PATCH /api/crm/funnels/:id`, admins; switching it on needs
  a member as approver). No stage has an approval switch, and the CD-363 gates are unchanged.
- On the deal: `approval_requested_at/_by_user_id`, `approved_at/_by_user_id` and
  `proposal_sent_at`. The status is computed, never stored: `approvalStatus()` /
  `approvalStatusSql` in `crm/deals/proposal-approval.ts` give `not_required` (the funnel doesn't
  ask), `not_requested`, `pending`, `approved`. Deal reads carry `approvalStatus`, and
  `GET /api/crm/deals?approvalStatus=` filters by it, whatever the stage (the "Approval status"
  filter field).
- `ProposalApprovalService` (`POST /api/crm/deals/:id/approval/request | approve | revoke`,
  `POST …/proposal/sent`), each locking the deal row and answering with the approval as it now
  stands. Requesting needs the funnel's rule, an open deal and a ready document typed Proposal; it
  queues `crm.approval-requested`, which emails the approver if `memberships.notify_proposal_approvals`
  is on (Profile settings → Notifications, "Proposal approvals"). The approver, owners and admins approve
  (from Pending) or revoke (Pending or Approved, back to Not requested); anyone else gets 403.
  "Send proposal" (`…/proposal/sent`) is a 409 until approved when the funnel asks for it; it only
  marks the proposal as sent and emails nothing yet.
- A request also gives the approver a task, "Approve the proposal" (a non-blocking deal task on
  the deal's current stage, assigned to them, due the workspace's today), so it shows on their
  Today and in the digest; `deals.approval_task_id` points at it. Approving ticks it; declining,
  revoking and a reset delete it (`closeApprovalTask`), all in the request's transaction.
  Changing the funnel's approver resets requests still waiting (and their task), so nobody keeps a
  task they can no longer act on; switching approval off resets approved ones too, so switching it
  on again starts afresh.
- What was approved must still stand: a new Proposal (generated or uploaded), deleting the
  Proposal, or moving the deal to another funnel clears the request and approval
  (`resetApproval`, which also removes the approver's open task). A new or deleted Proposal also
  clears `proposal_sent_at` (`proposalReplaced`), with or without approval, so the new one is sent
  again. "Send proposal" needs an open deal and a ready Proposal. Every step is an activity ("Approval requested", "Proposal approved",
  "Proposal approval revoked", "Proposal sent", "… reset") and an audit row.
- The daily digest lists "Proposals waiting for your approval" to the funnel's approver.
- In the app there is no separate approval card: the proposal's next step sits at the bottom of
  the Documents tab (`screens/lead/ProposalActions.tsx`):
  Request approval → Approval pending (disabled) for the requester and other members; Approve and
  Decline for the approver, owners and admins; once approved Revoke approval and Send proposal;
  Send proposal straight away in a funnel without approval. A badge keeps the status, and a line
  under the buttons says who requested or approved it, or why Request approval can't be pressed.

## Deal outcome: open, won, lost

- **Won is the won stage.** A deal is won while it is in its funnel's won stage
  (`funnel_stages.is_won`). This isn't stored a second time, so the board, the stage tracker and the
  outcome can't disagree: moving a deal into the won stage wins it (and sends `crm.deal-won`), and
  moving it back out makes it open again.
- **Lost is stored** on the deal: `lost_at`, `lost_reason` (a fixed pick list: Price, Timing,
  Chose a competitor, No budget, No decision, Other) and an optional `lost_note`; a check constraint
  keeps them together. The deal keeps the stage it was lost in, so the history shows where deals
  drop out.
- **The database keeps lost out of won** (CD-74): triggers (`drizzle/0010_deal_lost_not_won.sql`)
  refuse a lost deal in a won stage, whichever way it would happen: marking a deal in the won stage
  lost, moving a lost deal into the won stage, inserting one, or turning a stage that holds lost
  deals into the won stage. They raise `check_violation` naming `deals_lost_not_won`, which
  `mapDbError` turns into 409 with the trigger's message.
- `POST /api/crm/deals/:id/lost` `{ reason, note? }` marks an open deal lost (409 for a lost or won
  deal, 400 for a reason outside the list). `POST /api/crm/deals/:id/reopen` makes a lost deal open
  again in the same stage (409 if it isn't lost). A lost deal can't be moved or switched to another
  funnel (409) until it is reopened; other fields can still be edited. Both write a timeline entry
  ("Marked as lost: <reason>" with the note, "Reopened") and a stage history row.
- Every deal response carries `outcome` (`open` / `won` / `lost`), and `GET /api/crm/deals` takes
  `?outcome=`.
- In the UI, the deal screen has **Mark as lost** (a dialog with the reason and a note) and shows
  "Lost · <reason>" with **Reopen**. The Pipeline shows lost deals when its Status chip includes Lost
  (by default it is "Open, Won", CD-366). Overview leaves lost deals out of open and weighted
  pipeline, stalled deals, the funnel, payments due and bonuses.

### Pipeline views (CD-274, glass redesign CD-535)

- One top row (`screens/Pipeline.tsx`, board C-Pipeline): the **Pipeline** chip (one funnel, required;
  `s.segment`) with a pencil for owners and admins that opens Settings → CRM, the filter row with
  **Salesperson** (me by default) and **Closing date** pinned, then the **Open / Won / Lost** pills
  (Open and Won on). On the right the **Kanban / Table** switch, **New opportunity** and "⋯" (import
  and export). No summary line and no count (CD-530 rule). The top bar search narrows both views by
  opportunity, company or contact name.
- The pills are saved as the Status filter value (`store/pipeline.ts` `pillsOf` / `statusOfPills`:
  the "Open" group, Won, Lost), so Overview's links ("Won" opens the Won pill only) and older saved
  values still read; the Status field is not a chip.
- **Kanban**: one glass column per stage (dot, name, count; the stage owner and their average days in
  the stage from the stage history, `conversionMetrics`; the column's value, Lost left out). Cards:
  company with a red "N days late" tag, name, the next open to-do (the open task due first, else the
  stage's first open playbook to-do), tags (N to-dos, Qualified, Approved, Pending approval), owner,
  value and closing date. A drag uses `movePlanFor` (`selectors.ts`, `planMove` in
  `store/pipeline.ts`): back always; forward through the gate of the stage it leaves, refused with
  "Can't move [name] to [stage]: [what blocks]."; Won with a value of 0 asks first; a move says
  "Moved to [stage]." with Undo (see the advance gate above).
- **Table** shows the same deals with the same filters, flat: Opportunity (company under it), Stage
  (late tag), Owner, Value, Closing date, Approval, Qualified. Value high to low by default; every
  header sorts (`compareRows`). A row opens the opportunity; no rows show "No opportunities match
  these filters." with Clear filters.
- The chosen view is a per-browser convenience (`localStorage` `crm.pipelineView.<userId>.<tenantId>`,
  in try/catch; without storage it starts on Kanban).

### Filter row (CD-366)

- Overview, Pipeline, Today, Calendar, Companies, Contacts and Products filter with one component,
  `FilterRow` (`components/FilterRow.tsx`): the page's pinned chips, chips added with **+ Filter**,
  and **Clear filters**. The logic is pure and unit-tested (`store/filters.ts`,
  `test/filters.test.ts`): matching per field kind (list with is / is not, person, date presets,
  number range, text contains / empty / not empty, checkbox), the chip's text, Clear filters (pinned
  chips back to Any, added chips go). Chips combine with AND. A grouped list ("Open" on Status) saves
  the whole group as one value (`GROUP`), which stands for the funnel's open stages of the moment, so
  a stage added later is in it; a saved chip drops values its field no longer offers (`pruneList`).
- What each page offers is in `store/filterFields.ts`: every system field of the page's records and
  of the records they belong to (a deal's company and primary contact, a meeting's company), plus
  every custom field (CD-15) by its type, so a new custom field needs no code.
- The funnel is not a filter-row chip. Pipeline: the Pipeline chip before the row is `s.segment`
  (the funnel the rest of the app opens); Status ("Open, Won" by default) shows as the Open / Won /
  Lost pills (CD-535), and every stage of the funnel is a column. Overview:
  the **Pipeline** chip (all pipelines or one, CD-531), kept with the page's filters, so Clear filters resets
  it; on all funnels Status lists every funnel's stages.
- The value is a per-browser convenience like the Pipeline view: `localStorage`
  `crm.filters.<userId>.<tenantId>.<page>` (`store/usePageFilters.ts`, in try/catch, the page's
  defaults without it). The Calendar still reads a link's `user`, `type`, `status` and `company`
  (reports, a record's "Show all") into the row for that visit and removes them from the URL; it
  asks the API for what it can (one salesperson, the types and statuses, one company) and filters
  the rest of the row in the browser.

## CSV import and export

### Import (CD-64)

`backend/src/modules/crm/import/` imports companies, contacts, deals and (CD-81) products from a
CSV (the employee import of CD-141 used the same pipeline until CD-226 removed it). The parts every type shares live in `shared/import/` (`csv.ts`; `import-file.ts`:
the mapping schema, limits, `prepareImport`, header matching, templates, failure reasons). It has no table
of its own, so nothing about an import is stored between requests: the browser keeps the file's
text and sends it with each call as JSON (`{ csv, mapping?, duplicates?, funnelId? }`).

- `POST /api/crm/import/:type/preview` (`companies`, `contacts`, `deals`, `products`) parses and validates the
  whole file and writes nothing. Without a `mapping` it guesses one from the header names (field
  label, key or an alias such as "Website" → domain, ignoring case and punctuation). It returns the
  headers, the mapping, the field list, counts over every row (new, update, skip, errors, new
  companies and contacts), the first 20 rows with their status and messages, and up to 100 rows with
  errors.
- `POST /api/crm/import/:type/commit` takes the same body and imports. It returns created, updated,
  skipped and failed counts, and each failed row with its line, reason and original cells (the
  dialog offers them as a CSV download).
- `GET /api/crm/import/:type/template` is a CSV with the field labels and an example row.
- All three are for owners and admins (`@RequireTenant('admin')`); members get 403.

Rules:

- **Parsing** (`shared/import/csv.ts`, no dependency): UTF-8, header row, comma or semicolon (whichever the first
  line has more of outside quotes), `"` quoting with `""` inside, line breaks inside quotes, CRLF or
  LF, a BOM is dropped, blank lines are skipped. An unclosed quote rejects the file (400). Cells are
  trimmed; a leading `'` before `= + - @` (the export's formula guard) is dropped.
- **Validation**: each row goes through the create endpoints' zod schemas (`CreateCompany`,
  `CreateContact`, `CreateDeal`), with messages that name the column's field, e.g.
  "Email: Invalid email address". Values are normalised first: amounts like `14,000.50`,
  `14.000,50` or `€ 14 000`, dates as `DD.MM.YYYY`, buyer roles in any case. An owner is matched
  by the email of a member of this workspace; without one, the importer owns the row, as with the
  normal create endpoints.
- **Duplicates**: companies by name (trimmed, case-insensitive), contacts by email
  (case-insensitive; contacts without an email are never duplicates). Rows earlier in the same file
  count too. The dialog asks whether to **skip** them (default) or **update** them. An update only
  sets the fields the row has a value for, so an empty cell never blanks existing data, and it
  never renames (the name or email is the match key). When several companies share a name, the
  oldest is used. Deals are never treated as duplicates.
- **Deals**: the company is matched by name or created. The funnel is matched by label or key, and
  rows without one use the funnel picked in the dialog (the Pipeline's funnel), or the first funnel.
  The stage is matched by name or key within that funnel; empty means its first stage. An unknown
  funnel or stage is an error, not a silent default. The contact is an existing contact with the
  given email, or a new one when a name is given (linked to the deal's company). Each deal gets a
  `created` stage-history row and a "Deal created · Imported from CSV" activity, like a deal made
  in the app. Importing straight into the won stage does not send `crm.deal-won`, because imports
  are history, not new wins.
- **Limits**: 2 MB of UTF-8 text (413) and 5,000 data rows (400). `main.ts` gives
  `/api/crm/import` a 3 MB JSON body limit (JSON escaping adds some overhead); every other route
  keeps the 100 kB default.
- **Writes**: the commit parses the file again (the server never trusts the preview) and loads the
  lookups once (company names, contact emails, members, funnels) inside `withTenant`. Rows are then
  saved in batches of 200, each batch in its own `withTenant` transaction: the rows are validated in
  memory, their writes queued with ids generated up front, and the batch is written with a few
  multi-row inserts. If the database refuses a batch, that batch is rolled back and redone row by
  row, each row in a savepoint, so only the bad rows fail. 5,000 deals with new companies and
  contacts take about 8 seconds locally. Batches that were saved stay saved if a later one fails.
  Each batch writes one `crm.imported` audit entry with its line range and counts (not one per row).
- **Tenant isolation**: every read and write runs in `withTenant`, so RLS limits matching to the
  current workspace: an import can't find, update or link another workspace's companies, contacts
  or funnels, and a `funnelId` from another workspace is "Unknown funnel" (400). Owners must be
  members of the workspace.

The dialog (`frontend/src/modals/ImportDialog.tsx`) opens from **Import** on Companies, Contacts and
Pipeline, preset to that type: pick the type (and the funnel for deals) and a file, or download the
template; check the column mapping; preview the rows with errors and duplicates and choose skip or
update; import, and see the summary with the failed rows to download. After an import the store
reloads the workspace. The API calls live in `store/importExport.ts`.

### Export (CD-65)

**Export filter results** in the "⋯" menu of Pipeline, Companies, Contacts and Products (CD-81,
next to **Import data**) downloads the list the screen shows, with its filters applied (Pipeline:
the funnel on screen and the lost-deals view too), as `pultly-<list>-<date>.csv`. Owners and
admins only; the menu is hidden for members. The menu is only on those four list screens, and on
Projects (CD-278), where it only exports (no import): the projects the view shows (the board's
project type, or the list) with code, name, company, lead, type, stage, health, status, start, end.

Products (CD-81) are matched by name like companies (skip or update). Their columns are name,
description, unit price, unit, quantity, tax %, billing frequency ("One time", "Monthly", …, also
"yearly" or the API keys) and billing cycles (recurring only; empty renews until canceled). The
product export has the same columns plus the id, so an exported file imports back.

The file is built in the browser (`store/exportCsv.ts`, `lib/csv.ts`), not on the server, because
"what the screen shows" is defined by filters that exist only in the UI (the filter row's fields of a
deal's company and contact, its Status with Lost, owner labels for former members). A server export would
have to repeat them in SQL and could drift. Members can already read these rows through the list
endpoints, so a server export would not protect any data; the owner/admin rule is a product rule,
applied in the UI. Revisit this if exports need an audit trail or outgrow the data the browser has.

Columns: deals have the deal and company ids, deal, company, contact and their email, funnel,
stage, outcome, lost reason, value (a plain number), closing date, owner, source, fit score and days
since contact. Companies have the id, name, industry, HQ, team size, source, owner, contacts,
opportunities, open value, latest stage and last touch. Contacts have the contact and company ids,
name, job title, company, email, phone, LinkedIn, buyer role and owner.

The file is Excel-friendly: UTF-8 with a BOM, CRLF line ends, and fields quoted when they contain a
comma, semicolon, quote or line break. To guard against CSV (formula) injection, text cells that
start with `=`, `+`, `-`, `@`, a tab or a carriage return get a leading `'`; numbers are written as
numbers. The import drops that `'` again, so an exported file imports back unchanged.

## Documents: templates and generation (CD-13)

`backend/src/modules/crm/documents/`. Owners and admins upload Word (.docx) templates with merge
fields; anyone in the workspace generates a document on a deal from one and downloads it.

- **Tables** (`drizzle/0015_documents.sql`, RLS in `0016_documents_rls.sql`):
  `document_templates` (name, document type from the design's list, original file name, size, the
  merge fields found at upload, storage key, uploader) and `deal_documents` (deal, template id and
  a copy of its name and type, document name, `status` queued → running → ready | failed, error,
  storage key, size, `missing_fields`, who and when). `deal_documents.template_id` is a composite FK
  with `ON DELETE SET NULL (template_id)` (PostgreSQL 15+; written in the custom migration because
  Drizzle can't express the column list), so deleting a template keeps the documents made from it.
  Deleting a deal deletes its documents (FK cascade).
- **Merge fields** (`placeholders.ts`, the single source for the API, the upload scan and the
  reference in Settings): double braces, as the design's template dialog says, e.g.
  `{{company.name}}`, `{{contact.first_name}}`, `{{deal.headline}}`, `{{deal.amount}}` (net),
  `{{deal.vat}}`, `{{deal.total}}`, `{{deal.closing_date}}`, `{{discovery.need}}` and the other
  discovery notes (CD-14), `{{owner.name}}`, `{{workspace.name}}`, `{{today}}`. Deal lines repeat
  with `{{#lines}} … {{/lines}}` (`{{line.product}}`, `{{line.quantity}}`, `{{line.unit_price}}`,
  `{{line.total}}`, …); with the opening tag in a table row's first cell and the closing tag in its
  last, the row repeats. The design's short forms (`{{company}}`, `{{contact_name}}`, `{{price}}`,
  `{{total}}`, `{{need}}`) work too. `GET /api/crm/document-templates/placeholders` lists them all.
- **Formatting**: amounts in the deal's currency, written in the locale of the workspace currency
  like the UI (`€14,000`, `US$2,500` in a euro workspace), whole amounts without decimals; calendar
  dates as "31 October 2026" (not shifted by time zones); `{{today}}` in the workspace time zone.
  A known field without a value becomes empty (never "null") and is listed in `missing_fields`
  ("Left empty: Constraint") on the document and its timeline entry. An unknown field
  (`{{deal.amoutn}}`) stays in the document as written, so a typo is visible, and the upload
  dialog flags it as "not recognised" before saving.
- **Library**: [docxtemplater](https://docxtemplater.com/) (free core, MIT) and PizZip (MIT). No
  paid modules: the parser is our own (flat dotted keys, see `docx.ts`), and the starter template is
  generated in code (`starterTemplate()`), so it always matches the fields.
- **Upload** (`POST /api/crm/document-templates`, multipart `file`, `name`, `docType`; owners and
  admins): `.docx` only, at most 5 MB (multer's limit answers 413), not empty, a real Word zip that
  unpacks to at most 60 MB in at most 2,000 parts, and a template docxtemplater can compile (an unclosed loop is a 400 with
  the reason). The 60 MB is measured by inflating every part with a capped zlib before PizZip
  reads it, not taken from the sizes the zip claims, which a crafted file can forge (CD-104); the
  worker runs the same check before rendering. The api and worker containers also have memory
  limits (`API_MEM_LIMIT`, `WORKER_MEM_LIMIT`, 768 MB by default). `POST …/scan` runs the same checks and returns the fields without saving (the
  dialog's "Parameters found"). `GET …/starter` is the starter template; `GET …/:id/file`
  downloads a template; `DELETE …/:id` deletes it and its file.
- **Generate** (`POST /api/crm/deals/:id/documents` `{ templateId, name? }`, any member): inserts a
  `queued` document and sends `crm.generate-document` in the same transaction (202). The worker
  (`DocumentGenerator`) marks it `running`, reads the deal, company, primary contact, owner, lines and
  workspace with `withTenant`, fills the template, stores the file, marks it `ready` and writes
  "Document generated · <name>" on the deal's timeline (from the template, by whom, what was left
  empty). A broken or missing template marks it `failed` with a readable reason; it isn't retried.
  If the worker stops mid-job (a deploy, a crash), pg-boss delivers the job again and that retry
  takes over the `running` document; a first delivery only claims `queued` ones (CD-100). As a
  backstop, the nightly job (`reporting.nightly`) marks documents `running` for over an hour as
  `failed` ("Generation was interrupted. Try again.").
  The UI polls `GET /api/crm/deal-documents/:id` until it is ready or failed.
  `GET /api/crm/deal-documents?dealId=` lists a deal's documents, `…/:id/file` downloads one, and
  `DELETE …/:id` (owners, admins and whoever generated it) deletes it with its file and writes
  "Document deleted" on the timeline.
- **Files** (`infrastructure/storage/storage.service.ts`): on disk under `STORAGE_DIR`, one folder
  per tenant: `<tenant>/templates/<id>.docx` and `<tenant>/documents/<id>.docx`, written to a
  temporary name and renamed. There is no static route: a file is only streamed after its row was
  found with `withTenant`, so it needs a signed-in member (401/403 otherwise) and another workspace
  gets 404. Deleting a template, a document or a deal removes the files after the transaction
  commits. In production `STORAGE_DIR` is the `app_storage` volume, shared by api and worker, and
  the backup container archives it next to each database dump (see
  [DEPLOYMENT.md](DEPLOYMENT.md#5-backups)).
- **UI**: Settings → Document templates lists the uploaded templates (fields, uploader, Download,
  Edit, Delete for owners/admins), only the uploaded ones that Generate offers (the built-in
  "Proposal v4" browser preview was removed in CD-558); with none it shows a short empty state with
  **New template** and **Download starter template** (the only place it downloads), then the merge field
  reference. **New template** (owners/admins) takes the
  type, name and file, scans it and shows the fields before **Save template**. **Edit** (CD-487)
  opens the same dialog prefilled and replaces the .docx in place (`PUT /api/crm/document-templates/:id`).
  On a deal, the
  composer's **Documents** tab picks a template (the stage's document type first), generates, and
  lists the documents with their state, template, who, when and what was left empty, with Download
  and Delete. Entering a stage whose entry document is a Proposal opens the generation dialog, which
  follows the real job (queued, filling in, saved) and offers the download; with no templates it
  offers the built-in preview and, for admins, the way to upload one. A contact's screen lists the
  documents of their deal.
- **Not done yet**: PDF output (it needs LibreOffice or a conversion service in the worker; a
  follow-up), emailing a document, and "sent/signed" states (the built-in preview's "Mark as sent"
  is still session-only).

**Uploaded documents (CD-120).** "Import my own" on the Documents tab:
`POST /api/crm/deals/:id/documents/upload` (multipart `files`, up to 10, and `types`, a JSON list
with one type per file: Proposal, Price list, Technical specification, Contract draft, Reference
list, Other). PDF, DOCX or XLSX by extension and first bytes, up to 25 MB each. They are
`deal_documents` rows with `source = 'uploaded'`, `status = 'ready'` and their `mime_type` (the
download keeps it and its extension). One Proposal per opportunity: two in one upload is a 400, a
second one a 409 ("delete it first"), uploaded or generated (`currentProposal`: a failed generation
doesn't count). The Generate dialog leaves out Proposal templates then, and entering a Proposal
stage doesn't open it. Once a Proposal is generated (or being generated) or
imported, the tab drops the "Generate automatically / Import my own" choice; "Add documents" opens
it again for supporting documents: templates other than proposals, and every upload type but Proposal. The built-in proposal view is gone (CD-558): only uploaded templates
are listed and generated. While a document is generated its row (and the Generate
dialog) shows a progress bar with a percentage: the worker reports only queued → running → ready,
so `store/docProgress.ts` estimates it from the time since it was queued and stays below 100 %
until it is ready.

## Auth

The app handles authorization, not authentication. `AUTH_MODE=oidc` verifies JWTs from any
OpenID Connect provider (discovery → JWKS). Users are created on first request
("just-in-time"). Tenants and roles live in our database. `AUTH_MODE=dev` adds a passwordless
`/api/auth/dev-login` for local work, and the app refuses to start with it when `NODE_ENV=production`.

### Sessions that don't end mid-work (CD-88)

Signing in happens on Pultly's own pages; the backend talks to the provider (`identity/sessions.ts`,
`session.controller.ts`):

- **Password**: `POST /api/auth/login {email, password}` uses Auth0's password-realm grant with the
  sign-in application (`AUTH0_LOGIN_CLIENT_*`) and the visitor's address in `auth0-forwarded-for`,
  so the provider's brute-force protection counts per visitor. Its errors become messages that
  don't tell whether an account exists.
- **Google**: `GET /api/auth/google` redirects to the provider with `connection=` and PKCE (verifier
  and state in a 10-minute `crm_oauth` cookie); `/api/auth/callback` exchanges the code and
  redirects to `/auth/callback?result=ok|cancelled|failed|unavailable`.
- **The session**: the refresh token (`offline_access`, rotating) lives in the httpOnly `crm_session`
  cookie (SameSite=Strict, path `/api/auth`, 30 days). The browser keeps only the access token, in
  memory (`frontend/src/lib/auth.ts`), and gets a new one from `POST /api/auth/refresh` shortly
  before it expires; a reload does the same. The refresh grant asks for the same audience and
  `offline_access` scope as sign-in, and a refresh token in the answer replaces the cookie.
  Tabs take turns renewing (`navigator.locks`), because each use replaces the refresh token.
  A second presentation of a token that was just used is allowed by Auth0's refresh-token reuse
  interval, not by a cache in this API. `POST /api/auth/logout` revokes the refresh token and
  clears the cookie. These endpoints only accept JSON, which a cross-site form can't send, and
  their responses send `Cache-Control: no-store`.

The access token lasts 2 hours, so:

- **Renewal.** `getAccessToken()` renews one that is about to expire or has expired anyway (a
  laptop that slept). A reload or a deep link does the same, once: the access token is only in
  memory, and the cookie is what brings it back. When `/refresh` answers 401 the page remembers
  that and does not ask again. While the app is open, the sign-in dialog below takes over;
  otherwise sign-in is shown on the page that was opened, and that address stays, so a deep
  link is still there after signing in. Sign-in pages stay where they are (a missing cookie
  there is just being signed out). Signing in clears that memory.
- **401 anywhere.** Every API call goes through `authorizedFetch()` (`lib/api.ts`): on 401 it
  renews once and sends the request again. If that fails too, the session has ended:
  `SessionEndedDialog` opens over the app and requests wait (`lib/session.ts`) instead of failing.
  An edit is therefore neither reset nor lost; it is saved once the user signs in again, with the
  password right in the dialog or Google in a popup (`/auth/callback` posts the result back to the
  page), so the page and its unsaved edits stay; signing in as someone else doesn't release the
  waiting edits. **Sign out** in the dialog discards them. Before the app is open (start-up) a 401
  goes to the sign-in screen as before. The live-update stream reconnects with a fresh token on its own.
- Covered by `e2e/tests/session-expiry.test.mjs` (dev mode: an invalid token, the dialog, the edit
  saved after signing in again).

### Creating an account and signing in (CD-114)

- Signed out, every address shows the sign-in page (`/login`); `/signup` is "Create account". No
  CRM data loads before sign-in (`SessionGate`). Screens: `components/AuthScreens.tsx`.
- **Look** (CD-595): every signed-out screen (sign in, create account, forgot and choose password,
  invitations, onboarding) uses one glass card, `Centered` in `AuthScreens.tsx` with
  `styles/auth.css`: colour blobs behind, the logo above a 400 px card, a Privacy policy link under
  it. Password fields have a show/hide eye (`password-toggle`); a wrong password rings the field.
  `public/privacy.html` is a static page with its own styles: no scripts, nothing loaded from other
  sites.
- **Email link pages** (CD-596): Create account and Forgot password share `EmailLinkRequest` ("Check
  your email" with the envelope badge, "Resend email in N s", **Use a different email** back to the
  form with the address filled in), each with its own way back ("Already have an account? Sign in",
  "Remembered it? Back to sign in"). Both link pages share `ChoosePassword`; a bad, expired or used
  link shows the clock badge and `data-testid="link-problem"` with `data-code`. A password the server
  refuses (400 `code: password`: too weak, too common) rings the password field like the 8-character
  check (CD-599).
- **Google**: "Continue with Google" (shown when `GET /api/auth/signup/options` says so) goes through
  `/api/auth/google`, for signing in and creating an account alike. A cancelled or refused sign-in
  comes back to `/auth/callback` with a result, which the sign-in page explains.
- **Email**: Pultly confirms the address itself, before any password exists:
  1. `POST /api/auth/signup {email}` always answers 202 `{sent:true}`, so it can't tell whether the
     address has an account. The worker (`identity.signup-email`) emails a link, or, when the address
     already has an account, "You already have a Pultly account" with how that account signs in.
  2. The link is `/signup/verify#<token>` (after `#`, so it stays out of server logs). The token is
     stored as a SHA-256 hash (plus sealed with `APP_SECRET`, so a retried job can email it), works for
     24 hours and once. A new email replaces older links; asking again within 60 s sends nothing.
  3. `check` shows the address; `complete {token, password}` creates the user at the provider with
     `email_verified: true` (Auth0 Management API, `accounts.ts`) and uses the link up. A password the
     provider refuses doesn't use it up. Pultly never stores the password.
  4. `complete` also signs in (the session cookie above), so the new account opens right away.
- **Forgot password**: `POST /api/auth/password/forgot {email}` works the same way (always 202,
  `purpose='reset'` rows in `signup_requests`): a one-hour link `/reset-password#<token>`, then
  `reset {token, password}` sets it with the Management API (`update:users`) and signs in. An
  address without a password account gets an email saying how it signs in.
- **One account per email**: `IdentityService.resolveUser` refuses (409 `account_exists`) a sign-in
  subject it hasn't seen whose email already belongs to a user with another subject (e.g. Google
  after email and password). The app says how that account signs in and offers **Sign out**.
- **The user's email** (CD-222): Auth0's access tokens carry no `email`, so a Google user's address
  comes from the **ID token** of the token endpoint's answer (scope `openid profile email`, sent for
  the password grant and Google alike; `SessionTokens.identity`, decoded without a signature check
  because it comes straight from the token endpoint over TLS; an address marked
  `email_verified: false` is left out). `SessionCookies.start` saves it on every sign-in **and every
  renewal** (`IdentityService.rememberProfile`), so accounts made before get their address on their
  next sign-in or refresh; Profile, Team and the external minutes' Reply-To read `users.email`. An
  address another account already has is never taken (the one-account rule above), and saving
  never makes a sign-in fail. An access token that does carry the address (`email`, or a namespaced
  claim like `https://pultly.com/email` from an Auth0 Action) fills it in too, on any API call.
- Covered by `backend/test/integration/signup.spec.ts` and `e2e/tests/signup.test.mjs` (dev mode).

### Teams and invitations

A tenant's members and their roles live in `memberships`. Admins invite people from
**Settings → Team** (`POST /api/team/invitations`). The API returns a one-time token, which the
invite dialog shows as the link `/invite/<token>` to copy, and the worker emails the same link
(CD-7, see "Email" below). The token is found by its SHA-256 hash (`token_hash`); it is also
kept encrypted with `APP_SECRET` (`token_sealed`, AES-256-GCM), so the worker can build the email
and admins can resend or copy it later.

- **With a team** (CD-590): Invite people (the Team page in Employees, the + menu, Ctrl+K) asks for the team.
  `unitId` is optional in the API and must be a unit of this workspace with no units inside it, else 400
  (`assertLowestUnit`, people's `invited-unit.ts`; RLS hides other workspaces' units). The invitation's employee
  record (`createInvitedEmployee`) goes into that unit through `changeOrg`, so its manager is the unit's lead, else
  the nearest lead above, else the CEO, and it keeps both on accepting. Only a record with no unit that leads none
  is placed (a new one, or one an Admin added by hand without a team; audited as `employees.assigned`, `via: invitation`).
  A record that already has its place (someone removed from the workspace who stayed with the company, a unit's lead)
  keeps its unit and manager, so a re-invite never moves a lead or fails on `heads_unit`. When the email belongs to
  someone who left, there is no record to place and they join without a team. The response's `placement` (`placed`,
  `kept` with `unitName`, `none`) lets the dialog's success view say so. No emails go out for the placement: the
  person hasn't joined. With no units the dialog adds a top-level team at
  the lowest level inline (store `addTeam`).
- **Email status**: `invitations.email_status` is `queued` (waiting for the worker, or retrying
  after a failed send, with `email_error` set), `sent` (`email_sent_at`) or `failed` (every retry
  failed; `email_error` says why). The Team tab shows it under the address ("Email sent 24 Sep",
  "Sending email…", "Email not delivered: …") and polls every 3 s while one is on its way.
- **Resend** (`POST /api/team/invitations/:id/resend`, admins) queues the email again with the same
  link and gives the invitation another 7 days. **Copy link** (`GET /api/team/invitations/:id/link`,
  admins) returns the token, for when the email doesn't arrive. Both answer 404 for an invitation
  that was accepted, withdrawn or expired (or belongs to another workspace), and 409 for one from
  before CD-7 (no stored link: withdraw it and invite again) or when `APP_SECRET` changed since.
- **Pending role** (`PATCH /api/team/invitations/:id`, admins, CD-487): change Admin/Member on a
  pending invitation before it is accepted. The Team tab shows the same role dropdown as for active
  members (Admin/Member only). Members see **Invite member** disabled with a reason.
- The email names the workspace, who invited them and the role, and links to
  `APP_URL/invite/<token>`. `APP_URL` is configured, never taken from the request, so a spoofed
  Host header can't redirect invite links.

- An invitation is for one email address, expires after 7 days, and works once. Re-inviting the
  same address replaces the pending invitation.
- **No functional roles on the invitation** (CD-225): CD-224's "Administration" and "Payroll"
  checkboxes went with those roles. The request takes no `roles` (an old client's list is ignored);
  `invitations.assigned_roles` stays in the table, always empty for new invitations and never read
  on acceptance (expand/contract: a later migration may drop it).
- Accepting (`POST /api/invitations/:token/accept`) requires a signed-in user with that email,
  so a forwarded link is useless to anyone else. Onboarding also offers the invitations pending for
  the user's email without the link (`POST /api/me/invitations/:id/accept`, CD-115).
- Owners manage everyone. Admins invite, change roles and remove members, but can't touch owners
  or grant the owner role. Every tenant keeps at least one owner. Anyone can leave.
- `invitations`, like `memberships`, has no RLS because it decides access before tenant context
  exists. `TeamService` filters by tenant explicitly.

### Rate limits (CD-18)

`shared/rate-limit` caps how fast one client can call the API. Over a limit, the API answers
**429** with `Retry-After` and "Too many requests. Try again in N seconds.", which the UI shows
like any other error.

| Limit | Counted per | Allowance | Where |
|---|---|---|---|
| Every request | client IP | 1200 / minute | all routes except `/api/health` |
| Sign-in | client IP | 20 / 10 minutes | `@RateLimit('signIn')`: dev login, opening and accepting an invitation, creating an account |
| Changes | user | 120 / minute | every POST, PUT, PATCH and DELETE by a signed-in user |
| Email | user | 20 / hour | `@RateLimit('email')`: inviting, resending an invitation |
| Heavy | user | 30 / 10 minutes | `@RateLimit('heavy')`: CSV import, document templates and generation, sample data, new workspaces |

- The IP limit is a middleware, so it runs before `AuthGuard` and also counts requests with bad
  tokens. The others are a global interceptor, which runs after it and knows the user, so
  colleagues behind one office address don't use up each other's allowance.
- The client IP is `req.ip`: nginx sets `X-Forwarded-For` to Cloudflare's `CF-Connecting-IP`,
  and the API can only be reached through nginx.
- Counters are fixed windows in the API's memory (`RateLimiter`). They reset when the API
  restarts, and more than one API replica would need a shared store.
- Mark a new route that sends email or does expensive work with `@RateLimit('email')` or
  `@RateLimit('heavy')`. Sign-in is handled by the identity provider, which has its own limits.
- `RATE_LIMIT_ENABLED=false` switches it all off. Only the integration and browser test runs do
  that, because they sign in fresh users from one address all the time.

## Background jobs

pg-boss keeps its queue in PostgreSQL (schema `pgboss`), so there is no Redis to run. Pass the
current transaction to `jobs.send(name, data, tx)` so the job exists only if the business change
commits. `DealsService.moveToStage` does this for `crm.deal-won`, and `DocumentsService.generate`
for `crm.generate-document` (the worker fills the template, see "Documents" above). Add Redis later only for caching
or very high job volume.

The worker fetches up to 10 jobs of a queue at a time (and again straight away while batches come
back full) and settles each job on its own, so one failing email doesn't retry the others. A
handler gets `{ retryCount, retryLimit, lastAttempt }` to tell a final failure from one that will
be retried. Modules register their own handlers through a worker module exported from their
`index.ts` (`CrmWorkerModule`, `IdentityWorkerModule`, `NotificationsWorkerModule`).

| Job | Sent by | Handled by |
|---|---|---|
| `crm.deal-won` | CRM, deal enters the won stage (not the CSV import) | projects worker (`ProjectsWorkerModule`): the deal's project when "Create a project when a deal is won" is on |
| `projects.project-created-email` | projects, a won deal created its project | projects worker: "Project created from a won deal" to the deal owner |
| `projects.project-created-from-deal` | projects, someone creates a project from a deal | CRM worker: "Project created · <name>" on the deal's timeline |
| `crm.deal-assigned` | CRM, someone else becomes a deal's owner (create or change) | notifications: "deal assigned to you" email |
| `crm.meeting-invite` | CRM, someone else adds a member to a planned meeting, or moves, cancels or restores one (one job per member) | CRM worker (`CrmWorkerModule`): the meeting email with an .ics |
| `crm.meeting-reminders-tick` | cron, every minute (CD-376) | CRM worker (`MeetingReminderTick`): claims the due meeting reminders and queues their emails |
| `crm.meeting-reminder` | the reminder tick, one per reminder and start | CRM worker: the reminder email to its owner |
| `crm.meeting-minutes-email` | CRM, someone sends a meeting's external minutes, or retries the failed recipients | CRM worker: one email to the send's queued recipients, status per recipient |
| `identity.member-removed` | identity, a member is removed or leaves | CRM worker: off future planned meetings, "Organizer left" where they organized |
| `crm.visit-plan-email` | CRM, someone else creates or changes a salesperson's visit plan (CD-134) | notifications: "your visit plan" email |
| `identity.invitation-email` | identity, invitation created or resent | identity: the invitation email |
| `people.bank-account-changed-email` | people, an employee's IBAN added, changed or removed | people worker (`PeopleWorkerModule`): "Bank account changed" |
| `notifications.digest-tick` | cron, every 15 minutes | notifications: queues the digests that are due |
| `notifications.daily-digest` | the tick (or `POST /api/dev/digest`) | notifications: one member's digest |
| `reporting.nightly` | cron, 02:00 UTC | placeholder |

## Email (CD-7, CD-16)

Only the worker sends email, through `Mailer` (`infrastructure/mail/`), whose driver `MAIL_DRIVER`
picks:

- `log` (the default; development and tests): writes each email to the log (recipient and subject
  at info, the text at debug) and keeps the last ones in memory. Outside production it also
  appends them to `$STORAGE_DIR/dev-mail/outbox.jsonl`, which `GET /api/dev/mail?to=<address>`
  returns newest first (only with `AUTH_MODE=dev`; the API and worker are separate processes, so
  the file is what they share). Addresses at the reserved `.invalid` domain fail, so failed sends
  and their retries can be tried without a provider. In production the driver reports
  `notDelivered`, and the jobs record invitations and digests as failed instead of sent (CD-84).
- `smtp`: nodemailer with `SMTP_URL` (e.g. `smtps://USER:PASSWORD@smtp.postmarkapp.com:465`) and
  `MAIL_FROM`; any provider with SMTP works (Postmark, Resend, SES, Mailgun).

A message may carry text attachments (`attachments: [{ filename, contentType, content }]`, CD-131,
used for the meeting .ics): the smtp driver hands them to nodemailer; the log driver logs their
names and keeps them, content included, in memory and the outbox, so tests can read them.
A message may also go to several addresses (`to: string[]`), copy people (`cc`), name a
`replyTo`, and carry a `fromName` shown with the `MAIL_FROM` address (CD-133). `send` returns
`{ rejected }`, the addresses the server refused while the others got it; `/api/dev/mail?to=`
matches To and Cc.

Mail jobs (`MAIL_JOBS` in `job-types.ts`) are retried `MAIL_RETRY_LIMIT` times (default 4) with
exponential backoff from `MAIL_RETRY_DELAY_SECONDS` (default 30). Emails are plain text plus a
simple HTML version with inline styles (`infrastructure/mail/html.ts` escapes everything).
Links use `APP_URL`.

| Variable | Default | |
|---|---|---|
| `APP_URL` | `http://localhost:5173` | public address for links; required in production |
| `APP_SECRET` | `DEV_JWT_SECRET` outside production | ≥ 32 characters; encrypts invite links; required in production |
| `MAIL_DRIVER` | `log` | `log` or `smtp` |
| `SMTP_URL` | | required with `smtp` |
| `MAIL_FROM` | `Pultly <no-reply@localhost>` | sender |
| `MAIL_RETRY_LIMIT`, `MAIL_RETRY_DELAY_SECONDS` | `4`, `30` | retries of a failed send |

Production values are listed in `docs/DEPLOYMENT.md` and the root `.env.example`.

### Notification settings

**Profile settings → Notifications** (`/profile/notifications`, CD-525) shows
your own settings for the current workspace, for every role: they are yours, not the workspace's,
so since CD-489 they are not in Settings, and `/settings/notifications` redirects there (older
emails link to it). Email footers say "Profile settings → Notifications". They are columns
on your membership, read and saved through `GET/PATCH /api/profile` like the rest of the profile
(so they are per user and per workspace, and nobody else can change them):

- **Daily digest email** (`memberships.daily_digest`, the setting the profile already had since
  CD-12).
- **Deal assigned to you** (`memberships.notify_deal_assigned`, on by default).
- **Meeting invitations** (`memberships.notify_meeting_invites`, on by default, CD-207): the email
  with an .ics when someone else adds you to a meeting, or changes or cancels one you're in.
- **Visit plans** (`memberships.notify_visit_plans`, on by default, CD-207): the email when someone
  else creates or changes your visit plan.

The API names them `dailyDigest`, `notifyDealAssigned`, `notifyMeetingInvites` and
`notifyVisitPlans`; the store's `s.profile` calls them `digest`, `dealAssigned`, `meetingInvites`
and `visitPlans`. The tab lists only what is actually sent (the "Coming soon" rows were removed in
CD-207). The old browser-only "Stalled lead nudges" and "Task reminders" became the digest.

### Daily digest

Every 15 minutes `notifications.digest-tick` looks at each workspace's clock (its time zone,
CD-73). Between 8:00 and 11:59 local time it queues `notifications.daily-digest` for each member
with the digest on and an email address, unless `daily_digests` already has a row for them and
that local date. The window lets a worker that was down at 8:00 catch up, without sending a
"morning" email in the afternoon. The digest job claims the day (a new row, or a failed one being
retried), loads the digest inside `withTenant` and:

- sends it when it has something: the member's tasks that aren't done and are due before today
  (overdue) or today, by the workspace's date, on deals that aren't lost; their open deals
  (not won, not lost) with no open task from the "New task" dialog and no planned meeting still
  ahead, i.e. the Pipeline's "No next step" flag; the meetings starting today that they organize
  or take part in (planned or held, CD-130); the planned meetings they organize that ended
  more than 24 hours ago ("Not closed"); and the held meetings they organize that started in the
  last 7 days and have no summary in their internal minutes ("Minutes missing", CD-132). Each section lists up to 20 items linking to
  `/deals/<id>` or `/meetings/<id>`;
- records `skipped` without sending when all sections are empty;
- records `failed` with the error when the send throws; pg-boss retries it.

`daily_digests` (tenant-scoped, RLS in `drizzle/0018_daily_digests_rls.sql`) holds one row per
workspace, member and local date with its status (`sending`, `sent`, `skipped`, `failed`), item
count and error. `GET /api/notifications/digest` returns what your digest for this workspace
contains right now; with `AUTH_MODE=dev`, `POST /api/dev/digest` sends yours now, whatever the time.
The content and the email are pure functions in `modules/notifications/digest-content.ts`.

### Deal assigned to you

`DealsService` queues `crm.deal-assigned` in the same transaction when a deal gets an owner who
isn't the person making the change: a new deal created for someone else, or an owner change.
Saving the same owner again or taking a deal yourself sends nothing, and neither does the CSV
import. The worker checks the assignee's setting when it sends (so switching it off stops emails
still in the queue), and skips deals that were deleted or given to someone else again meanwhile.

## Visit plans (CD-134)

A visit plan says how many customer visits one salesperson should make to which companies in one
month. Plans are **monthly only** (CD-212): a fiscal quarter's progress is the sum of its three
monthly plans (see "Monthly plans, quarters add up" below). Counting the visits actually held is
"Visit plan tracking (CD-135)" below.

- **Tables** (crm module, RLS in `drizzle/0032_visit_plans_rls.sql`): `visit_plans` (salesperson,
  `period_type` `month`|`quarter`, `period_start` = first day, `period_end` = first day after,
  note ≤ 2,000) with unique (tenant, salesperson, period type, period start); `visit_plan_lines`
  (plan → cascade, company, `planned_visits` 1–99, unique per plan and company). The company FK
  has no cascade: deleting a company that is in a plan is refused with 409 ("… is in 1 visit
  plan. Remove it from the plans first."), like a company with deals; "Remove sample data" keeps
  such a company.
- **Periods** (`visit-plans/periods.ts`, pure, unit-tested; the frontend has the same rules in
  `store/visitPlans.ts`): a quarter starts 0, 3, 6 or 9 months after `tenants.fiscal_year_start_month`
  and the fiscal year is named after the calendar year it ends in. Labels: "October 2026";
  "Q4 2026" for a January fiscal year, else "Q1 FY2027 (Oct–Dec 2026)". A `periodStart` that isn't
  the first day of a period is 400. Plans keep their stored dates when the fiscal year setting
  changes later (their label then reads by months, "Oct–Dec 2026").
- **API** (`/api/crm/visit-plans`): `GET ?periodType=&periodStart=&salespersonUserId=&ids=` →
  `{ plans }` (with lines, company names, `totalPlanned`, `periodLabel`, `canEdit`), `GET /:id`,
  `POST`, `PATCH /:id` (`lines` replaces the lines, matched by company; If-Match like deals) and
  `DELETE /:id` (meetings are never touched). Who sees and changes which plans follows the permission
  matrix (CD-142, `visit-plans/visit-scope.ts`, rows `crm.visit_plans.*`): owners and admins all;
  managers see their own plans and their reports' at any depth (list, progress, report rows, Overview
  summary) and create, change and delete only their **direct** reports' (not their own);
  everyone else sees only their own, read-only. A plan the
  caller may not see is 404 (also its history), one they see but may not change is 403.
  `GET /scope` → `{ all, manageAll, seesTeam, visibleUserIds, manageableUserIds }` (null = everyone)
  for the store (`s.visitScope`: "New plan", the salesperson picker, Reports in the sidebar);
  reporting lines come from PeopleAccess (`directReportUserIds`, `reportUserIds`), so reports
  without an account have no plans. A second
  plan for the same person and period is 409 ("Mia already has a plan for October 2026…");
  duplicate companies in `lines`, numbers outside 1–99, no lines, unknown companies and a
  salesperson who isn't a member are 400.
- **History and live updates**: `record_changes` rows with `entity_type = 'visit_plan'`
  (salesperson, period type, period start, note; lines as `line_added` / `line_changed` /
  `line_removed` labelled with the company's name, like deal lines). Both tables send `crm_changes`
  hints of type `visit_plan` whose ids are plan ids (lines report their plan), and the store
  re-reads those plans (`?ids=`). Saving lines touches the plan, so its version moves.
- **Email**: when someone other than the salesperson creates a plan, changes it, or hands it to
  another salesperson, `VisitPlansService` queues `crm.visit-plan-email` in the same transaction.
  The notifications worker sends "Your visit plan for October 2026" (or "… was changed") with the
  customers, numbers, note and a link to `/visit-plans/<id>` (`notifications/visit-plan-email.ts`).
  It reads the salesperson's `memberships.notify_visit_plans` (CD-207) when sending and skips
  deleted plans and plans that are now the actor's own.
- **UI**: sidebar "Visit plans" (after Today and Calendar), `/visit-plans` (list with period and,
  for owners and admins, salesperson filters; "New plan") and `/visit-plans/:id` (customers with
  planned visits, edited in place by owners and admins and saved as you go; "Copy to next period";
  Delete; note; History). "New plan" (salesperson, month, customers, note; no period type since
  CD-212) has "Copy from previous period": the same salesperson's plan for the month before fills
  the customers, which can be changed before saving.
  "Schedule visit" opens New meeting prefilled with the company, Customer visit and the salesperson
  as organizer (`meetings.openDialog`). The store keeps the plans in
  `s.visitPlans` (loaded with the workspace).

### Visit plan tracking (CD-135)

Planned vs. held Customer visits. Every number (plan page, list, Reports, the Overview card, the
company card, both CSV exports and the daily digest) comes from **one pure function**,
`countVisits(plan, meetings, now, timeZone)` in `crm/visit-plans/visit-counting.ts`, unit-tested in
`test/visit-counting.spec.ts` (period edges in Belgrade and New York, DST, statuses, capping,
unplanned, shared visits).

- **Rules** (spec 9.1 with the Q5 decision): only `type = 'visit'`; cancelled never counts. A visit
  counts for **one** salesperson (`creditedSalesperson`): the deal's owner when that owner is the
  organizer or an internal participant, else the organizer (also for an old meeting without a deal,
  CD-213) (nobody when
  the organizer left and the deal owner wasn't there). It belongs to the period when its start date
  on the workspace clock is in [`period_start`, `period_end`). Held = status held; upcoming =
  planned and starting after now; not closed = planned and ended over 24 hours ago (a planned visit
  in between is neither). Its line is the meeting's company; held visits at other companies are
  "unplanned" and don't count. Per line `heldCapped = min(held, planned)`, `overPlan = held −
  heldCapped`; plan completion = Σ heldCapped / Σ planned. `expectedPace` is the share of the
  period passed (0 before, 1 after; by the zone's midnights, `zonedDayStart` in
  `shared/time/zoned-time.ts`); `pace` is `done` (100%), `notStarted`, `behind` (completion below
  pace) or `onTrack`. The UI colours them green, grey, amber, plain.
- **Loading** (`visit-progress.service.ts`): `progressOfPlans(tx, plans, timeZone, now)` reads the
  lines of all the plans in one query and the visits of all their periods in another (planned and
  held visits starting between the periods' zone midnights, with the deal owner and the internal
  participants as an array subquery; uses `meetings_tenant_starts_idx`), then counts each plan. No
  migration: the existing indexes cover it.
- **API** (`/api/crm/visit-plans`, before `/:id`): `GET /:id/progress` (visibility as the plan:
  members only their own, else 404) → per line planned, held, heldCapped, upcoming, notClosed,
  overPlan, completion and the meeting ids behind each number; `unplanned`; `totals`; and
  `meetings` (title, start, status of those ids). `GET /progress?ids=` → `{ progress: [{ planId,
  totals }] }` for the list (others' plans left out for members). `GET /report?periodType=
  &periodStart=&salespersonUserId=&companyId=` (owners, admins and managers, CD-142, who get only
  their own and their reports' rows; 403 for other members) → one row per
  salesperson with a plan for the period plus anyone credited with held visits there without one
  (`planId: null`, all unplanned), and `totals` (Σ capped / Σ planned again). With `companyId`
  each row is only that customer, so it shows how often it was visited across salespeople. Every
  row, the totals and the summary carry `meetingIds: { held, upcoming, notClosed, unplanned }`,
  the meetings behind each number (CD-211).
  `GET /progress-summary?periodType=&periodStart=[&salespersonUserId=|&all=1][&companyId=]` sums
  the plans of the period for the Overview card (members always get their own, whatever they ask;
  managers their team: themselves and their reports, CD-142)
  and, with `companyId`, for the company card. A missing `periodStart` means the current period
  on the workspace clock; one that doesn't start a period is 400.
- **Live**: the store's `s.visitRev` goes up on every `meeting` and `visit_plan` hint (this tab's own
  included) and on resync; `useVisitProgress(key, load)` (`store/useVisitProgress.ts`) reloads the
  numbers on screen 400 ms later, so marking a visit held updates every viewer without a reload.
- **UI**: the list shows held (capped, "+N" over plan) and completion with its pace colour; the plan
  page shows per customer held / upcoming / not closed (each number opens the meetings behind it,
  with "Open in Calendar"), "+N over plan", totals, completion, "Unplanned visits", and "Export
  CSV" for owners and admins. **Reports** (`/reports/visit-plans`, sidebar item after Products for
  owners and admins; members are sent to `/`) has the tab "Visit-plan completion": filters plan
  period (month/quarter and period), salesperson and customer in the URL, the table per spec 9.2,
  counts (held, upcoming, not closed, unplanned; rows and totals) linking to the Calendar table
  with exactly the meetings behind them (`ids=`, CD-211; see Calendar), plan links, and CSV export
  (`lib/csv.ts`: BOM, formula guard). Overview has a "Visit-plan progress" card with its own month/quarter
  selector (members: their own, "Open my plan"; owners and admins: the team or one salesperson,
  "Open the report" with the same choice). The company page's Meetings card says "Visits this
  month: held / planned" (held uncapped) when the company is in a plan of this month, and "Visits
  this quarter" when it is in a monthly plan of this fiscal quarter, summed over every plan the
  viewer can see (all for owners and admins, their own for members).
- **Daily digest**: `DigestService` counts the member's plan for this month, and this fiscal
  quarter as the sum of its monthly plans (`planGroupsOf` + `progressOfGroups`), and adds "Visit
  plan progress": "Visits planned this period (October 2026): N of M held" (N = held counted toward
  the plan). The section never makes the digest go out on its own.

### Monthly plans, quarters add up (CD-212)

Nobody makes quarterly plans any more: a quarter is tracked as the sum of its three months.

- **Writes**: `POST /visit-plans` makes a monthly plan (`periodType` may be left out; `'quarter'` is
  400 "Visit plans are monthly. A quarter's progress is the sum of its three monthly plans.").
  `PATCH` refuses `periodType: 'quarter'`, and refuses any change to a quarterly plan saved before
  (400, `QUARTERLY_READ_ONLY`); those stay readable (their page shows a note, no editing, no "Copy
  to next period") and can be deleted. No migration: the column and its values stay.
- **Counting a period** (`visit-progress.service.ts`): `planGroupsOf(tx, period, salesperson?)`
  gives one group per salesperson: for a month, their monthly plan; for a fiscal quarter, their
  monthly plans starting in it. Old quarterly plans are left out of Reports, Overview and the
  company card. `progressOfGroups` sums each group's lines per company (planned visits added up)
  and counts them with `countVisits` over the whole quarter: held, upcoming and not closed across
  the three months, completion capped per company at the quarter's sum (so a third visit in
  November counts toward a customer planned once in October and twice in November).
  `progressOfPlans` is the one-plan case (plan pages, the list).
- **API shape**: report rows carry `plans: [{ id, periodStart, periodLabel }]` (one for a month, up
  to three for a quarter; `planId` is the first) and the summary's `plans` list the monthly plans
  with their month. Reports and the Overview card keep their Month / Quarter choice; a quarter
  row links each of its months and names the months without a plan ("Oct Nov · no December plan",
  CD-224), so a quarter total that is missing a month doesn't look complete.
- **Pace tooltip** (CD-224): the completion badge's title says the expected pace in visits:
  "Behind pace: 3 of 5 visits expected by today, 1 held (60% of the period has passed)", where the
  expected number is the plan times the share of the period passed, rounded down
  (`expectedVisits`, `store/visitPlans.ts`).
- **New plan dialog** (CD-224): a wrong number marks its own row ("A whole number from 1 to 99",
  after leaving the field or saving; 100 is shown as an error, not cut to 10) and the save error
  names the customer; a customer search with no match offers "Clear search"; with one member to
  plan for, they are preselected; the month list reaches 12 months ahead.

## Working together: live updates, conflicts, change history

### Change history (CD-69)

`record_changes` has one row per changed field of a deal, company, contact or meeting (CD-130, see
"Meetings"): `entity_type`,
`entity_id`, `action` (`created`, `updated`, `deleted`, and for deals `line_added`, `line_changed`,
`line_removed`), `field` (the API's name: `title`, `stageId`, `ownerUserId`, `lostReason`, …),
`old_value` / `new_value` (jsonb), a `label` (the record's name on created/deleted, the product's
name on a line), `actor_user_id`, `client_id` (the browser tab) and `changed_at`.

- **Written by triggers** (`drizzle/0020_record_changes_rls.sql`), not by services, so every write
  path is covered: the API, CSV import (one `created` row per imported record) and worker jobs.
  Stage changes, owner changes, lost/reopen (`lostReason` set / cleared, with `lostNote`), the
  amount following the lines, and line changes (only the fields that changed) are all rows.
  Lines deleted together with their deal aren't recorded; the deal's `deleted` row says it.
- **Who**: `DatabaseService.withTenant` sets `app.user_id` and `app.client_id` next to
  `app.tenant_id`, from the request (`RequestActorInterceptor`, an AsyncLocalStorage store: the
  signed-in user and the `X-Client-Id` header). Outside a request (jobs) they are empty: "System".
- **Why not `audit_logs`**: the audit log has one row per action with the request body as `data`,
  no old value, and misses writes that don't go through those service calls (line changes'
  effect on the amount, imports, stage deletes moving deals). A field history needs old → new per
  field, written wherever the row changes, and indexed per record; the audit log stays what it is
  (a coarse record of business actions).
- **RLS**: tenant isolation as everywhere, and append-only: the policies allow SELECT and INSERT
  only, so the app can't rewrite history.
- `GET /api/crm/history?entityType=deal|company|contact&entityId=…&limit=50&offset=0` (any member),
  newest first, `{ entries, more }` (limit ≤ 200). Ids come with names (`oldLabel` / `newLabel`:
  stage, funnel, company, contact, owner); people are named only while they are members of the
  workspace, otherwise "Former member". History starts with this migration; older changes aren't
  known.
- UI (`components/ChangeHistory.tsx`): the deal's **History** card has **Activity | Changes**; the
  company and contact screens have a **Changes** card. Values are readable (stage names, amounts
  in the deal's currency, dates, "empty"), 30 at a time with **Show older changes**, and the list
  re-reads when the record changes.

### Optimistic concurrency (CD-20)

`PATCH` of a deal, company or contact takes `If-Match: "<updatedAt>"`, the version the client
edited. The database sets `updated_at` (`crm_touch_version` trigger): whole milliseconds, strictly
increasing per row, and the same moment as the history rows of that change.

- If the row is newer than the version, the update locks the row and looks in `record_changes` for
  changes after that version **to the fields this update sends**. A field someone changed since,
  to a value other than the one sent, is a conflict: 409 with `message` ("Ana changed this deal
  while you were editing. Your change to the title wasn't saved."), `conflicts` (field, current
  value and its name, who, when) and `current` (the record).
- Changes to other fields are merged (two people editing different fields don't conflict).
  Changes made earlier by the same browser tab (`X-Client-Id`) never conflict, so quick typing
  whose saves overlap is fine; another tab of the same user is told "You changed this deal in
  another window…".
- No `If-Match` (or `*`) keeps last-write-wins for API clients from before; a malformed one is 400.
- Field-level rather than "any change → 409", because the deal row changes all the time without
  anyone touching the fields being edited (a line changes the amount, logging a call sets
  `last_contact_at`, a move sets the stage), which would make most edits fail.
- The store keeps each record's version (`State.versions`) from its last load and sends it with
  every deal, company and contact edit. On a 409 the toast shows the message and the current
  value ("It now says “…”") and the workspace is reloaded, so the field shows it.

### Live updates (CD-20)

- **Database**: statement-level triggers on deals, companies, contacts, deal contacts, deal lines,
  deal tasks (tasks and to-dos), activities, products, funnels and stages, meetings and their
  participants (CD-130) send `pg_notify` on
  channel `crm_changes` when the transaction commits: `{ t: tenant, type, op, ids, dealIds,
  client }`, one per statement and tenant, ids only (null when more than 50 rows changed, e.g. an
  import: "re-read the list"). A rolled-back change sends nothing.
- **API**: each API process holds one extra connection that LISTENs (`modules/realtime`) and hands
  each notification to the streams of that tenant only. `GET /api/events` (any member) is a
  Server-Sent Events stream: `ready`, then `change` events, a comment every 20 s (nginx closes
  idle proxied connections after 60 s, Cloudflare after 100 s) and `X-Accel-Buffering: no`. It
  ends when the token expires and when the user is no longer a member (checked every 30 s). If the
  LISTEN connection drops, it reconnects with backoff and sends `resync` to every stream. It works
  with several API processes because every process listens to the database, not to each other.
- **Authentication**: the browser reads the stream with `fetch`, not `EventSource`, so it sends
  the same `Authorization`, `X-Tenant-Id` and `X-Client-Id` headers as every other call. With
  EventSource the token would have to go in the URL (kept in proxy and access logs) or a
  short-lived stream token would need its own endpoint and expiry handling; fetch needs neither,
  and each reconnect picks up a refreshed OIDC token.
- **Browser**: the stream runs in a dedicated worker (`store/live.worker.ts`, `liveStream.ts`); the
  page answers its requests for headers. Off the page, the long-lived request doesn't keep the
  page "busy" for tools that wait for network idle (the e2e tests). It reconnects with backoff
  (1 s doubling to 30 s, with jitter) and shows nothing when the stream drops; after a reconnect,
  and when the window gets focus (at most every 10 s), it re-reads everything.
- **Merging** (`store.tsx`, live updates): a hint is skipped if this tab made the change; others
  are gathered for 300 ms, then only the lists they affect are re-read (`loadWorkspace(parts)`
  re-reads those and reuses the rest of the last load), and loaded timelines of the deals
  involved. Within a list, only the rows the hints name are read (CD-98): deals, companies,
  contacts and products by `?ids=`, deal lines and to-dos by `?dealIds=` (at most 200; the API
  returns only rows of the workspace that still exist). They replace their old copies in place
  (a row that didn't come back was deleted), and deals and products are sorted as the API sorts
  them. A hint without ids (over 50 rows changed), more than 200 ids, funnels and the checklist
  are read whole, as is everything after a reconnect or on focus. A hint that names no rows of a
  list (a project task is a `task` hint with no deal) reads none of it: the API refuses an empty
  `ids=` or `dealIds=` (CD-534). Lists this tab saved stay as saved in the last load
  (`store/lastLoad.ts`: `remember` for a whole list, the workspace and the profile, CD-519;
  `update` for rows, the companies whose row a save or a status read came back with, CD-534, and
  the opportunities whose field save, stage move, Won, Lost or Reopen came back with their deal,
  `rememberDealRows` / `store/dealRows.ts`; an answer older than the row kept is skipped, and the
  late days the answer lacks are counted from the stage's target as the API counts them), so a
  refresh of other lists does not put back what was there at the last load (before the opportunities
  were kept, a colleague's company edit right after Reopen put the page back on Won). Like the reload after a failed save, it waits until this tab's own edits are saved
  (debounced typing is not sent early) and discards its result if an edit started while it loaded,
  so it never overwrites what someone is typing. An edit based on an older version is caught by
  the API (409 above).

## Frontend: store → API

The UI is a port of the Claude Design "Mini CRM v2" prototype. Screens read from `useStore()` only;
the store is the one place that talks to the backend.

- Screens are code split (`lazy` in `App.tsx`). A tab opened before a deploy still asks for the old
  chunk file names, which the new build doesn't have (CD-220). `lib/chunks.ts` (`loadChunk`) then
  reloads the page once, at most once a minute per tab, so the new version loads. Anything still
  failing reaches `ScreenErrorBoundary`, which shows "A new version of Pultly is available" (or
  "This page could not be shown") with **Reload**, instead of a blank page.

- `components/SessionGate.tsx`: sign-in (dev login or OIDC), picking or creating a workspace, and
  loading it. The store is created per workspace.
- `store/remote.ts`: loads funnels, deals, deal lines, stage to-dos, companies, contacts,
  products, the workspace settings and your profile (`lib/api.ts`) and maps
  them onto the design's lead-centric model. A lead is a deal and shows its company and primary
  contact inline. People are primary contacts plus everyone else. Backend ids are kept on the UI
  records (`Lead.companyId`, `Person.contactId`, `Funnel.id`, …).
- `store/store.tsx`: every action updates the screen immediately and then saves. Typing is
  debounced (`saveLater`, one write per field). A failed save names the change that failed and why, then
  reloads the workspace so the screen matches the database. That reload first sends the debounced
  edits still waiting and waits for writes in flight, so it never throws away other unsaved typing;
  only the failed change goes back to its saved value. Changes that touch several records (new deal,
  moving a contact) reload after saving.
- Companies are identified by their backend id, never by name (two companies can share a name):
  routes are `/companies/:id`, and pickers and filters select by id. Where names collide, pickers
  add the HQ (or a number) to tell them apart. Deals without a company aren't listed as a company.
- Deal owners: the deal Summary lists active members. Owners are matched by user id everywhere
  (Salesperson filters, bonus rows); labels come from the team list, with the email added when two
  members share a name. The deal, company, contact and task lists also return the owner's name, so
  a deal whose owner left the workspace shows "<name> (former member)" and can still be filtered.
  The Contacts list and a contact's screen show the contact's own owner, not the owner of a deal
  they are on. A contact created without an owner gets its company's owner while that person is a
  member, else whoever creates it (CD-537, `ContactsService.defaultOwner`); it can be changed per contact.
  The API accepts an `ownerUserId` (deals,
  companies, contacts) only if that user is a member of the tenant, and returns 400 otherwise.
- Updates: every PATCH body goes through `nonEmptyPatch` (`shared/validation/common.ts`), so an
  update with no fields gets 400 "Nothing to update" instead of reaching the database.
- Deleting (owners and admins only; the buttons are hidden for members and the API returns 403):
  - a **deal** takes its lines, to-dos, activity and contact links with it (FK cascade);
  - a **contact** is unlinked from every deal; deals where they were the primary contact are
    kept without one;
  - a **company** with deals is refused with 409 and a message ("… has 2 deals. Delete them or
    move them to another company first."); its contacts are kept without a company.

  After a delete the UI opens the list screen and reloads the workspace.
- Activity history is loaded per deal when a deal, company or contact screen opens (`ensureLog`).
- Deal products: the backend recalculates the deal amount when they are saved (CD-83). A product
  that is on a deal can't be deleted from the catalog.
- No made-up dates: a deal without a closing date has none (it only matches "Any closing date" on
  Overview), and a payment without a date is left out of "Funnel by payment due date" (the card
  says how many deals had payments left out). Payments are dated by the installments, or from each
  line's billing start date (CD-83).
- Stage to-dos: a playbook to-do gets a row on first touch, keyed by deal + stage + checklist item
  id (CD-32). A stage's checklist is `funnel_stages.checklist_items` (`[{ id, label }]`); renaming
  an item in the funnel builder keeps its id, so every deal keeps its tick, note and outcome, and
  the to-do rows take the new label. Labels must differ within a stage. Removing an item hides
  its to-dos; they aren't deleted. Off-playbook to-dos are rows of their own.
  - Item ids are the only key (CD-78): the labels-only `funnel_stages.checklist` column, the
    triggers that kept it in sync and the unique index on `deal_tasks (deal_id, stage_id, label)`
    were dropped in `drizzle/0021_onboarding_cleanup.sql`.
  - `PATCH /api/crm/funnels/:id/stages/:stageId` takes `checklistItems` (keep `id` to rename,
    leave it out for a new item). `PUT /api/crm/deals/:id/tasks/playbook` takes `checklistItemId`;
    a label alone is refused (400).
- Tasks from the **New task** dialog are `deal_tasks` rows too (off-playbook, `blocks_advance =
  false`) with a due date, a channel and an owner (`assignee_user_id`, which must be a member of the
  workspace). They show in Today (Late / Today / After the win, with a done toggle; see "Today" below) and on the lead's
  To-Do list, but don't count towards finishing a stage. Creating one logs "Task added" on the
  deal's timeline with the task's channel and deleting one logs "Task removed" (the timeline is history, so the first entry
  stays). **System entries** ("Deal created", "Moved to <stage>", "Moved to funnel", "Task
  removed", and "Task added" without a channel) have `activities.channel` null and show the badge
  "System", not "Research task" (CD-222; older rows were moved by `drizzle/0043_system_activities.sql`); ticking it off logs it like any completed to-do. The store keeps them in
  `leadTasks`; the other to-dos (`blocks_advance = true`) gate "Advance".
  - A task can take any of the seven channels (`CHANNELS`), labelled as on the timeline. Its
    title, owner, due date, channel and note can be edited (the same dialog, in edit mode, from
    the deal screen; `PATCH /api/crm/deal-tasks/:id`); its deal and stage can't.
  - **Overdue**: not done and due before the workspace's today. Today lists them first, the
    sidebar's Today icon shows how many, and the deal screen highlights them. The funnel's own
    tasks (each deal's stage activity) have no due date, so they are never overdue.
  - **No next step**: an open deal with no open dated task gets that flag on its Pipeline card and
    deal screen (the flag opens the New task dialog). Stage to-dos don't count: a next step is a
    scheduled action, and the flag's tooltip says so (CD-76).

- Workspace settings (**Settings → Workspace**): name, currency (ISO 4217), time zone (IANA) and
  fiscal-year start month are columns on `tenants` (`GET/PATCH /api/workspace`). Every member reads
  them; only owners and admins change them (members see the fields disabled; the API returns 403).
  A rename updates the session, so the workspace switcher shows the new name.
  - **Customer email language** (`tenants.customer_email_language`, `'en'` or `'sr'`, default
    `'en'`, CD-208): the language of the fixed text (footer, "sent by …", reply hint) in emails that
    go to customers, today only the external meeting minutes. Internal emails stay in English.
  - **Currency**: a new deal takes the workspace currency unless `POST /api/crm/deals` names one
    (`deals.currency`); existing deals keep theirs when the workspace currency changes. The UI
    writes amounts with `Intl.NumberFormat` in the deal's currency (`money`, `curOf` in
    `store/selectors.ts`), in an English locale that fits the workspace currency (`en-IE` for EUR,
    `en-US` for USD, `en-GB` for GBP, …; `en-US` otherwise), so a euro workspace still reads
    "€14,000" and a CAD one writes USD as "US$". Totals are summed per currency and listed side by
    side, workspace currency first ("$14,000 + €2,500"), never added together (`moneyTotal`). There
    are no exchange rates. Products have no currency (CD-83, see below).
  - **Time zone**: "today" (Today, overdue, a new task's default due date, the closing-date
    filters) and the dates of timeline entries and completed to-dos use the workspace time zone,
    not the browser's (`todayIso(tz)`, `momentLabel`). Due dates and closing dates are calendar
    dates and aren't converted.
  - **Fiscal year**: the filter row's "This quarter" date preset counts from the fiscal-year start
    month (`presetRange` in `store/filters.ts`).
- Profile (**Profile settings**, `GET/PATCH /api/profile`, always the caller's own): name, job title,
  phone, language, date format and start page live on `users` and apply in every workspace. The
  default funnel and the notification settings (daily digest, deal assigned) live on
  `memberships`, because funnels and notifications belong to one workspace. A name set here wins over the name in the sign-in token
  (`users.display_name_custom`). The default funnel takes effect (the Pipeline opens on it). The
  start page (`users.start_page`) is still stored and accepted, but no longer shown or used: everyone
  lands on Home (CD-288). Language and date format are only stored for now and not shown (CD-223); the digest is
  sent (see "Email").
  `memberships.default_funnel_id` has no foreign key (memberships has no RLS), so a trigger clears
  it when its funnel is deleted (0021), and the Profile screen shows "First funnel (…)" when there
  is none.
  Email and password belong to the sign-in provider and can't be changed here.
- Discovery notes on a deal (headline, need, constraint, decision maker, discovery date) are
  columns on `deals`. They are edited in the deal's **Discovery** card and merged into the proposal
  view, which shows fields that are still empty as bracketed gaps.

**Glass date fields and board cards** (CD-568, QA on staging). Every glass date field is the shared
`DateRangePicker` with `glass single` (`components/DateRangePicker.tsx`, the rule in `store/dateField.ts`): the
date is typed as dd.mm.yyyy (5.3.2027, "15. 3. 2027.", ISO and "5 Mar 2027" are taken too) or picked from the
calendar button inside the field's right edge (with a mouse a click in the field opens it too; on a touch screen
only the button does, since the keyboard's scroll would close it). Entering the field selects the date, so typing
replaces it. A dd.mm.yyyy with a two-digit day and month counts as it is typed; anything else (5.3.2027, or the
2.03.2027 that Backspace makes of 20.03.2027 on the way to another date) only on Enter or leaving the field, so a
page that saves on change never saves an in-between date. Escape drops what was typed. An impossible date
(31.02.2027) keeps the date before and says so under the field (gone when the field shows another record's
date); an emptied field clears the date where it can be cleared. The glass range
(Meetings' period) and the older time-off pickers stay calendar only. On every glass Kanban (`.pl-card`:
Pipeline, Projects, Tasks, Work orders) only a card with `draggable="true"` shows the grab cursor; a lost
or closed card, or one the caller may not move (a task or work order without the right), has the normal pointer of a link.

**The CRM glass shell and Overview** (CD-531, boards C-Overview and C-Overview-Stage). Every CRM
page renders inside `GlassShell` (`components/Layout.tsx`; Projects' pages too since CD-564): the `.gs` tokens and blobs, a glass
sidebar (Home, the workspace, Overview, Today, Companies, Pipeline, Contacts, Products, Meetings;
Today carries the overdue count) and, through `Screen`, a glass top bar with the title, search and
your menu. Ctrl+J opens the module switcher beside the sidebar. Only Overview's content is
redesigned so far (`screens/Dashboard.tsx`, pure helpers in `store/overview.ts`): the filter bar
(Pipeline chip, Salesperson, Closing date, + Filter), four KPI cards, the pipeline funnel and the
funnel by payment due date, stage conversion, the opportunities late in their stage, and Sales
bonuses. A KPI card opens the Pipeline with Overview's filters passed as `location.state.filters`
(`pipelineFilters`; not saved until the person changes one). A funnel stage or a payment period
opens a glass side panel with its numbers and opportunities, and the previous and next band.

**Today** (CD-532, board C-Today; `screens/Today.tsx`, pure helpers in `store/today.ts`). The
to-dos from New task, meeting minutes and approval requests, plus each open opportunity's next
stage step (no checkbox; due today once the opportunity has been quiet a day, else tomorrow), in
three glass cards: **Late** (due before today), **Today** (due today or later, and the "Approve the
proposal" task however old, with a Review button that opens the opportunity on Documents,
`/deals/:id?tab=docs`) and **After the win** (to-dos on won opportunities). Empty groups are hidden.
Ticking a to-do strikes it through with "To-do done" and Undo in the toast (`toggleLeadTask(id,
{ undo: true })`; the timeline entry waits until the toast has gone, so an undone tick leaves none).
A ticked to-do stays in its place until the day it was ticked ends (`deal_tasks.done_at`, already
stored), also after a reload. "Today" here is the person's own day: the browser's time zone, else
the workspace's. The chips are Due and Company; without Salesperson (in + Filter, which starts at
you) Today shows your own to-dos and meetings. "+ To-do" opens the short dialog (`taskQuick`):
Opportunity first with nothing preselected, Title, Due date, Owner. The right column has Meetings
today (the next one's time in green) and Pultly suggests, shown when meetings of the last seven days
were held without minutes (the board's example; there were no suggestion rules before). The Team
today card is no longer on Today (Workforce → Today's status has it). Editing a to-do happens on its
opportunity.

**The Settings page** (CD-280; rebuilt in CD-524 to its spec and the design G-Settings,
`screens/Settings.tsx` and `screens/settings/`) is an area of its own in the design's glass
style: no module sidebar, its own sidebar (back to the modules, the pages, your account) and a glass
top bar with the page title, search and your menu. The styles are the `gs-*` rules in
`global.css`, scoped under `.gs` with their own tokens so the rest of the app keeps its look; the
components (setting rows, summary rows with a modal, switch, segmented control, dropdown, inputs
that save on blur, tables with a ⋯ menu, tags with an add button, modal, confirm dialog with
"Move them to" pills, side drawer) are in `screens/settings/parts.tsx`. Six pages, each one long
page of sections (`/settings/<page>`): **General** (Workspace, Company details, Modules), **CRM**
(Funnels, Document templates, Sales bonuses), **Projects** (Project hierarchy, Project types,
Technicians), **Employees** (Employee record, Working time, Organization levels), **Timesheet** (Time
entry, Submission and approval) and **Time off** (Vacation, Leave and absence, Holidays). A module
page starts with the module's switch (the same setting as Modules on General; turning one off asks
first); with the module off its page keeps its place in the sidebar with an "Off" pill, the switch
card turns amber and the sections stay visible but disabled (`inert`). Funnels are edited in a side
drawer whose stages open in place; project types, vacation policies, names, signing, the working
day and the timesheet deadline are edited in modals. While Settings is open every save shows a
toast ("Changes saved" or a specific text; "Could not save. Try again." when it fails; see
`settingsToasts` in the store). The older section routes (`workspace`, `funnel`, `project-types`,
`approvals`, `holidays`, …) redirect to their page. Commented out with the spec: Custom fields,
Roles & permissions and Getting started (sample data). Settings the spec names that the app doesn't
have were not built: lost reasons as a list, a default funnel and Duplicate, deleting the
workspace, contract types, the next employee number, the org chart switch, the name of a unit's
head, where employees may be placed, required notes, locking approved weeks, business trips, the
vacation request rules and per-country tax ID rules. Members moved out to Employees → **Team**
(`/team`, `screens/Team.tsx`, owners and admins; `/settings/team` redirects there, `?invite=1`
included). Sales bonuses stay hidden from those who can't use them. Below 900 px the sidebar is a
row of pills above the content.

Settings has no Integrations or Billing tab: both were placeholders that saved nothing and were
removed in CD-207 (`/settings/integrations` and `/settings/billing` go to Settings like any unknown
tab). They come back when a real integration (CD-79) or billing exists.

## Custom fields (CD-15)

Owners and admins define extra fields for deals, companies and contacts in **Settings → Customize
Fields**; everyone fills them in. Definitions live in `custom_field_defs` (tenant-scoped, RLS in
`drizzle/0014_custom_fields_bonus_rls.sql`): record type (`deal`, `company`, `contact`), label, type
(`text`, `number`, `date`, `select`, `checkbox`, `url`), options (select only, `[{ id, label }]`),
`required` and `position`. Labels are unique per record type among live fields (case-insensitive).

- **Values** are a `custom_fields jsonb` column on `deals`, `companies` and `contacts`, keyed by
  field id (`{ "<field id>": "PO-7", "<other id>": 12.5 }`). Why a column rather than a values table:
  a record and its values are read and written together (lists, record screens, exports), so they
  come with the row at no extra query or join, and a PATCH merges into the column in one statement
  (`custom_fields || new - cleared`). A values table would pay off for querying and indexing by
  value (filters, reports on custom fields), which nothing does yet; a GIN index on the column or a
  move to a table is the path if that comes.
- **Validation** (`CustomFieldsService.validate`): every create or update that sends `customFields`
  is checked against the live definitions: unknown or deleted field ids are 400; text ≤ 2,000
  characters, numbers finite, dates `YYYY-MM-DD`, checkboxes true/false, URLs http(s) with a host
  (a missing `https://` is added), select values an option id (an option label is accepted and
  stored as its id). `null` or `''` clears a value. The PATCH merges: fields not sent are kept.
- **Required**: a required field can't be cleared once it has a value (400). A create that sends
  `customFields` (the New deal and New contact forms do) must fill every required field of that
  record type; creates that don't send any (quick "Add company", the New deal dialog's inline new
  company, the CSV import, other API clients) still work and leave the field empty, and the record
  shows the field marked with `*`. Enforcing it everywhere would make every record source
  (import, quick add) know every field first.
- **Renaming** a field or an option keeps the values (they are stored by id). An option still used
  by a record can't be removed (409, with the count); the type of a field can't change.
- **Deleting** is soft (`deleted_at`): the field disappears from the screens, forms and exports, its
  name can be reused, and writes to it are refused (400). The values stay in the records, unseen.
  The UI asks first and says exactly that.
- Endpoints: `GET /api/crm/custom-fields[?entity=]` (members too), `POST /api/crm/custom-fields`,
  `PATCH /api/crm/custom-fields/:id` (label, options, required), `PUT /api/crm/custom-fields/order`
  (`{ entity, fieldIds }`, every live field once), `DELETE /api/crm/custom-fields/:id`; all but the
  GET are owners and admins only (403 for members). At most 50 live fields per record type.
- UI: the fields show under the standard ones on the deal Summary, the company screen and the
  contact screen (saved as you type, `setCustomValue`), and in the New deal and New contact
  dialogs. Companies have no create dialog, so company fields are filled on the company screen.
  CSV **export** adds one column per live field (option labels, Yes/No, numbers as numbers).
  CSV **import** doesn't map columns to custom fields yet (a follow-up: the import field list is
  static and the row writers would need the definitions and a merge on update).

## Sales bonus rules (CD-17)

"Add the sales bonus rules in the workspace settings, so admin can only set it up or the manager
for their team. We don't want users to view it." There is no manager role yet, so owners and admins
only; a manager scoped to their team is a follow-up (it needs teams first).

- `sales_bonus_rules` (tenant, user, `rate` %, `floor` = minimum deal, `fixed` = flat amount under
  the minimum) and `sales_bonus_settings` (one row per tenant: `trigger`, "On contract signed" or
  "When fully billed"), both with RLS. Amounts are in the workspace currency.
- `GET /api/crm/bonus-rules` → `{ trigger, rules }`, `PATCH /api/crm/bonus-rules` `{ trigger }`,
  `PUT /api/crm/bonus-rules/:userId` `{ rate, floor, fixed }` (the user must be a member),
  `DELETE /api/crm/bonus-rules/:userId`. The whole controller requires the admin role, reading
  included, so members get 403 and never receive a rule. Nothing about bonuses is on
  `GET /api/workspace` (which members read).
- UI: **Settings → Sales bonuses** (owners and admins; the tab and its route don't exist for
  members) holds the trigger and a rate / minimum / flat amount per active member, saved as you
  type. Overview's **Sales bonuses** card is shown to owners and admins only, read-only, with a link
  to the tab; it computes earned and pending bonuses in the browser from the stored rules, grouped
  by the deal's `ownerId` (CD-30). The store doesn't even ask for the rules as a member
  (`remote.ts` treats the 403 as "no rules").
- A deal in another currency than the workspace's gets the rate only: the minimum and the flat
  amount are in the workspace currency and there are no exchange rates.
- Members can still read deals and their owners (as before), so a determined member could apply a
  rate they know; what is protected is the rules and the bonus figures.

## Projects (milestone 14)

The `projects` module (`modules/projects`, tables in `schema/projects.ts`, RLS and triggers in
`drizzle/0051_projects_rls.sql`, `0053_project_fields_auto_create_rls.sql`). Built so far: project
types with stages (CD-272) and client projects linked to the CRM (CD-233, CD-275), tasks
(CD-146) and work orders (CD-265). Time is logged on tasks and work orders through the timesheet
(milestone 15, see "Timesheet"); a project with time on its tasks can't be deleted (409 "This
project has logged hours. Complete or cancel it instead."), and a completed or cancelled one takes
no time until it is reopened (the lock on time entries).
- **Logged hours** (CD-277): every project read carries `loggedMinutes` (every time entry on its
  tasks and work orders, any day status) and `monthMinutes` (this calendar month in the workspace's
  time zone). The project's Report tab has them against the budget; the Projects Kanban (CD-564) has
  no list and its cards show no hours (Aleksandar, 6 Dec 2026). A `timesheet` live hint
  reads projects again. The company page shows no hours: its old Projects card had them, and the
  CD-534 Projects tab left them out (Aleksandar, 28 Nov 2026: dropped from the company page).

- **Project types** (`project_types`, `project_stages`): like funnels, a set of ordered stages for
  one kind of project (design v2; CD-255 adopted them instead of the CD-143 hierarchy). Complete and
  Cancel are a project's status, not stages. Every workspace has at least one type and every type
  at least one stage; a new workspace gets "Client project" (Planning, In progress, Review) from
  `ProjectTypesService.provision`, and the migration gave existing workspaces the same. Names are
  unique per workspace (types) and per type (stages), case-insensitively; at most 30 types and 20
  stages per type.
  - `GET /api/project-types` (any member): every type in order with its stages and project counts.
    Owners and admins (403 for members): `POST` (name, optional stage names), `PATCH /:id` (rename),
    `DELETE /:id?moveProjectsTo=<typeId>`, `POST /:id/stages`, `PATCH /:id/stages/:stageId`,
    `PUT /:id/stages/order` `{ stageIds }` (every stage once), `DELETE /:id/stages/:stageId?moveProjectsTo=<stageId>`.
    Every change answers with all types. A stage or type that holds projects is deleted only with
    `moveProjectsTo` (409 without it); a type's projects go to the target type's first stage. The
    Settings screen doesn't offer deleting a stage in use (CD-280: its Delete is disabled with "In
    use by N projects. Move them to another stage first."); a type in use asks where its projects go.
  - **Settings → Project types** (`screens/settings/ProjectTypesTab.tsx`): the list of types, the
    selected type's name, stages (rename inline, ↑/↓, ×, "New stage") and a stage-bar preview.
    `?type=<id>` selects a type. Deleting something empty uses the app's confirm; with projects, a
    dialog asks where they go. Others see it read-only.
- **Names for projects and tasks** (CD-143; `drizzle/0075_workspace_terms.sql`): `tenants`
  `project_term`, `project_term_plural`, `task_term`, `task_term_plural` (Project, Projects, Task,
  Tasks by default; 1–30 characters each). `GET /api/workspace` returns them as `terms`;
  `PATCH /api/workspace { terms }` (owners and admins, all four at once) refuses a task name that
  repeats a project name (400 with the field). The audit entry keeps `previousTerms`. `tenants` has
  no change trigger, so the service sends the live hint `workspace` itself (`pg_notify`); the store
  re-reads the workspace settings on it. The frontend reads the names with `useTerms()`
  (`store/terms.ts`: "Project" to start a label, "project" in a sentence, "a project" / "an
  activity"); the sidebar items (`NavDef.term`), page titles, crumbs, buttons, dialogs, table
  headers, Ctrl/⌘K and the "+" menu use it. Settings → Project types has a **Names** card (Save
  names, Reset to defaults; field errors). The emails "Assigned to a task" and "Project created from
  a won deal" use them too. The module is still called Projects, and Work order keeps its name.
- **Projects** (`projects`): name, optional code (≤ 20, unique among open projects), type and stage
  (a composite FK on `(tenant_id, project_type_id, stage_id)` keeps the stage one of the type's),
  `status` (`open`, `completed`, `cancelled`, with `cancel_reason` from the Cancel dialog's list),
  `health` (`on_track`, `at_risk`, `off_track`; design v2), description (≤ 5,000), start and end
  date (end not before start), `value` and `currency` (the deal's amount and currency when the
  project starts from a deal; the workspace currency when null), `budget_hours`, the CRM company (required; no cascade: deleting a company with
  projects is refused with 409 "Acme has 2 projects…"), the deal it came from (optional; deleting
  the deal clears it), the lead and who created it. The name is unique among the company's open
  projects. Design v2 replaced the spec's Archive with Complete / Cancel / Reopen (CD-256).
  Completing also moves the project to its type's last stage, as a won deal sits on the Won stage
  (CD-282); Reopen keeps the stage and Cancel doesn't move it. History
  rows (`record_changes`, entity `project`, read with `GET /api/crm/history?entityType=project`) and
  live hints come from triggers. A deal deleted since is named from its own `deleted` history row
  ("CAT 320 overhaul (deleted)"). The API also returns the deal's primary contact (`contactId`,
  `contactName`).
  - `GET /api/projects?dealId=&companyId=`, `GET /api/projects/:id` (any member). `POST /api/projects`
    (any member) `{ name, projectTypeId, companyId, dealId?, leadUserId? }`: the deal must be of the
    company and not lost (400), the lead a member (default: the creator); it starts in the type's
    first stage. From a deal, the job `projects.project-created-from-deal` puts "Project created ·
    <name>" on the deal's timeline (the projects module doesn't write CRM tables).
    `PATCH /api/projects/:id` (the lead, owners and admins; 403 otherwise): any field. Another type
    starts at its first stage unless a stage of it comes along; another company clears the deal
    unless a deal of that company comes along; `cancelled` needs `cancelReason`, open and completed
    clear it. `DELETE /api/projects/:id` (owners and admins).
  - **Automatic project on a won deal** (spec 3.2): the workspace setting "Create a project when a
    deal is won" (`tenants.auto_create_projects`, `PATCH /api/workspace` `autoCreateProjects`, off
    by default). The projects worker handles `crm.deal-won` (`autoCreateFromWonDeal`): one project
    per deal, ever: `project_auto_deals` records the deal in the same transaction, so a deal moved
    out of won and won again, or a retried job, gets no second one, even after that project was
    deleted. It takes the deal's title (numbered "(2)" when the company has an open project of that
    name), company and link, the first project type and its first stage, and the deal owner as lead
    (the first owner or admin by membership when the owner left). A deal without a company gets
    none. The deal timeline gets "Project created · <name>" and the owner "Project created from a
    won deal". The CSV import never sends `crm.deal-won`, so imported won deals create nothing.
- **Frontend**: `lib/projectsApi.ts`; `store/projects.ts` reads on demand (`useProjectTypes`,
  `useDealProjects`, `useProject`) and again when the live hints `project_type` / `project` raise
  `s.projectRev`. Neither is part of the workspace load.
- **Won deal → project** (CD-275, `screens/lead/DealProjects.tsx`): a won deal's header keeps the
  Won badge and adds **Create project** while no project links to the deal, **Open project** (the
  newest) once one does. "New project from deal" shows the deal (company · title · value) and asks
  for the name (the deal's title), the project type (the first), the lead (the person creating it)
  and previews the type's stages; a deal without a company can't start one. Creating opens the
  project and says "Project created from <deal>". The deal's Summary gets a Project row per project
  with its status. "Add starter tasks from the products" (CD-263, off by default; `starterTasks`
  on `POST /api/projects` with a deal) adds a task per product line of the deal, in its order, at
  the first stage, named after the product; a line in hours (h, hour, sat, …) sets the estimate.
- **Design v2 gaps** (CD-263):
  - Projects board cards: a progress bar (done of all tasks) and the next open task (by due date);
    since CD-564 "Next: [task], [d Mon]" and "[done] of [total] tasks done". They count the tasks
    the viewer can see (`GET /api/tasks` filters by visibility), read once for the screen.
  - The project's Plan tab lists its work orders (`screens/project/ProjectWorkOrders.tsx`: ID, Work
    order, Technician, Scheduled, Type, Status) with "New work order" for the project.
  - Ctrl/⌘K has a Work orders group ("WO-1044 · title", "Company · Status"), up to 4.
  - Not built here: the Report tab, Logged columns and Track time (milestone 15), Dispatch (CD-267)
    and the Workload report (CD-273), which are in later milestones.
- **Projects module** (CD-234, CD-229): the switcher's Projects opens `/projects` (`screens/Projects.tsx`).
  Its sidebar has Projects; Tasks and Work orders join the sidebar, the "+" menu and Ctrl/⌘K with
  their features (CD-146, CD-265); Dispatch is for later. In the module the "+" menu is "Create in
  Projects" with its own items (`module: 'projects'` on a command), the header search reads "Search
  projects, deals, companies", and Ctrl/⌘K lists its own create actions and the Projects results
  first.
  - **The Projects shell** (CD-564): every Projects route (`/projects`, `/tasks`, `/work-orders`,
    their record pages and the unlinked `/workload`) is in the CRM's glass shell (`GlassShell` in
    `components/Layout.tsx`): the glass sidebar ("Projects" in the workspace's word, the workspace,
    Projects, Tasks, Work orders; no counts, no Settings, the logo tile back to Home), the glass top
    bar (the page's title, the search that opens Ctrl/⌘K, "+", the bell and the avatar), blue, green
    and purple blobs. The module is blue (#1550B8): while a Projects page is open the body has
    `pj-mod`, which points the `--gs-green*` tokens at blue for the page and what it portals
    (menus, dialogs, popovers); the sidebar, the logo tile, avatars and the toast stay green, and On
    track is green everywhere (`.gs-badge.ok`). Pages not redesigned yet keep their content inside it.
  - **Projects Kanban** (CD-564, board S-Projects; `screens/Projects.tsx`, pure helpers in
    `store/projectBoard.ts`): Kanban only, like the Pipeline. One top row: the Type chip (one type,
    required, in the URL `?type=` and remembered in `crm.projectsType.<userId>.<tenantId>`; owners
    and admins get the pencil to Settings → Project types), Lead and Status pinned (Status one at a
    time, Open to start), Health with "+ Filter" (the row is remembered per person, page
    `projects`); on the right New project and, for owners and admins, ⋯ with Export filter
    results. No heading, summary or count (Aleksandar, 6 Dec). Won opportunities without a project get
    a glass hint ("[Company], [Opportunity]") with New project. One 280 px column per stage of the
    type (blue dot, count, "N projects", the column's short value total; "No projects" when empty).
    A card: company and the tag (health when open; a grey Completed or Cancelled when closed;
    "Opportunity lost" in red), code and name, "Next: [task], [d Mon]" (red once the date is past,
    "Next: no open tasks" otherwise), the progress bar with "[done] of [total] tasks done" (grey when
    closed; "No tasks yet"), the lead's face, the value ("No value") and "Finish", "Finished" or
    "Was due" with the end date. A card opens the Project page; the lead, owners and admins drag an
    open project to another stage ("[name] moved to [stage]"), anyone else gets a red toast and the
    card stays. No team avatars and no hours on the card.
  - **New project** (`modals/NewProjectDialog.tsx`, `s.newProject`; the glass sheet since CD-564,
    board P-New, blue in Projects and green on a CRM page): from the board, the hint or "+" →
    Project (J) a searchable company picker; from a company page ("+" → Project there) the company
    fixed; from a won opportunity "New project from opportunity" with it fixed (a summary line
    "[Company], [Opportunity], [value]", no code or dates). The opportunity picker lists the
    company's won opportunities first, then open ones ("[title], Won", "[title], Open"); lost ones
    aren't offered. Name, type, lead, code, start and end (glass calendars, dd.mm.yyyy). Create
    project stays off until the company and name are set and the end isn't before the start; the
    reason shows on hover. "+" → Task is now "Deal task" (T).
  - **Project page** (`/projects/:id`): the header (crumb, name inline, Complete / Cancel project
    with the reason pills / Reopen, "⋯ → Delete project" for owners and admins, the stage bar);
    Details (code, type, lead, health, start, end, budget (h), value, description) and Linked
    (company, deal, the deal's contact; another company asks first, then clears the deal; "Deal
    lost" when it was lost) edit inline; the Overview tab holds the History. Read-only for others
    than the lead, owners and admins. The other v2 tabs (Plan, Team, Communication, Documents,
    Report), "Coming up", the file drop, the Team card and progress come with tasks, teams and
    project documents (CD-146, CD-147, CD-271). Board cards and column heads show the value.
    **Glass since CD-565** (boards PR-*; `screens/Project.tsx`, pure helpers in `store/projectPage.ts`,
    shared glass parts in `screens/project/glass.tsx`), laid out as the Opportunity page: the
    breadcrumb "Projects / [Project]", the name (inline for the lead, owners and admins) with no
    meta line under it (the name wraps onto more lines at phone width instead of being cut, CD-565 QA on staging:
    the inline name is `TitleField` in `screens/project/fields.tsx`, a text box as tall as its lines that saves on
    leaving it or Enter, never takes a line break and can't be emptied; the read-only name an `h1`), Complete or, closed, the larger tag (a cancelled one with its reason) and
    Reopen, then the ⋯ (`components/GlassMenu.tsx`, the CRM glass dropdown shared with the Task and Work order pages, built from groups by `lib/menuGroups.ts`): Cancel
    project (the lead, owners and admins, open only), a divider, Delete project (owners and admins, a
    glass confirm); no ⋯ for anyone with neither. The status card is the stage bar only (done stages
    light blue, the current one blue; no card without stages). The tabs, kept in `?tab=` (Overview by
    default): Overview (six KPI tiles, `projectKpis`: Health in its tag colour, "Set in Details";
    Progress as done tasks of all, the Kanban card's `progressPct` (the Report counts the same way),
    "[done] of [n] tasks done"; Hours used "[logged] of [budget] h", red over it,
    "[n] h left" or "over"; Open tasks, "[n] overdue" in red; Work orders open, "[n] scheduled this
    week"; Days left, "Finish [date]" or "Late by [n] days" in red; Coming up is commented out), Plan
    (a Tasks card, a table only in stage bands named without a count, a done task's Due its due date, and the Work orders card under it, each with its title
    and the same small secondary button in its head: New task with the project locked, New work order;
    no count line; the Plan, Work orders, Team and Report tables fit the card at every desktop width
    from 1024 px: headers and names wrap, and a container query on `.pj-fit` hides the Plan's Start,
    the work orders' Type, the Team's Team and Load and the Report's Remaining on a narrow card; at phone width the
    tabs wrap, one rule for every Projects record page: `body.pj-mod .op-main .cp-tabs`), Team,
    Report and Activity (the old History, as "**Name** changed …", the system as "Pultly"). On the
    right Details, Company (Open, no way to change the company), Opportunity ("Change" for the
    lead, owners and admins; Won, Open or Lost) and Contacts (the opportunity's, read only, the
    primary one first and tagged). Commented out, not deleted (Aleksandar, 6 Dec): Communication,
    Documents and Overview's drop zone, the Plan's Kanban and Gantt, the Depends on column, the
    company select. Cancel's Other takes a typed reason (required, up to 200 characters): the API's
    `cancelReason` is a preset or that text (`cancel_reason` was already plain text; no migration).
  - **Team tab** (CD-271, `screens/project/ProjectTeam.tsx`; `project_members`, RLS in
    `drizzle/0058`): people from the org chart with their project role and hours a week, and their
    load ("24 h of 40 h, 60%", red over 100 %): every open project's hours against their weekly
    hours. "Add people" picks active employees (several at once). The lead, owners and admins change
    it (`GET/POST /api/projects/:id/members`, `PUT/DELETE …/members/:employeeId`, each answering
    with the whole team; 403 for others). The design's Open and Remaining columns (their tasks) come
    with CD-146. Since CD-565 the side Team card is gone (the tab holds the team).
  - **Documents tab** (CD-271, `screens/project/ProjectDocuments.tsx`; `project_files`, RLS in
    `drizzle/0060`): folders (Contract, Brief, Design, Client material, Deliverable) as filters with
    counts, a drop zone ("Drop files here to add them to this project, or Upload"), and the files
    with folder (inline), linked to, added by, date and size; a name downloads it. The deal's
    generated documents show too ("From the deal", in Contract; managed on the deal). Any member
    adds files (`POST /api/projects/:id/files`, multipart, at most 25 MB, rate limit `heavy`) and
    downloads them (`…/files/:fileId/download`, always an attachment with `nosniff`); the one who
    added a file, the lead, owners and admins move (`PATCH`) or delete it. The bytes are in storage
    under `projects/<projectId>/<fileId>`; deleting a file or the project removes them after the
    commit. The Overview tab has the same drop zone (into Client material). "Linked to" a task or
    work order comes with those (CD-146, CD-265).
  - **Communication tab** (CD-271, `screens/project/ProjectCommunication.tsx`): the emails logged on
    the project's deal (its timeline's "Email sent · …" entries, the CRM composer's "Send & log"),
    newest first, with "New email", which logs one there the same way, to the deal's contact.
    Without a deal it says to link one. There is no mail integration yet (Later: Integrations), so
    nothing is sent from here, as in the composer.
  - **Company page**: the Projects tab since CD-534 (see "The company page"): every project of the
    company with its stage, lead and opportunity and an "In progress" / "Complete" tag, or "A
    project starts here when an opportunity with X is won."; the tab has no "+" of its own, the
    header's "+" → Project starts one with the company fixed (e2e `projects.test.mjs` TC 1).
  - **Ctrl/⌘K** finds projects by code, name or company (read while the palette is open).
  - **Settings → Workspace**: "Create a project when a deal is won" (owners and admins).

### Tasks (CD-146)

- **Tables** (`drizzle/0061` generated, `0062` custom):
  - `tasks`: a number per workspace (T-1, T-2, …), the project, a stage of the project's type
    (`tasks_stage_fk`, `ON DELETE SET NULL (stage_id)`), name, status `todo | in_progress | on_hold
    | done` (On hold carries `on_hold_reason`, a check keeps the two together), description,
    start/due (due not before start), estimate (0.25 to 9,999 h in quarter hours), `done_at`.
  - `task_counters`: the last number per workspace, raised with `insert … on conflict do update …
    returning` in the creating transaction, so a number is never reused, also after a delete.
  - `task_assignments`: one row per person and task (employees, with or without an account).
    Removing someone sets `active = false` and keeps the row ("Not assigned any more"; their hours
    stay in totals once time entries exist).
  - RLS, version triggers, history (`record_changes`, entity `task`; assignees as
    `participant_added` / `participant_removed` from `projects_record_assignment_changes()`, like a
    meeting's participants) and live hints `task` (assignees report their task).
- **Follows the project:** a new task starts at the project's current stage; when the project
  changes type its tasks move to the new stage; deleting a stage moves its tasks with its projects
  (or clears their stage), deleting a type moves them to the target type's first stage. Deleting the
  project deletes its tasks.
- **Visibility** (`task-access.ts`, pure and unit-tested): owners and admins, the project lead, the
  project team, the task's active assignees and their direct managers act; their indirect managers
  only read (403 on changes). Everyone else gets 404, and `GET /api/tasks` filters with the same
  rules in SQL (`visibleWhere`), so lists and search never show a hidden task. The Administration
  role is gone (CD-225), so admins cover HR's view.
- **Who changes what:** the team, the lead and admins create tasks; anyone who can act edits one.
  Owners, admins and the lead assign anyone, a direct manager their direct reports, and everyone
  themselves. The lead (of both projects, to move it) and admins move and delete a task. A task
  with time logged on it is kept: 409 "Mark it done instead" (`time_entries_task_fk` restricts).
- **API:** `GET/POST /api/tasks` (`?projectId=`, `?assigneeId=<id|me>`, `?status=`, `?q=`: name,
  "T-12", project), `GET/PATCH/DELETE /api/tasks/:id`, `POST /api/tasks/:id/assignees`, `DELETE
  …/assignees/:employeeId`, `GET …/history` (the CRM history's shape, with stage and project names;
  the CRM history endpoint never serves tasks), `GET /api/tasks/loggable` (the caller's own). Each
  task says the caller's `access` (`act` / `read`) and `canManage`.
- **Time (milestone 15):** `canLogTime(tx, employeeId, taskId, date, hours)`, the pure
  `logTimeRefusal` and `loggableTasks(tx, employeeId)` are exported from `modules/projects`
  (`task-log.ts`): an active assignee, a task that isn't Done, an open project. The timesheet uses
  these and doesn't reimplement the rule; CD-147 adds the per-person hour limit.
- **Screens** (CD-283; `lib/tasksApi.ts`, `store/tasks.ts`, read on demand and again on live hints
  `task` and `project` via `s.taskRev`):
  - **Tasks** (`/tasks`, a sidebar item of the Projects module): since CD-567 (board G-MyTasks;
    `screens/Tasks.tsx`, pure helpers in `store/taskBoard.ts`) the glass Kanban only: To do, In progress,
    On hold, Done (280 px columns, a status dot, "[N] tasks" and the estimate); cards by due date
    (undated last), with the ID, the due tag ("Due 13 Oct", red "Late, 9 Oct"), the name, a blue dot
    and "[project], [company]", the on-hold reason, the people and the estimate; one link to the Task
    page. Dragging changes the status (On hold asks why; read-only cards don't drag). One toolbar row:
    Project and Assignee ("Me") pinned, Due with + Filter, the count "[N] tasks, [H] h estimated",
    New task. The filters last until the page is left. The Table view went (Aleksandar, 6 Dec).
  - **Task page** (`/tasks/:id`): crumb "Tasks → project → T-12", the name inline, Mark done /
    Reopen, the status bar, the meta line; Details (assignees as chips, "Add" picks the project
    team first, then others, "No account yet"; stage; start; due, red when late; estimate; project;
    company), Description and History (`GET /api/tasks/:id/history`). "⋯" moves it to another
    project or deletes it (the lead, owners and admins). Read-only for indirect managers.
    **Glass since CD-566** (boards T-*; `screens/Task.tsx`, `screens/task/*`, `store/taskPage.ts`), laid out
    as the Project page: "Tasks / T-12" and the name (the Project page's wrapping `TitleField`, disabled when read-only), with no meta line (the project is on the Project card, the status in
    the status bar, the due date in Details; Aleksandar's local check);
    Mark done or Reopen and ⋯ (`components/GlassMenu.tsx`: Move to another project, a divider, Delete task in red: a glass confirm, or "T-12 can't
    be deleted" with Mark done when hours are logged); the status card (blue chevrons, the red
    on-hold box). Tabs, kept in `?tab=`: Overview (Description, Checklist), People and hours (people are added
    and taken off here; the limit edit shows its error or the room left on a row under the person), Time (the glass
    TimeCard), Comments, Activity (the History, "System" for no person, "Waits for" rows left out). **The Files tab is
    hidden** (local check, round 3, as the Project page hides Documents): `TaskFiles` stays, commented out, and
    `?tab=files` opens Overview. On the right Details (Start, Due, Estimate: no Stage row, the stage is set by New task and the Plan; no Status select, the status bar
    does it; no Assignees, People and hours does it), Project (stage and lead) and Company. At phone width the tabs
    wrap and the four status steps shrink to fit (`.pj-task`). Delete says "[name], its checklist, comments and activity are deleted.";
    People and hours has fixed column widths (a limit being edited moves nothing) and fits its card from 1024 px up
    (staging QA): names wrap, and a container query on the card (`.pj-fit`) tightens the columns below 700 px,
    takes Approved to zero width only below 580 px (windows of about 1181 to 1270 px; every column shows at 1024, 1280
    and 1366 px) and drops the faces below 540 px; phones scroll inside the card. Read-only access gets "You can see
    this [task] but not change it" in the workspace's word from the page and the API. The Time card says "[logged] of
    [estimate] logged" once, with "[n] over" in red only when over; Add people shows a group header only with two
    groups; Projects checkboxes are the module blue. **Deleting a task deletes its files** (Aleksandar, 6 Dec:
    with Documents hidden they could be seen nowhere): `DELETE /api/tasks/:id` removes the
    `project_files` rows of the task in its transaction and the stored bytes after the commit.
    **Dependencies are hidden** until they are built: the Waits for select, the Dependencies card and
    the cards' "waits for" line are commented out; `waitsForTaskId`, `dependencies` and the API stay.
    **The hour limits can't add up to more than the estimate** (Aleksandar's local check): people without a limit
    don't count; without an estimate any limits go. Assigning with limits and changing a limit are refused
    (400 "Limits add up to [x] h, more than the [y] h estimate.") when they raise the total past the estimate, and an
    estimate below the limits set is refused ("The limits on this task add up to [x] h. Lower them first, or keep
    the estimate at [x] h or more.", in the workspace's word for a task: the API reads `tenants.task_term` through
    `projects/terms.ts` `taskWord` only when it refuses); `hour-limits.ts` `limitsProblem`, `estimateProblem`, mirrored in
    `store/taskPage.ts`. Tasks that broke the rule before stay as they are; a change that doesn't raise the total goes.
  - **On hold** always asks why first (`useTaskUpdate` in `screens/task/parts.tsx`: the presets or
    the person's own words), then the page shows the reason in a red box, editable. The dialog's text and the
    read-only toast use the workspace's word for a task (`store/taskBoard.ts` `holdDesc`, `cannotChangeText`).
  - **New task dialog** (`s.newTask`): Task, Project (fixed from a project's Plan tab), Due,
    Estimate (quarter hours, checked before sending), Assignees. The glass sheet since CD-567 (board
    T-New): projects as "[project], [company]", Start, Due (the due date can't be before the start)
    and "Estimate, h" in a row, and the signed-in person ticked to start with ("[name] (you)") when they
    can take tasks. The On hold presets no longer have "Waiting for another task" (dependencies are
    hidden); tasks already on hold with it keep it.
  - **Project page:** a **Plan · N** tab (Table grouped by stage in bands; Kanban by status or by
    stage, dragging changes that) and "Coming up" on Overview (the next five open tasks by due date).
    The board's cards and the list show the team as stacked avatars (`team` on each project).
  - **"+" and Ctrl/⌘K:** "Task" (K; "Project task" outside Projects, for the open project on its
    page), Go to → Tasks, and a Tasks results group ("T-12 · name", by number, name or project).
  - **Profile settings → Notifications:** "Task assignments".
- **Several people, hour limits** (CD-147, `drizzle/0063`, `0064`):
  - `task_assignments.hour_limit`: per person, 0.25 to 9,999 h in quarter hours, null for none.
    Only the lead, owners and admins set it (when assigning, `hourLimits`, or `PATCH
    /api/tasks/:id/assignees/:employeeId`), also below the hours logged; the history records each
    change ("Hour limit for Ana: 8 h → 6 h"). At most 50 people on a task.
  - **People and hours** (`GET /api/tasks/:id/hours`, `task-hours.ts`, pure and unit-tested): a row
    per current person and per removed person with hours (limit, logged, approved, remaining, used %
    with the bar level: neutral below 80 %, amber from 80 %, red from 100 %), and the total. The task
    limit (sum of limits) shows only when every current person has one. The lead, owners, admins
    and the people's managers see every row; anyone else their own hours and the others' names.
    The card sits at the top of the task page's right column (six columns don't fit under Details).
  - **Hours:** `taskHours()` is the one read of logged and approved hours: the person's time
    entries on the task, approved ones being those on approved days (CD-152). The dev-only `POST
    /api/dev/tasks/:id/hours` (browser tests) writes a time entry on a day of its own in January
    2026, approved when asked. `task_time_fixtures`, the stand-in before, is unused and dropped in
    a later release (expand, then contract).
  - `canLogTime(…, { block })`: an entry past the person's own limit is refused (`over_limit`);
    one person's hours never count toward another's. The Timesheet uses `hourLimitBlock` (below).
- **Dependencies** (CD-269, `drizzle/0065`, `0066`): `tasks.waits_for_task_id`, a task of the same
  project, never itself (check) and never one that already waits for it (TasksService walks the
  chain: 400 "That task already waits for this one"). Deleting the task it waits for clears it
  (`tasks_waits_for_fk`, `ON DELETE SET NULL (waits_for_task_id)`); moving either one to another
  project clears it both ways; the history names it ("T-3 · Survey"). Lists carry `waitsFor` in brief
  (number, status, due; not the name, as the caller may not see that task); one task's read adds
  `dependencies` (Waits for / Blocks, with names, filtered by visibility). Screens: "Waits for" in
  Details, the Dependencies card, "↳ waits for T-3" on kanban cards (amber while open), the Plan
  table's Depends on column, and the Plan tab's **Gantt** (`ProjectGantt.tsx`, plain HTML and SVG:
  bars from start to due by stage, today marked, an arrow from the dependency's due date to the
  task's start, "Starts before T-3 is due (12 Oct)" while that one is open).
- **Checklist, files, comments** (CD-270, `drizzle/0067`, `0068`; `task-notes.service.ts`):
  - `task_checklist_items` (text, done, position; at most 100) and `task_comments` (author, body),
    both cascading with the task, with RLS and live hints `task`. Whoever can see the task reads
    them; whoever can act on it adds, ticks and edits items and posts comments
    (`TasksService.require`, the same 404 / 403 as the task). A comment is deleted by its author,
    owners or admins. Every change answers with the whole list.
  - **Files** are project files with `project_files.task_id` (`POST /api/projects/:id/files` with
    `taskId`, a task of that project): the task page lists them, and the Documents tab shows "Linked
    to: T-12". Deleting the task keeps the file in the project (`ON DELETE SET NULL (task_id)`).
  - Screens (`screens/task/TaskNotes.tsx`, under Description): Checklist ("N of M", a 4 px bar,
    checkbox, inline text struck through when done, ×, "Add an item" with Add or Enter), Files ("New
    file", extension tiles coloured by type, a name downloads), Comments (avatar, name · date, text,
    "Comment"). @mentions emailing people come later.
- **Work type** (CD-268, `drizzle/0069`, `0070`): `employees.work_type` Office / Service / Both
  (default Office), an employment field (owners and admins change it; in the employee's history) that
  the directory shows to everyone, because pickers filter on it: task assignees are Office and Both,
  work order technicians Service and Both. Settings → Projects → **Technicians** (`GET
  /api/technicians`, owners and admins) lists everyone with their team, work type (inline) and open
  tasks; the employee card's Work section has the same field.
- **Work orders** (CD-265, `drizzle/0071`, `0072`): `work_orders` (numbered WO-1001, WO-1002, … per
  workspace from `work_order_counters`, never reused), `work_order_technicians` (several, the first is
  the lead, CD-259). Status Unscheduled / Scheduled / In progress / On hold / Completed; On hold carries
  a reason. Scheduled needs a technician, a date and a start time (a database check): setting all
  three moves an Unscheduled order to Scheduled, clearing one moves it back. Technicians must be
  active people with the Service or Both work type (400 otherwise). Type: installation, repair,
  maintenance, inspection; priority normal or urgent; duration in quarter hours (default 2 h).
  `GET/POST /api/work-orders`, `GET/PATCH/DELETE /api/work-orders/:id`; every member sees every work
  order; owners, admins, the project lead, the order's technicians and the one who created it change
  it (`canChange`), owners, admins and the creator delete it (`canDelete`). Live hint `work_order`.
  Sidebar **Work orders** (`screens/WorkOrders.tsx`, pure helpers in `store/workOrderBoard.ts`): since
  CD-568 (board W-Kanban) the glass Kanban only (the Table and its toggle went): Unscheduled,
  Scheduled, In progress, On hold, Completed in 280 px columns with "[N] work orders" and the
  durations' total; a card has the company and Urgent, "WO-n, title", the site, the type and project
  tags, the hold reason, the technicians ("Assign later") and the scheduled time, and opens the work
  order. One toolbar row: Technician (Me too) and Type pinned, Priority and Company with + Filter
  (remembered per person and workspace, page `work-orders`), "[N] work orders, [U] urgent", and
  "New work order" (`modals/NewWorkOrderDialog.tsx`, the glass sheet: the company searched, the
  project "[project], [company]" when fixed from a plan, a dd.mm.yyyy date (typed or picked) and a typed start;
  "+" → Work order, W). Dragging a card changes the status; On hold asks why (the glass HoldDialog,
  shared with the work order page). Who changes the status and the Completed lock: CD-148 below.
- **Work order page** (CD-266, `screens/WorkOrder.tsx`, `/work-orders/:id`; `drizzle/0073`, `0074`):
  - **Glass since CD-569** (boards W-Order*, W-Hold, W-AddTech), laid out as the Project page: "Work orders /
    WO-n" and the title (it wraps at narrow widths: the Project page's `TitleField`), with no meta line (the status bar has the status, Details the priority); Mark completed (or Reopen)
    and the ⋯ menu with "Delete work order" in red (a glass confirm). No Put on hold button: the status
    bar's On hold step opens the hold dialog; under the bar the On hold box or "Completed on dd.mm.yyyy.
    Reopen it to change it.". The ⋯ menu and the project, site contact and customer pickers are
    `components/GlassMenu.tsx`, the CRM glass dropdown (Aleksandar's local checks, 6 Dec). Below 600 px the five
    steps shrink to fit with whole labels and the tabs wrap. Tabs, kept in `?tab=` (Job by
    default): Job (the job and the checklist), Schedule (technicians, the first one leads, untagged and
    with no control to change it; a dd.mm.yyyy date, read only too, and a typed start; the duration in hours; the values at one
    left edge; Add technicians says "Everyone is already on this work order." when no one is left), Report and
    sign-off, Time (the glass TimeCard, "10:00 to 11:30", one line "3 h of 2 h planned" and the bar, both red when over, no
    "left of the planned time" line), Activity (the History). On the right Details (Number, Type,
    Priority, Where, Equipment, Created with `createdByName`), the Project card (stage and lead; the project is
    set only here, with "Change": "No project", then the company's open projects) and **Site contact**: `work_orders.site_contact_id` (`drizzle/0136`, composite FK to `contacts`, ON DELETE
    SET NULL of that column only), one of the work order's company's contacts (400 otherwise), picked
    with "Change" ("No site contact" first, then each contact with the job title under the name, then "New contact":
    the glass CompanyContactDialog at the order's company, and the new contact comes back picked); the response
    carries `siteContactName` and `siteContactJobTitle`; under it the site address in a white field (the pin
    inside it, saved on blur) with its Map link. No Company card and no company link (the site contact names the company).
  - Header: crumb "Work orders → (project) → WO-1044", title inline, the meta line (company · project
    · stage · technicians · "Wed 4 Nov, 08:00–16:00"), Put on hold (the shared reason dialog), Mark
    completed or Reopen, the status bar, and the On hold reason in a red box.
  - Details: company, project (the company's), where (`work_place`: at the customer / in the
    workshop), site (`location`), type, priority, equipment. Job. Schedule: technicians (Service and
    Both only; the first leads), date, start, duration.
  - Checklist: `work_order_checklist_items`, the same card as tasks (`ChecklistCard`; the Add field clears on Enter and adds are saved one after another, `store/checklistAdds.ts`; after a refusal the adds queued behind it are not sent, the first text not added goes back in the field and the rest are listed under it, and Enter sends them again).
  - Report and sign-off: what was done, materials, the customer who signs, picked from the company's contacts
    (or New contact) and the site contact until another is picked (`customerOf`); it is still stored as the
    name in `customer_name` (no migration, names typed before stay readable); "Customer signs off" records
    `signed_off_at` and who recorded it, needs the name (a check keeps it while signed), and can be
    undone.
  - History (`GET /api/work-orders/:id/history`): the order's fields (`work_orders_history`) and its
    technicians added, removed and the new lead (`projects_record_technician_changes`). Technicians
    are changed by difference, not deleted and re-added, so the history shows real changes.
  - Track time (CD-276): the timesheet's entries, see "Timesheet".
  - Settings → Technicians' "Open work" counts open work orders too.
- **Work order status and lock** (CD-148, design v2): the technicians, the project lead, owners and
  admins change the status (`canSetStatus`, 403 for others, the creator included); the kanban drag,
  the table's status select, the status bar and the header buttons follow it. Mark completed is
  immediate (no dialog) and sets `completed_at`; Reopen needs no reason. A Completed order is
  `locked`: fields, technicians, sign-off and the checklist answer 409 "Reopen it to change it", and
  the only change allowed is to another status. Status changes are in the history; no extra emails.
  `canLogWorkOrderTime` / `workOrderLogRefusalFor` (`work-order-log.ts`, exported from the projects
  module) are milestone 15's rule for time on a work order: a technician on it, not Completed;
  `loggableWorkOrders` lists them (also leaving out those of a closed project). The trigger on
  time entries enforces the lock (see "Timesheet"). A work order with time is kept: 409 "Complete
  it instead".
- **Email "Assigned to a task"** (job `projects.task-assigned`, projects worker): to someone with an
  account assigned by another person, when they're still on the task and `memberships.
  notify_task_assigned` is on (read when sending). Number, name, project, company, due date and a
  link to `/tasks/:id`.

### Report tab and Workload (CD-261)

Design v2 (`Projects Prototype.dc.html` `#project-report`, `#workload`) compares logged time with
**estimates**, not hour limits; the owner chose it over a limit-based Time report screen, so the
limit report below has an API and no screen. `project-report.ts` holds the rules (pure,
`test/project-report.spec.ts`); `project-reports.service.ts` reads tasks, their current people and
`time_entries`.

- **Shares:** a task's estimate is split evenly among its current people, so "By person" adds up to
  "By stage"; logged hours are each person's own entries (removed people keep theirs, with no share).
- **Report tab** (`GET /api/projects/:id/report`, every member): the summary line ("33% done, 2 of 6
  tasks. 14 of 20 hours logged against a budget of 100 hours; …", built in
  `screens/project/ProjectReport.tsx`), **By stage** (stages in order that have tasks, then "No
  stage": tasks done / total, estimate, logged (red when done tasks ran over their estimate),
  remaining on open tasks, Done (done tasks of all, as the Overview tile and the Projects card since
  CD-565; the API's `donePercent` by estimate is no longer shown), latest due date, red when one is late) and **By
  person** (open, overdue, estimate, logged, remaining, "vs estimate" on finished tasks, red above
  +5 %). The forecast finish slips by the latest late task's days, plus 5 when work is on hold.
- **Workload** (`GET /api/workload`, screen `/workload` "Reports · Workload", Ctrl/⌘K → Go to →
  Workload; no sidebar item, as in the design): open tasks of open projects; each person's remaining
  share spread evenly over the task's days from its start (or today) to its due date (today when
  late, the start without one), summed per week for this week and the next seven, by team (org
  unit); over 40 h in a week is red. "Workforce → Planner" is plain text until the Planner exists.
- Both reload on task changes (`taskRev`) and on project and time changes (`projectRev`).

### Effective time and hour limits (CD-149)

The backend part (CD-248); it has no screen (see above). Pure rules are unit-tested
(`test/time-report.spec.ts`); `test/integration/time-report.spec.ts` covers the jobs, Block and
the report, and `test/performance/time-report.spec.ts` the performance target (nightly, CD-250).

- **Which hours count:** logged = every time entry of the person on the task (draft, submitted,
  rejected and approved days); approved = entries on approved days. Work order time and absences
  aren't task entries. Totals are always summed when read (index `time_entries_task_employee_idx`,
  `drizzle/0085`); only the alert state is stored.
- **Settings** (`drizzle/0085`): `tenants.hour_limit_mode` `warn` (default) or `block`, in `PATCH
  /api/workspace` (`hourLimitMode`); `memberships.notify_hour_limits` ("Hour limit warnings" in
  Profile settings → Notifications, on by default), in `PATCH /api/profile` (`notifyHourLimits`).
- **Block mode** (`hour-limits.ts`, `hourLimitBlock`): the Timesheet (cells, entries, Copy last
  week) refuses an entry that takes someone past their own limit on a task with 400 "You have 1.5 h
  left on T-142 (limit 8 h). Ask <lead> to raise your limit." Lowering hours is always allowed, so
  people already over the limit when Block is turned on keep their entries and can't add more;
  Copy last week leaves out the hours that don't fit. People without a limit (and removed people)
  are never blocked. Warn mode saves them; the report flags them "Over limit".
- **Alerts** (`task_limit_alerts`, RLS in `drizzle/0086`): per person and task, `level` 0, 80 (from
  80 % of the limit) or 100 (from the limit). The timesheet sends `timesheet.task-hours-changed {
  tenantId, taskId, employeeId }` in the transaction of every change to someone's task entries; the
  projects worker moves a To do task to In progress on its first entry and calls
  `refreshLimitAlert`, which locks the row, recomputes the level and, only when it goes up, queues
  `projects.limit-alert` for the highest threshold crossed: "Hour limit almost reached" to the person
  and the lead, "Hour limit reached" also to their direct manager, each member once. Going down
  sends nothing, so crossing again later sends again. Assigning, removing someone and changing a
  limit recompute it in the request (raising a limit clears the alert at once). The email job skips
  members with "Hour limit warnings" off and people already back below that level.
- **The report** (`GET /api/time-report`, `GET /api/time-report/csv`; `time-report.ts` builds it,
  `time-report.service.ts` reads it): `groupBy=project` (Project › Stage › Task › Person; tasks
  without a stage sit under the project; stages are the spec's phases) or `person` (Person › Project
  › Task); `period` all (default), this_month, last_month, this_quarter and this_year (by the fiscal
  year start), or range with `from` and `to`; filters `companyId`, `projectTypeId` (the kind),
  `projectId`, `unitId` (the unit and those below it), `leadUserId`, `employeeId`, `status` (task),
  `onlyOver80`. Each node has limit (a person's own; a task's when every current person has one;
  groups sum the known ones, `limitPartial` otherwise), logged and approved in the period, all-time
  logged, and remaining, used % and the flag (`eighty`, `reached`, `over`) against all-time logged.
  Removed people stay with their hours (`notAssigned`).
  - **Who sees what:** the people on tasks whose hours the viewer may see: their own; as a project's
    lead, everyone on it; as a manager, their direct and indirect reports; owners and admins all.
    Totals only add up what they see. CSV: owners and admins, project leads and managers (403
    otherwise). The spec's Payroll and Administration roles were removed (CD-225), so there is no
    "approved only" view.
  - **CSV:** the screen's rows in order (subtotals included) with the path in the first columns,
    then Total; UTF-8 with a BOM, CRLF, numbers as numbers, text guarded against formulas.
  - **Performance:** three plain queries (hours per person and task, tasks, people) joined in code.
    One big join depended on row estimates, which are far off for rows added since the last ANALYZE,
    and then took seconds. With 100,000 entries, 2,000 tasks and 200 people a request takes about
    0.15 to 0.35 s locally.

## Timesheet (milestone 15)

The `timesheet` module (`modules/timesheet`, tables in `schema/timesheet.ts`, RLS, the lock trigger
and live hints in `drizzle/0077_timesheet_rls.sql`). Spec: "Functional spec: 15 · Timesheet and
approvals" in Linear; design `docs/design/Timesheet.dc.html`. Built so far: weekly time entry
(CD-152), time from the task and work order pages (CD-276), the settings, public holidays and
the deadline with auto submit (CD-153), the approval mode (CD-156), the Late status (CD-155),
the reminder and after-deadline emails (CD-154) and the approval screen (CD-157).

- **Tables:**
  - `time_entries`: one person's hours on a task **or** a work order (a check) on a date, whole
    minutes in steps of 15 (15 to 1,440), an optional note (up to 500 characters). Several entries
    per person, row and day are allowed (the task and work order pages log entries, CD-276); a
    timesheet cell is their sum. Deleting the employee takes them along; deleting a task or work
    order with entries is refused (`ON DELETE RESTRICT`, mapped to 409 "… instead").
    `start_time`/`end_time` (CD-276, `drizzle/0078`): Start → End on the work order page, both or
    neither, and then `minutes` is their difference (`time_entries_span_ck`). Changing the hours
    (in the grid or as hours) moves the end; past midnight the times are dropped.
  - `timesheet_days`: a day's status once it was first submitted (`submitted`, `rejected`,
    `approved`, or `draft` after a Recall; without a row a day is Draft), who submitted it and
    when, `first_submitted_at` (CD-155, `drizzle/0082`, kept through Recall), and the approver's
    decision (CD-157, `drizzle/0087`): `approved_at`/`approved_by_user_id`,
    `returned_at`/`returned_by_user_id` and the latest `comment` (1 to 1,000 characters), and the
    employee's answer (CD-158, `drizzle/0089`): `resubmitted_at` and their optional `reply`, cleared
    by the next return; and the approval snapshot (CD-159, `drizzle/0090`):
    `approved_expected_minutes` and `approved_minutes` as the day was when approved, cleared by an
    unlock. The design's Rejected is the spec's Returned.
  - `timesheet_day_events` (CD-157, spec 9.5; RLS and an append-only trigger in `drizzle/0088`):
    one row per day and status change (`submitted`, `auto_submitted`, `recalled`, `approved`,
    `returned`, `resubmitted`, `unlocked`), with the actor's user id and their name at the time
    (null actor: the deadline job), the comment of a return, and the approval mode it ran under.
    Written by `recordDayEvents` from every path that changes a day's status; updates are refused
    ("Timesheet history cannot be changed"), nothing deletes rows except the employee's cascade.
  - `timesheet_rows`: rows added to a week ("+ Add task or work order", Copy last week) so they
    show before they have hours. Rows still without hours go when the week is submitted.
- **The lock** (`time_entries_lock`, BEFORE INSERT/UPDATE/DELETE, for the row before and after):
  a Submitted day gives 409 "This day is submitted. Recall it to change its hours."; an Approved
  day 423 "Day is approved and locked"; a Completed work order 423; a task whose project isn't
  open 423 "Project is closed"; a Done task 423. Each raises `check_violation` naming the rule
  (`errors.ts`, `TIMESHEET_LOCKS`), so the rule holds whichever code writes entries. A cascade
  from deleting the employee isn't checked (the employee is gone by then).
- **Rules** (`timesheet-rules.ts`, pure and unit-tested): a week is its Monday, labelled "Week 41,
  5 to 11 Oct 2026" (ISO week); expected hours are the standard day on working days within
  employment, minus holidays; a day is required when hours are expected or entered; the week's status is derived
  from its days (spec 5.4, first match wins: No entry needed, Rejected (N days), Draft / Not
  submitted, Submitted / Partly approved (a of n days), Approved); the daily maximum; Copy last
  week's plan.
- **Settings** (CD-153): columns `timesheet_*` on `tenants` (`drizzle/0079`, one check
  `tenants_timesheet_ck`): the standard working day (minutes, start, end, ISO working days), the
  time format (`decimal` 7.50 or `clock` 7:30), the most hours a day (1–24), the deadline (weekday,
  "HH:MM", `same` or `next` week), auto submit (with `timesheet_auto_submit_since`, set when it
  is turned on), the approval mode (CD-156, `drizzle/0081`: `week` or `day`) and the reminders
  (CD-154, `drizzle/0083`: `reminderHours` before the deadline, null for off, default 2; and
  `afterDeadlineEmails`, default on). Read only through `timesheetSettings(tx, tenantId)`; changed through `PATCH
  /api/workspace` `{ timesheet: { … } }` (any of them; owners and admins, 403 for others; in the
  audit log as `workspace.updated`; a `workspace` live hint). `GET /api/workspace` returns them as
  `timesheet`, so every screen shows hours in the workspace's format (`s.workspace.timesheet`).
- **Public holidays** (CD-153, `public_holidays`, `drizzle/0080` RLS, live hint `holiday`): a date
  (one per date, 409), a name and the hours off (null: the whole standard day). `GET
  /api/timesheet/holidays?year=` (any member); `POST`, `PATCH /:id`, `DELETE /:id` and `POST
  holidays/copy { year }` (last year's on the same day and month, only where the year has none) for
  owners and admins, each in the audit log. On a working day a holiday lowers Expected by its
  hours (`holidayMinutes`, never more than the standard day; weekends never), shows as a read-only
  row "Public holiday · <name>" and in the day's header ("2 h · holiday"); work on it is allowed. A
  deadline on a holiday moves to the next working day that isn't one (`deadlineOf`).
- **Deadline and auto submit** (CD-153, `deadlines.ts`): `GET /api/timesheet/deadline` is the next
  one that hasn't passed (Settings → Approvals' live line). The worker's `timesheet.tick` (every 15
  minutes) runs `autoSubmitDue` for each workspace with auto submit on: for every deadline that
  passed since it was turned on, once (`timesheet_deadline_runs`), each active person with an
  account and hours that week gets the week's required Draft days submitted (`submitDays`, the
  same as Submit week, by nobody) and `timesheet_weeks` flags Late and Auto-submitted (set once,
  never cleared). Weeks without hours and Rejected days are left alone. The week shows the flags
  as badges. Dev only: `POST /api/dev/timesheet/deadline-tick { now? }` runs it for the caller's
  workspace.
- **API** (`/api/timesheet`, any member, always the caller's own employee record; without one the
  week has `employee: null` and changes answer 403):
  - `GET week?week=<Monday>` (this week by default, in the workspace time zone): the week, its days
    (status, expected and entered minutes, required, editable) and rows (code "T-12" / "WO-1044",
    name, "Company › Project", the person's limit and their hours on the task, why it's locked,
    `edit`: any day, only hours already there, or nothing; and the cells).
  - `GET loggable`: tasks (`loggableTasks`) and work orders (`loggableWorkOrders`) the person can
    log on now.
  - `PUT cells` `{ date, taskId | workOrderId, minutes, note? }`: sets one cell (0 clears it).
    Any week, future ones too (CD-571); dates outside 1900 to 9998 are a 400 ("Pick a date between 1900 and 9998", every timesheet date field). Refused outside employment, above the daily maximum ("Maximum 12 h per
    day"; lowering an over-full day is allowed), on a row the person can't log on (403 not
    assigned, 423 closed), and on a cell with several entries (409: change them on the task or
    work order page). Hours already there can be corrected after the person was unassigned (spec
    4.4). One writer per person and day (`pg_advisory_xact_lock`), so two tabs can't pass the
    maximum together.
  - `POST rows`, `GET copy?weekStart=` (for the dialog: the rows it copies and the ones it skips,
    with why), `POST copy` `{ weekStart, mode: rows | hours }`: hours day by day into empty cells
    of Draft or Rejected days of the target week (a future one too, CD-571), never over a value or the daily maximum.
  - `POST submit` `{ weekStart }`: the required Draft days up to the current week become Submitted
    (also days without hours: the screen asks first); a week that hasn't started can't be
    submitted (400), though it takes hours since CD-571. `POST recall`: Submitted days go back to
    Draft (their rows stay, with when they were first submitted).
  - **Resubmit** (CD-158, spec 5.3 T5 and 5.6): `POST resubmit { weekStart, date?, reply? }` sends
    the week's Rejected days (`resubmittable` on the week) back to Submitted, one of them with
    `date` in Day by day mode only; the other days keep their status and the Late flag never
    changes. The optional reply (up to 1,000 characters) is kept on the days with
    `resubmitted_at`, written to the history as a `resubmitted` event and to the audit log
    (`timesheet.resubmitted`), and emailed to the approvers (`approversFor`; "Dragan Milić
    resubmitted Wednesday of week 41", kind `resubmitted`). The Timesheet shows each rejected
    day's comment above the grid ("Wed 7 Oct was rejected by Marko Ilić · Mon 12 Oct, 09:12: …"),
    the button "Resubmit rejected days (N)" with the reply dialog, and in Day by day mode a
    Resubmit under the day; the approver's week marks the day Resubmitted with the comment and the
    reply, and the Approvals list shows a Resubmitted badge.
  - **Lock, unlock and history** (CD-159, spec 9). The lock is the trigger on time_entries (423
    "Day is approved and locked", every write path). Approving stores the snapshot on the day.
    `POST approvals/unlock { employeeId, weekStart, dates?, reason }` (T6): Admins only, never
    their own days, a reason of 10 to 1,000 characters; the chosen Approved days (or all of them)
    go back as Rejected with the reason as the comment, the snapshot and any reply cleared, the Late
    flag untouched; an `unlocked` history event, the audit action `timesheet.day_unlocked`, and
    "Timesheet day unlocked: week 41" to the employee and to whoever approved the days
    (`unlockedEmail`). **Entry history:** the `timesheet_entry_history` trigger (`drizzle/0091`)
    writes a `record_changes` row of entity type `time_entry` for every insert, update (one per
    changed field: minutes, note, date, task or work order) and delete of an entry, with whole-row
    snapshots (`timesheet_entry_json`: employee, date, task or work order, minutes, note) in
    `old_value`/`new_value`, so a week's history is read by employee and date after the entry is
    gone (a partial expression index on the employee). `GET approvals/:employeeId/history?week=`
    answers `{ events, changes }` oldest first (the day events, and the entry changes with today's
    task or work order name, "Deleted task" when it went) to the employee, their approvers and
    Admins. **Screens:** the approver's week has a small Unlock link in an approved day's column
    header (Admins; a dialog with the reason), and since CD-573 no History: the history API only
    feeds the blue "changed on resubmit" rings (entry changes since the day was last returned or
    unlocked, spec 5.6; `store/approverWeek.ts`). The Timesheet page has no History since CD-571.
    Not built: the system return when a trip changes (spec 9.3, milestone 17; time off changes are
    traced instead, CD-170) and the
    payroll "Changes to earlier periods" (CD-160).
  - **On behalf** (CD-317, spec 9.4). Every timesheet write (`GET week`, `GET loggable`, `PUT cells`,
    `POST rows`, `GET`/`POST copy`, `POST submit`, `POST resubmit`) takes an optional `employeeId`:
    an Admin (403 for anyone else, 404 for no such employee) acts for that employee under the
    employee's own rules (employment, the daily maximum, who may log on what, the
    locks). Recall stays the employee's own. Nothing is stored for it: the history's actor is the
    Admin, and "on behalf" is derived wherever the actor isn't the employee's own account (or the
    employee has none): the week's `onBehalf` flag (a submitted or resubmitted event by someone
    else), the Approvals list row's `onBehalf`, the history's `onBehalf` per event and change, and
    the audit rows' `onBehalf: true`. The approver's week answers `enteredByMe`, the days the
    caller submitted or resubmitted on behalf; `POST approve` refuses them (403 "You entered this
    day on behalf of …; another approver must approve it") and the screen hides Approve for them.
    Employees without an app account are now listed on Approvals. Screens: "Enter time on behalf"
    on the approver's week (Admins) and the employee card opens `/timesheet?employee=<id>`: the
    Timesheet with a banner, the employee's name in the title, Recall disabled, every call carrying
    the id; the week shows "Entered on behalf" to the employee and the approver; the history's
    `onBehalf` stays in the API (no screen shows it since CD-573).
  - **Late** (CD-155, spec 5.5): the week answers `deadlinePassed` and `lateIfSubmitted` (days Submit
    week would submit that never went in, after the deadline). Submitting one of them (the week or
    a single day) sets `timesheet_weeks.late_at` once (`markLate`); recalling and resubmitting days
    first submitted on time never does, and nothing clears it (the audit row has `late`). The
    Timesheet then reads "Deadline passed N days ago" (red) instead of "Submit by …", the button
    **Submit late**, which confirms "This week will be marked as submitted late.", and the week
    shows the Late badge. Not built: the deadline extension for an absence on the deadline day
    (needs time off, milestone 16).
- **Emails** (CD-154, `notices.ts`, `notice-emails.ts` pure and unit-tested): the worker's tick
  (`timesheet-jobs.ts`), after auto submit, queues for each workspace:
  - the **reminder** "Reminder: submit your timesheet for week 41 by Fri 17:00", from
    `reminderHours` before each deadline until it, to every active member (an employee with an
    account in the workspace and an email) whose week has a required Draft day or a Rejected day:
    hours so far against expected, the days without hours ("Missing: Friday", or "Still to do:
    Submit the week"), Open timesheet;
  - at the deadline (a day late at most, after downtime): **"Your timesheet for week 41 is late"**
    to each member with a required day never submitted (with `afterDeadlineEmails`), or **"… was
    submitted automatically"** to those auto submit sent in (always: it follows the auto submit
    switch), and one **"Late timesheets for week 41"** per approver (`PeopleAccess.approversFor`:
    the manager, or the Admins without one), listing each late person with "not submitted · 12 h"
    or "auto-submitted (late)". Its button opens Workforce until the approval screen exists.
  - Each is claimed in `timesheet_notices` (week, kind, recipient; `drizzle/0084` RLS) in the
    transaction that queues `timesheet.notice-email`, so a tick run twice or after a restart sends
    it once; the mail job (`MAIL_JOBS`) builds and sends it with the recipient's current address and
    the workspace's time format. The worker gets `PeopleAccess` from `PeopleWorkerModule`. The dev
    `POST /api/dev/timesheet/deadline-tick` runs auto submit and then queues the emails.
  - Not built yet: the manual reminder from the approval screen and the daily digest additions
    (spec 7.3, 7.4).
  - **Approval mode** (CD-156, Settings → Approvals' two cards): Whole week (`week`, the default)
    offers only Submit week; Day by day (`day`) also `POST submit { weekStart, date }` for one day
    (400 in Whole week mode), shown as "Submit" under the day's header. A single day keeps the
    week's empty rows. Switching the mode changes no day's status. The week's status then reads
    "Partly submitted (n of m days)" while some required days are Submitted or Approved and
    others Draft.
  - Every change answers with the whole week; submit, recall and copy are in the audit log
    (`timesheet.submitted`, `timesheet.recalled`, `timesheet.copied`). The week's days also carry
    `comment`, `returnedAt`/`returnedBy` and `approvedAt`/`approvedBy` (CD-157).
- **Approvals** (CD-157, spec 8; `approvals.service.ts`, `approvals.controller.ts`, the pure rules in
  `approval-rules.ts`, unit-tested): `/api/timesheet/approvals`, any member.
  - **Who approves** (`approvalRight`, spec 8.3 and the 9 Oct decision): the employee's manager
    when active with an account (`approver`); an Admin when the manager can't (`approver`) or
    although they could (`override`, recorded in the audit row); never oneself; everyone else,
    including indirect managers, only looks (`null`). Resolved from the reporting line at the time
    of the action, never stored; `PeopleAccess.approversFor` is the same rule for the emails.
  - `GET ?week=<Monday>` (default: the latest week whose deadline passed): one row per employee the
    caller sees (Admins: every active employee with a required timesheet and an account; managers:
    their direct and indirect reports) from three batched queries (hours per day, day statuses,
    week flags) and the shared rules (`expectedMinutes`, `isRequired`, `weekStatus`,
    `submittableDays`): `right`, the week status and flags, a status per day, entered and expected
    minutes, `missing` (required Draft days: "Not submitted"), `waiting` (Submitted), `returned`
    (Rejected) and `approvable`. `GET :employeeId/week?week=` is the person's week as
    `GET /timesheet/week` gives it (`readWeek` for that employee) with `right`; 403 outside the
    caller's reports, 404 for no such employee.
  - `POST approve { employeeId, weekStart, dates? }` (spec 5.3 T3): Whole week mode approves every
    Submitted day, only once no required day is Draft or Rejected, and takes no `dates` (400); Day
    by day approves the chosen Submitted days, or all of them. `POST return { …, comment }` (T4, the
    design's Reject): the chosen Submitted days, or all of them, become Rejected with the comment
    (1 to 1,000 characters, required). Both update only rows still Submitted: fewer than picked, or
    a picked day no longer Submitted, is 409 "This week changed, please review it again" (spec 8.2,
    8.4). Each writes `timesheet_day_events`, the audit log (`timesheet.approved`,
    `timesheet.returned`, with `override`), and a return queues "Your timesheet for week 41 was
    returned" to the employee (`timesheet.notice-email`, kind `returned`, `returnedEmail`). Approved
    days are then locked by the trigger (423). Resubmitting Rejected days is CD-158, unlocking
    CD-159, entering for someone else CD-317.
  - **Screens** (`screens/Approvals.tsx`, `screens/approvals/`; Workforce → Approvals, for owners,
    admins and managers who see their team; `useApprovals`, `useApproverWeek` in
    `store/timesheet.ts`, re-read on `timesheetRev`): the list (CD-572, in the amber Timesheet glass
    shell; `styles/approvals.css`, `store/approvalList.ts`) with ‹ Latest due › and the deadline, one
    Status chip (the CRM filter row, one value at a time, remembered per person: Any, Not submitted,
    Late, Rejected, Waiting for me, the last only where the caller is the person's approver, not an
    Admin's override), a glass table with one row per employee (the status tags, Late, Auto-submitted,
    Resubmitted, Entered on behalf, a square per day titled "Mon 5 Oct: Submitted", "32 of 40 h",
    "Read only" without the right, and a plain ⋯ with Details, then Approve ("Approve all (n)" day by
    day) and Reject in red only when the caller can decide waiting days; Reject opens the reject-week
    dialog, or the person's week day by day) and a card per person at 600 px and below, the ⋯ top
    right; Approve asks in the Timesheet's glass confirm ("5 days, 40 h entered"). Without `?week=`
    it opens the latest week whose own deadline passed (`latestDueWeek`); and one person's week
    (`/approvals/:id?week=`, `screens/approvals/ApproverWeek.tsx`, redesigned in CD-573, boards AW-*):
    the breadcrumb "Approvals / name", ‹ › the week and its tags, one hint line (Admin override,
    days the caller entered on behalf, "You can see this week but not approve it."), one amber strip
    line per rejection (days with the same comment and resubmission share a line; the reply after
    it; no quotes), then the Timesheet's `Grid` read-only: each day's status once as its header tag,
    no status colours, a blue ring on a resubmitted day's cells whose hours changed since the return
    or unlock (`changedCells`), a red ring past the person's hour limit (`overLimitCells`), the ⋮ for
    a note (read-only popover); under it the legend, "Approved by … on …" (one sentence per approval
    time) and the day flags. Whole week mode: Reject week (dialog with only the required comment)
    and Approve week; Day by day mode: Reject days (a checkbox per waiting day with its hours, "Reject
    n days") and "Approve all waiting days (n)", nothing per day in the grid. Approve asks in the
    glass confirm; Approve is off with the reason on days the caller entered on behalf. Admins:
    Unlock (`RejectDialog.tsx`, shared with the list, its day choices in `approvals.css`; `UnlockDialog.tsx`;
    glass). "Enter time on behalf" is hidden (commented out, Aleksandar 8 Dec; `/timesheet?employee=` stays). At 600 px and
    below one day at a time: chips for the days that need an entry or have hours, that day's strip
    line, its rows, the buttons stacked. Styles in `styles/approval-week.css` (`aw-*`). Not built:
    Send reminder, the sidebar badge, bulk approval of several people.
  - **Entries** (CD-276; the task and work order pages): `POST entries` `{ taskId | workOrderId,
    date, minutes | startTime + endTime, note? }`, `PATCH entries/:id` (date, hours, Start → End,
    note), `DELETE entries/:id`. Always the caller's own (someone else's entry is 404); the same
    rules as a cell (the current week, employment, the daily maximum, who may log on what, the lock).
- **Time cards** (CD-276, reads in the projects module, `time-entries.ts`): `GET /api/tasks/:id/time`
  and `GET /api/work-orders/:id/time` give everyone's total (`loggedMinutes`), the estimate or the
  planned duration, the entries the caller may see (their own; everyone's for the project lead,
  owners, admins and the people's managers, as the People and hours card), each with its day's
  status and `canChange` (own, Draft or Rejected day, nothing locked), `canLog`, and `lock`: a
  closed project ("Hidrogradnja › Engine overhaul, CAT 336 was completed on Fri 2 Oct.", the date
  from the project's history), a Done task or a Completed work order. Screens:
  `screens/timesheet/TimeCard.tsx` under Details on the task page (Time: "6 h of 10 h logged",
  hours and note, Edit inline with Cancel / Save) and the work order page (Track time: "of 4 h
  planned"; a new entry starts where your last one today ended, or at the order's start when it is
  scheduled today, else 08:00; edited as Start → End with Done). Submitted and Approved entries
  show their status instead of Edit and Delete; a closed project greys the add row out, a Completed
  order has none. Logging for someone else (the design's "Who" picker) is not built.
- **Live hints:** `timesheet` (the employee's id) from all three tables. The Timesheet
  (`s.timesheetRev`), the task's People and hours card (`taskRev`) and work orders (`workOrderRev`)
  read again; a task, work order or project change also re-reads the Timesheet.
- **Employee card summary** (CD-161): `GET /api/timesheet/employees/:id/late` is read-only,
  available to the employee, their direct/indirect managers and Admins (`PeopleAccess`);
  peers receive 403 and an Admin requesting an employee outside the workspace receives 404.
  Employees without a required timesheet return `applicable: false`. The rolling twelve calendar
  months count weeks by their Monday with a permanent Late flag, including auto submissions;
  the five latest show the first submission, deadline and hours until the week became Late
  (or Auto-submitted). Day-by-day submissions may have an earlier on-time first submission.
  Deadlines are derived from current workspace settings and holidays; historical settings are
  not stored, so changing them can change the displayed deadline/duration, never the Late count.
  The summary also returns last week's status and the count of weeks with currently Returned
  (Rejected) days, counted once per week. Resubmitting them reduces that count. Last week
  wholly before someone's first day or after their last reads "Not yet employed" or
  "Employment ended" instead of a week view.
  `screens/employee/TimesheetSection.tsx` reads through the employee-card store action and
  refreshes on timesheet and people revisions; forbidden summaries are hidden. Nothing is shown
  until the first answer, and a re-read keeps the figures (or the hidden state) on screen. The
  employee's Open timesheet link opens their own last week. Manager links await the team view (CD-157).
- **Screen** (`/timesheet?week=<Monday>`; `screens/Timesheet.tsx`, `screens/timesheet/`; redesigned in CD-571,
  boards TS-*). In the CRM's glass shell with Timesheet's own colour: `components/Layout.tsx`'s `GLASS`
  config entry `timesheet` (amber blobs, `body.ts-mod` recolours the page and what it portals amber
  #B25000, no "+" in the top bar, Approvals lit on `/timesheet?employee=`); `/approvals` and
  `/approvals/:id` share the shell. Tokens and every `tsg-*` class in `styles/timesheet.css` (the
  older `.ts-*`/`.ap-*` classes stay for Team status, Time off and the employee card); tags in
  `screens/timesheet/tags.tsx` (Submitted blue, Approved green, Rejected amber, Late red, the rest
  grey). Toolbar: ‹ This week ›, "Week 42, 12 to 18 Oct 2026", the week tag (none for Draft, Not
  submitted, No entry needed), Late, Entered on behalf, Auto-submitted, "Submit by Mon 19 Oct, 10:00"
  (red "Deadline passed 3 days ago" after it), Copy last week, Resubmit rejected days (n), Submit
  week (Submit late), or Recall submission on a fully submitted week (not for an Admin on behalf).
  No ⋯ and no History. Above the grid, an amber strip per rejected day with a comment. The grid
  (`timesheet/Grid.tsx`): day header with one tag per day (status, else Time off or Holiday), task
  and project rows then work orders with no group labels (sub-line "Project, 4 h left of 6", red when
  over), the time off, holiday and pending rows with locked cells, "+ Task or project" (`TaskPicker.tsx`,
  a glass popover by company, a chevron opening each project), and the Total row (never coloured; a
  day's total counts its time off and a holiday's hours off, an empty day stays empty; Expected is the full week's, holidays not subtracted, so a half-day holiday reads "4 of 8 h"). Future weeks
  take hours (no Submit until the week starts). Cells take
  "7.5", "7,5", "7:30" (`parseHours`), save when left, arrows and Enter move; locked cells (a
  submitted or approved day, a full day of time off, a row that takes no new hours, several entries,
  a week with nothing left to submit) are grey and take no focus; a rejected day's cells are plain inputs. The note marker
  is a vertical grey ⋮ on the right of a cell: always shown when there's a note, on hover of an editable
  cell; it or Shift+Enter opens the Note popover (read-only on a locked cell). Submit always sends
  the whole week, also in Day by day mode; the backend's per-day submit stays for old weeks. Dialogs
  and confirms are glass (`CopyDialog`, `ResubmitDialog`, `timesheet/confirm.tsx`). Saves run one after
  another and the answer replaces the week, so totals always match the database. At 600 px and below
  one day at a time (`DayChips`, `DayView`): day chips with hours, that day's rows, "Week total 31.5
  of 40 h", the buttons stacked, no row ×. The Approval week (CD-573) reuses `Grid` with `readOnly`,
  `marks` (rings) and `dayExtra`, and `NoteMarker`, `NotePopover`, `RejectionStrip` and `DayChips`.

## Time off (milestone 16)

The `timeoff` module (`modules/timeoff`, tables in `schema/timeoff.ts`, RLS, versions, history and
live hints in `drizzle/0096_timeoff_policies_rls.sql`). Spec: "Functional spec: 16 · Time off and
sick leave" in Linear. Where the spec says Administration, read Admin: CD-225 removed the
Administration and Payroll roles, only Admins do HR work. Built so far: vacation policies, the
employee's time off profile and the yearly entitlement (CD-163). Balances, requests, approvals, the
decision PDF, sick leave and the timesheet lines are CD-164 to CD-170.

- **Tables** (all `(tenant_id, id)` keyed, composite foreign keys, `drizzle/0095`):
  - `timeoff_policies`: a set of vacation rules (spec 5.2): name (unique per workspace, case and
    space insensitive), `base_days` (20 to 60; 20 is the Labor Law's minimum, A1), `max_days`
    (caps base + extra + individual; null is no cap), `carry_over` and `carry_over_cap` (unused
    days usable until 30 June of the next year, at most the cap; the rule itself is CD-164),
    `is_default` (exactly one per workspace: partial unique index `timeoff_policies_default_uq`),
    a note. New workspaces get "Standard" (20 days, carry-over on; `TimeoffPoliciesService.provision`);
    `0096` gave it to every existing workspace.
  - `timeoff_policy_experience_rules`: "from N years of work experience: +X days", one row per
    threshold (1 to 50 years, 1 to 20 days). Rows don't add up: the highest one reached applies.
  - `employee_timeoff_profiles`: the employee's policy and `prior_experience_months` (work
    experience before joining, 0 to 600). Without a row: the default policy, no prior experience.
    The policy FK is `RESTRICT`, so a policy someone is on can't be deleted.
  - `vacation_entitlements`: one row per employee and year (unique): the policy it was computed
    with, `base_days`, `experience_years` and `experience_days`, `individual_days` with a required
    `individual_reason` (check), `months_worked` (null: the whole year), `annual_days` (the full
    year's total, capped) and `total_days` (proportional in a first or last year), `frozen` (set by
    an approval in CD-166; then only Recalculate changes the row).
- **Rules** (`entitlement.ts`, pure, `test/timeoff-entitlement.spec.ts`): work experience = prior
  months + full months of service, evaluated on 1 January of the year, or on the start date for a
  new hire; whole years pick the experience row. Annual = base + extra + individual, capped. In the
  year employment starts or ends (`employees.employment_start_date`, `employment_end_date`) the
  total is annual × full months of work / 12, rounded halves up (A3, Q2); a full month counts from
  the start date (15 March to 14 April is one month). `carryOverDays(unused, policy)` is the
  carry-over rule CD-164 applies.
- **When rows are made and recomputed** (`EntitlementsService`): on every read of a profile and by
  the worker's `timeoff.daily` (02:30 UTC): this year for every active employee the app shows, and
  next year from 1 October workspace time (`dueYears`), so people can plan ahead. A row not frozen
  is recomputed whenever its inputs changed (start date, prior experience, the policy's days); only
  rows whose values differ are written, so a read changes nothing in the history. The policy a row
  was computed with stays: changing an employee's policy applies from next year (`policyOutdated`
  on this year's row), unless an Admin presses **Recalculate** (`force` + `switchPolicy`), which
  also recomputes a frozen row. Editing a policy's days recomputes this year's rows on it that
  aren't frozen and every later year, and answers `recalculated` (employees whose days changed).
  Making another policy the default moves the employees without a profile row the same way.
- **API** (`/api/timeoff`, any member):
  - `GET policies` (default first, with `employees`: active shown employees on it, the default
    counting those without a profile row); Admins: `POST policies`, `PATCH policies/:id` (any
    field; `experienceRules` replaces the rows), `DELETE policies/:id` (409 for the default, a
    policy with employees, or one that entitlements were computed with), `POST policies/:id/default`,
    `GET policies/:id/history`.
  - `GET employees/:id/profile` (self, the managers above, Admins, as `canSeeEmployment`; others
    403, a hidden or unknown record 404): the policy, `hasProfile`, prior experience, the dates and
    the entitlements of last year to next year with `canEdit`. Admins: `PATCH …/profile`
    (`policyId`, `priorExperienceMonths`), `PATCH …/entitlements/:year` (`individualDays` with a
    reason), `POST …/entitlements/:year/recalculate` (`{ preview }` answers `before` and `after`
    without saving), and `GET …/history` (self and Admins: the profile's and the entitlements'
    rows, policy ids named).
  - Dev only: `POST /api/dev/timeoff/daily { now? }` runs the daily job for the caller's workspace.
- **History and audit**: `record_changes` rows by trigger for `timeoff_policy`, `timeoff_profile`
  and `vacation_entitlement` (`crm_record_changes`, versions by `crm_touch_version`); a policy's
  experience rows are written by the service as one `experienceRules` change. Every Admin action is
  in the audit log (`timeoff.policy_created`, `…_updated`, `…_deleted`, `…_default_set`,
  `timeoff.profile_updated`, `timeoff.entitlement_updated`, `timeoff.entitlement_recalculated`).
  A recomputation triggered by a read is attributed to the reader; the daily job's to the system.
- **Live hints**: `timeoff_policy` (policies and their rules) and `timeoff` (profiles and
  entitlements, ids are employee ids). The store raises `timeOffRev` on them, on `employee` (a start
  date changes the entitlement) and on `workspace`; Settings → Time off and the card's section read
  again (`useProjectsRead(…, 'timeOffRev')`).
- **Screens**: Settings → Workforce → **Time off** (before CD-582 `screens/settings/TimeOffSettings.tsx`; the page now is in
  "Time off settings (CD-582)" below, Admins):
  the policies with days, experience rows, carry-over and employee counts; New policy, Edit (inline
  form, with how many employees' days changed after saving), Make default, Delete (only with no
  employees). The employee card's **Time off** section (`screens/employee/TimeOffSection.tsx`,
  `lib/timeOffApi.ts`): the policy (", the default" without a row), prior experience, "Start date
  missing" when there is none, and a block per year (this year, next year from October) with the
  total, its parts, the months in a partial year, "calculated with <policy>" and the outdated-policy
  note; Admins Edit the policy and prior experience, set Individual days with a reason, and
  Recalculate after a preview ("20 days now; 25 days after …", `askConfirm`). A 403 hides the
  section.
- **Tests**: `test/timeoff-entitlement.spec.ts` (the rules, AC 5.6.2 and 5.6.3) and
  `test/integration/timeoff-policies.spec.ts` (the API per role, the entitlement through the API,
  Recalculate, individual days, the history, the daily job and tenant isolation);
  `tenant-isolation.spec.ts` covers the four tables in SQL.

### Balances (CD-164)

The day balance (spec 6): what an employee has, used, scheduled, pending and left in a year, with
carry-over until 30 June, expiry, manual adjustments and the Balances screen. `balance.ts` is the
pure model (`test/timeoff-balance.spec.ts`), `BalancesService` reads the facts and serves the API.

- **Pools.** The days of one entitlement year: `entitlement + adjustments` of that year. A vacation
  day (CD-165's `timeoff_request_days`: date, pool year, approved or pending, request) belongs to
  exactly one pool. A day on or before 30 June uses last year's pool first (while the policy's
  carry-over is on and days are left, at most the cap), else its own year's (`assignPools`;
  pending days count, so two requests can't both take the last days). Year Y's card covers pool Y
  plus the carry-over of pool Y-1 used in Y: **Carried over** = last year's unused days after the
  cap (`carriedOverInto`, known once the year started); **Used** and **Scheduled** are the approved
  days dated in Y up to and after today; **Pending** likewise; **Expired** = carry-over not used by
  30 June (0 until 1 July; a late approval of days before 1 July lowers it); **Remaining** = total
  − used − scheduled − expired; **Available** = remaining − pending; `carryRemaining` is the part
  of Remaining that expires on 30 June. Days of pool Y dated in Y+1 show on Y+1's card, so Y's
  remaining at year end is what carries over. The two-week part (A5) is one approved request with
  ten working days in the year. Until requests exist (CD-165) the days are empty, so used,
  scheduled and pending are 0.
- **Tables** (`drizzle/0097`, RLS and hints in `0098`): `vacation_balance_adjustments` (employee,
  pool year, days −60 to 60 and never 0, kind `correction | opening_balance | extra_days`, a
  reason of 1 to 300 characters, who and when; **append-only**: the policy allows SELECT and
  INSERT only, a wrong one is undone by an opposite one), `vacation_balance_expiries` (one row per
  employee and pool: the carry-over the daily job found unused on 1 July, the history's "Expired"
  record; the figure itself is always derived), `timeoff_notices` (kind, employee, period: the
  "Carry-over expiring" email claimed once per May and June), and
  `memberships.notify_timeoff_balance` (the profile toggle "Time off balance").
- **API** (`/api/timeoff`): `GET employees/:id/balance?year=` (self, the managers above, Admins:
  the figures, the balance history in date order with a running total (entitlement, carry-over,
  each adjustment with who and why, the expiry), the years with rows, `canAdjust`);
  `POST employees/:id/adjustments` (Admins; the pool year is last, this or next year; a pool can't
  go below the days approved on it, 409 naming them; audit `timeoff.balance_adjusted`; queues the
  "Balance adjusted" email unless the Admin adjusted their own); `GET balances?year=&unitId=&managerId=&policyId=&expiring=true`
  (Admins everyone, managers their reports, others 403; one row per active shown employee with the
  figures) and `GET balances/csv`; `POST balances/policy { employeeIds, policyId }` (Change policy
  in bulk, from next year like the card) and `POST balances/recalculate { employeeIds, year }`.
  Reads make the entitlement rows of the year and the one before under the system actor, as the
  profile read does.
- **Daily job** (`timeoff.daily`, after the entitlements): from 1 July, `recordExpiries` writes
  the expiry rows once per employee and pool; from 1 May and 1 June (up to a week late after
  downtime) `queueExpiringReminders` claims `timeoff_notices` and queues `timeoff.notice-email`
  for everyone with carry-over left. `TimeoffNoticeMailer` sends it (and "Balance adjusted"):
  to the sign-in email, else the work email; a member who turned "Time off balance" off gets
  nothing. Emails in `balance-emails.ts` (pure, `test/timeoff-balance-emails.spec.ts`). Dev:
  `POST /api/dev/timeoff/daily { now? }` answers `{ changed, expired, reminders }`.
- **Screens**: Workforce → **Time off** (`/timeoff`, `screens/TimeOff.tsx`): *My time off* (the
  balance card for a year with the year buttons and the balance history; requests come with
  CD-165) and, for managers and Admins, *Balances* (`/timeoff/balances` since CD-579, `?tab=balances`
  redirects; `screens/timeoff/Balances.tsx`, `styles/timeoff-balances.css`, pure parts in
  `store/timeOffBalances.ts`): one row of single-value chips (Year, Unit, Manager, Policy; in the URL as
  `year`, `unit`, `manager`, `policy`) and "Has expiring days" (`expiring=1`), with the Admin buttons
  Change policy (n), Recalculate (n) and Export CSV on the right; a glass table (Employee with the unit
  and "Start date missing" under the name, Policy, Entitlement, Carried, Adjusted, Used, Scheduled,
  Pending, Remaining, Expiring 30 Jun with "-" for none, Two-week part), a checkbox per row and a plain
  row ⋯ with **Adjust balance** for Admins (`AdjustBalanceDialog.tsx`, the glass twin of the balance
  card's dialog: pool year, type, days, reason); Change policy is a glass dialog and Recalculate a glass
  confirm, both with Back. Export CSV is fetched with the session headers and saved by the browser; a
  row (outside its checkbox and ⋯) opens the employee card. Managers read their reports' rows with no
  checkboxes, buttons or ⋯. At 600 px and below each row is a glass card (remaining days on the right,
  six figures under the name). e2e: `e2e/tests/timeoff-balances.test.mjs`. The balance card
  (`screens/timeoff/BalanceCard.tsx`): Remaining ("of which n carried over (expire 30 Jun)"),
  Available to request, Used, Scheduled, then Entitlement, Carried over, Adjustments, Total and
  Expired, the two-week part and the policy's carry-over rule; Admins **Adjust balance** (a modal:
  pool year, type, days, reason). The employee card's Time off section shows the current year's
  card in compact form with a link to Time off. Profile settings → Notifications: "Time off balance".
- **Tests**: `test/integration/timeoff-balances.spec.ts` (visibility per role, the figures and
  history, adjustments and their refusals, the email and its toggle, the table, filters, CSV and
  bulk actions, the job's expiry record and May reminder, isolation);
  `tenant-isolation.spec.ts` covers the three tables and the append-only policy in SQL.

### Requests, reasons and the holiday calendar (CD-165)

- **Holiday calendar** (spec 4, in the timesheet module, which owns `public_holidays`):
  `serbian-holidays.ts` (pure, `test/serbian-holidays.spec.ts` against the spec's 2026 to 2029
  table and the Orthodox Easter dates to 2035) generates Serbia's non-working days of a year:
  the fixed state and religious holidays as yearly repeating spans, Orthodox Good Friday, Easter
  and Easter Monday (Meeus's Julian algorithm plus 13 days) and the moved days of state holidays
  that fall on a Sunday (the next day that is neither a weekend nor a holiday) as one-year
  entries. `public_holidays.repeats` (false: holds in its own year) and `source` (`manual` or
  `preload`) came with `drizzle/0099`; `holidayDaysIn` honours `repeats`. `tenants.holiday_preload`
  (`none` or `serbia`; new workspaces are provisioned with Serbia and this year and next year
  generated) and `public_holiday_preloads` (the years generated, once: an Admin's later edits and
  deletions are never undone; a day a repeating holiday already covers is skipped). `GET
  /api/timesheet/holidays/preload` answers `{ country, years }`; `POST` (Admins) sets the country and
  generates this year and next year, or one `year`. The worker's `timesheet.tick` generates this
  year and, from 1 November, next year for workspaces with a country. Settings → Holidays shows
  "<year> only · preloaded" on such days and the "Preload holidays for" control. The timesheet
  module exports `holidaysBetween` and `timesheetSettings` for the request's working days.
- **Reasons** (spec 7.2, 7.3; `timeoff_reasons`, RLS and history in `drizzle/0100`): paid leave
  reasons with the most working days per case and whether they count toward the yearly group
  limit (`tenants.timeoff_paid_leave_yearly_limit`, default 5, A10), and other absence reasons
  with "paid by employer". The defaults of 7.2 and 7.3 are provisioned (`ReasonsService.provision`)
  and were backfilled. `GET /api/timeoff/reasons?kind=` (members), `POST`, `PATCH /:id`,
  `DELETE /:id` (Admins; a used reason is 409: deactivate it), `GET/PATCH /api/timeoff/settings`
  (`paidLeaveYearlyLimit`; since CD-584 also `vacationName` and `unpaidLeaveName`, see "Built-in
  names" below). Limits are warnings, never blocks (`paidLeaveWarnings`, pure).
- **Requests** (spec 8; `timeoff_requests` and `timeoff_request_days`, `drizzle/0099`, RLS,
  versions, history (`timeoff_request`) and the `timeoff` hint in `0100`): type (vacation, paid
  leave, unpaid leave, other absence: every employee for themselves since CD-584, Admins for
  anyone), reason (paid leave and other absence), dates,
  `working_days`, note, status (`pending`, `approved`, `rejected`, `withdrawn`, `cancelled`), who
  submitted it and when, `recorded` with `record_reason` (an Admin recorded it as approved, spec
  8.7), and CD-166's decision fields. One row per working day in `timeoff_request_days` with the
  pool year (vacation) and a state; a counted day is unique per employee and date (partial unique
  index), so requests can't overlap even under a race. The balance reads the counted days of
  pending and approved vacation requests (`BalancesService.vacationDays`).
  - `request-rules.ts` (pure, `test/timeoff-request-rules.spec.ts`): `workingDaysBetween` (the
    standard week's weekdays minus holidays, naming the excluded ones), `checkRequest` (at least
    one working day; employees from today to the end of next year, Admins any date; vacation needs
    a start date and one month of work, A2, unless an Admin records it).
  - `RequestsService.create` runs in one transaction under `pg_advisory_xact_lock(hashtext(employee))`:
    the working days, the checks, the overlap with pending or approved requests (409 naming it),
    and for vacation the pools through `assignPools` (409 "You have 4 days available; this request
    needs 6."); the pools' entitlement rows are made first if missing (as the system's). Admins
    request for anyone and may `record` leave as approved at once with a reason (past dates
    allowed). "Time off requested" (`requestedEmail`) goes to each approver (one job per
    approver, read when sending: a request withdrawn meanwhile sends nothing). `preview` answers
    the same facts without writing: working days, excluded holidays, the refusal, the vacation
    balance before and after with the pools used, the paid leave warnings and the approver
    (`PeopleAccess.approversFor`, resolved on every read, never stored). `withdraw`: a pending
    request, by the employee or an Admin; its days become `cancelled`.
  - API: `GET /api/timeoff/requests?employeeId=&year=&status=&type=` (own; a report's for
    managers; anyone's for Admins; `all=true` everyone the caller may see), `GET requests/:id` (with
    the history), `POST requests/preview`, `POST requests`, `POST requests/:id/withdraw`.
- **Screens** (before CD-576; the redesign is in "Time off pages and shell (CD-576)" below): Time off → My time off has **New request** (`screens/timeoff/RequestDialog.tsx`:
  type, reason, dates, note; a live preview "6 working days (excludes 1 May Praznik rada)", the
  vacation days available now and after, the warnings, "Your request goes to …"; Admins pick the
  employee and may record as approved) and the year's requests (`RequestsList.tsx`: type and
  reason, dates, working days, status badge, who decides, Withdraw). A **Requests** tab for
  managers and Admins lists everyone they may see, with **Record time off** for Admins. Settings →
  Time off adds Paid leave reasons (with the yearly limit) and Other absence reasons; Settings →
  Holidays the preload control.
- **Tests**: `test/integration/timeoff-requests.spec.ts` (the preload and a generated year's
  permanence, reasons and the limit, the preview, every refusal, submitting with the pool and
  the approver email, overlap and withdraw, paid and unpaid leave and the warnings, Admins
  recording, the race for the last days, who sees whose, isolation).

### Approvals, cancelling and shortening, the team calendar (CD-166)

`ApprovalsService` (spec 9). Who decides is the approver rule of milestone 13 (`PeopleAccess.approversFor`),
resolved with today's date on every read and decision, never stored: the direct manager, else the
Admins, and the requester alone when they are the only Admin. Since 8 Dec (Aleksandar, CD-584)
any Admin also approves and rejects every pending request but their own: an **override** when the
rule doesn't name them, recorded as `override` in the audit row and shown as `decidedBy.override`
(`requireApprover`, as timesheets record theirs; the lookup uses the partial index
`audit_logs_timeoff_decision_idx`, migration 0139). An Admin refused on their own request reads
"You can't decide your own request; another Admin or your manager does."

- **Absent manager** (spec 9.1): `AbsenceService` answers `absentOn` from the counted days of
  approved requests (sick leave joins in CD-169) and registers itself with the people module's
  `absenceRegistry` on start, in the API and the worker, so the rule hands a request to the Admins
  while the manager is away. The registry replaced the `nobodyAbsent` stub as the `ABSENCE_SOURCE`
  provider; people needs no import of time off.
- **Decisions** (`POST /api/timeoff/requests/:id/…`, each 403 for anyone but an approver of the
  request, 409 when the status doesn't allow it):
  - `approve` (an optional comment): under the employee's advisory lock the vacation days are
    assigned to pools again without the request's own pending days (`assignPools`; an adjustment
    meanwhile can make it 409 "The days no longer fit the balance"), the pool years are written to
    the days for good, the pools' entitlements are **frozen** (spec 5.4), the request becomes
    Approved with who and when, and "Time off approved" goes to the employee with the days left.
    `POST approvals/approve { ids }` is "Approve selected": each in its own transaction, the ones
    that fail named.
  - `reject` (a comment, the employee reads it): Rejected, the days `cancelled` (released), "Time
    off rejected" with the comment.
  - `cancel` (spec 9.4): Approved leave before its first day; the employee without a comment, the
    approver and Admins with one; leave that started is 409 ("shorten it instead"), leave that is
    over too. The days become `cancelled`; "Time off cancelled" to the employee and the approvers,
    the actor left out. The form warns when fewer than five working days are left (A8) but saves.
  - `shorten { endDate, comment }`: approvers and Admins, leave that started and isn't over; the new
    last day is between today (or the first day) and the current end; the days after become
    `returned`, `working_days` and `end_date` follow; "Time off shortened" likewise.
  - `withdraw` (CD-165) now emails the approvers "Request withdrawn" when they had been told over
    an hour earlier (toggle "Approval reminders").
- **The Approvals tab** (`GET /api/timeoff/approvals`, spec 9.2): the pending requests whose
  caller decides (the resolved approvers, and Admins for everyone else's; CD-584), each
  with the vacation balance after approval, `alsoAway` (the requester's unit and the approver's
  direct reports with pending or approved leave on any of the days, only people the caller may
  see: managers their reports, Admins everyone; CD-494), `startDatePassed`,
  `twoWeekPartMissing` (a vacation under ten days from October on while the two-week part isn't
  taken) and the paid leave warnings. `GET approvals/count` feeds the sidebar badge on Time off
  (`usePendingApprovals` in the sidebar, managers and Admins): managers their people's pending
  requests; Admins every pending request they decide plus every reported sick leave, which only
  they confirm (CD-584).
- **The team calendar** (`GET /api/timeoff/calendar?month=&unitId=&managerId=`, spec 9.5):
  employees see themselves, managers their reports (and themselves), Admins everyone with the
  filters; one cell per counted day of a pending or approved request with its type, plus the
  month's holidays. `screens/timeoff/Approvals.tsx` draws it as a table (employees as rows, days as
  columns, weekends and holidays shaded, pending lighter) with a legend.
- **Daily job** (spec 15.2, after the balances): `queueApprovalReminders` sends each approver one
  "Request waiting" summary a day for requests pending two working days or starting within three
  (claimed in `timeoff_notices`, kind `approval_reminder`, by the approver's employee record and
  day; toggle `memberships.notify_timeoff_approvals`, "Approval reminders"); `queueManagerAbsentNotices`
  sends each Admin "Manager absent, requests waiting" once a day for the pending requests the rule
  hands over (`manager_absent`). `TimeoffRequestMailer` sends the five request kinds, reading
  everything at send time (a request decided meanwhile, a recipient who left, a toggle off).
  Emails in `request-emails.ts` (pure, `test/timeoff-request-emails.spec.ts`).
- **Screens**: Time off gets the **Approvals** tab (rows with Approve, Reject with a comment, select
  and "Approve selected") and the **Team calendar** tab (everyone sees it: their own scope); the
  request list gets **Cancel leave** and **Shorten** (one dialog, the five-day note); Settings →
  Notifications gets "Approval reminders".
- **The Approvals page since CD-577** (`/timeoff/approvals`, `screens/timeoff/RequestsTable.tsx`, styles
  `styles/timeoff-approvals.css`, `toa-*`): the Status chip (`filter-chip-status`: Pending by default, Withdrawn,
  Approved, Rejected, Cancelled, Any; not remembered), Export sick leave CSV (Admins); Request for an employee (Admins anyone active, managers their active direct reports
  and Sick leave only; CD-576's New request with `employees`) is commented out since 8 Dec (Aleksandar), to come back; then one glass table of every request (`GET /requests?all=true`) and sick leave record
  (`GET /sick-leave?all=true`) the caller may see, newest first, then by name (a manager's own rows stay on My time off; Admins see theirs). Each row's plain ⋯ holds, as they apply
  (`store/timeOffApprovals.ts`, unit-tested): Details, Approve and Reject (a request while pending: Admins any but their own, unless the approver rule names
  them; managers the ones in their `GET /approvals`, decided 8 Dec; a sick leave while reported, `canConfirm`/`canReject`), Download PDF, Edit (`canEdit`), Set end
  date (`canSetEnd` while the end is open or it is still reported), Shorten leave, then after a divider the red Cancel
  leave and Cancel sick leave (confirmed, `canCancel`). Approve has no dialog: a sick leave is confirmed without a
  type, so it gets the workspace's default "Sick leave" type. Details (CD-576's `DetailsModal`) gets Reject and
  Approve in its `actions` while the caller may decide. Dialogs: Reject (`Approvals.tsx`, a request or a sick leave,
  the comment needed), Edit sick leave and Cancel sick leave (`SickDialogs.tsx`, no type field); Shorten, Cancel leave
  and Set end date are CD-576's. Every action bumps `timeOffRev`, so the list and the sidebar's count read again. The count is the API's (`GET /approvals/count`: the requests the caller decides plus, for Admins, reported sick leave, CD-584), so for Admins it matches the Pending rows (a manager's Pending rows can also hold indirect reports' requests and sick leave he doesn't decide). At
  600 px and below each row is a block and Export goes under the list. From 601 px the table fits its card (CD-587):
  fixed column widths on a card wider than 700 px; on a narrower one the columns follow their content 8 px apart, the
  Working days header may take two lines, names break between words and dates after "From", ", " or around "to".
  `RequestsList.tsx` is gone; `RowMenu` items
  take `divider` (settings/parts). e2e: `timeoff-approvals.test.mjs` (CD-587: a member's sick leave note read by the
  manager in Details; the table at 900 to 1040 px in the page font and Verdana).
- **Tests**: `test/integration/timeoff-approvals.spec.ts` (the rule on decisions, approve with the
  re-check and the freeze, reject, cancel by the employee and by the approver, shorten with the
  days returned, the list's extras and the count, the calendar per role, the absent manager
  handing over with the daily notice, the reminder once a day, the toggle, the emails).

### Vacation decisions and the document engine (CD-167)

Serbian employers issue a written decision (rešenje o korišćenju godišnjeg odmora) for every
vacation. Spec sections 10 to 12.

- **Country and company details** (Settings → Workspace): `tenants.country` (ISO 3166-1 alpha-2,
  null when unset) turns decisions on when it is `RS`. The Company details card holds the legal
  name, address, PIB and MB (check digits validated by `pibValid` and `mbValid` in
  `identity/settings.schemas.ts`), the place of issue, the signatory and their title, and the
  editable legal basis (`decision_legal_basis`, prefilled with article 75 of the Labor Law). They
  travel as `company` on `GET/PATCH /api/workspace`; Admins edit. Like the rest of Settings →
  General, the card saves each field on its own when it is left (CD-488: `company` takes any
  subset); a field the form finds wrong stays unsaved with its reason under it.
- **Recipients** (Settings → Time off → Vacation decisions, spec 12): `decision_copy_admins`
  (the owners and admins) and `decision_copy_emails` (up to five addresses), on
  `PATCH /api/timeoff/settings`. The employee always gets the decision; recipients are resolved
  when the email job runs.
- **The engine** (`modules/hr-documents`, exported through its `index.ts`, so milestone 17's
  travel orders reuse it): one table `hr_documents` (RLS, composite FK to the employee) with one
  row per version: type, source (the request), number, year and sequence, status
  (queued, running, ready, failed with a readable error), state (valid, outdated, cancelled,
  superseded), the data snapshot (JSON) and template version, the file's key, size and SHA-256,
  who emailed and when, and when the employee acknowledged it. `queue` takes the next number of
  the type and year under an advisory lock (two approvals at once get consecutive numbers,
  `GO-2027-0001`) and sends `documents.generate-pdf` in the caller's transaction. The worker
  renders the type's `PdfDocumentSpec` with PDFKit and the DejaVu Sans font from
  `dejavu-fonts-ttf` (Serbian Latin and Cyrillic, no internet needed), stores
  `<tenant>/hr-documents/<id>-v<version>.pdf` and sends `documents.email`. A `DocumentDataError`
  (missing company details) fails the document with its reason and emails the Admins; nothing
  retries it. A retried job takes over a running document; the time off daily job fails documents
  running for over an hour. Each type registers a `DocumentRenderer` in `documentRenderers` on
  start, so the engine imports no module.
- **The vacation decision** (`timeoff/decision-document.ts`, pure, tested by extracting the PDF's
  text in `test/vacation-decision.spec.ts`): Serbian, Latin script, from a snapshot taken at
  approval: company details, the employee's name and job title, the year (the first day's pool),
  the year's entitlement with its parts (base, experience, individual, proportional months), the
  period and working days, the pools when two years are used, the holidays inside, the return
  date (the next working day), "ceo" or "deo godišnjeg odmora" (whole when nothing remains),
  the legal remedy note and the signatory. Dates as `16.10.2026.`.
- **When** (`DecisionsService`): approving a vacation request in a Serbian workspace queues one
  decision in the approval's transaction. Not for other types (spec Q5). Cancelling approved leave
  marks every version Cancelled. Shortening the approved leave makes a **new version by itself**
  (CD-584, CD-580:
  `DecisionsService.sourceRevised`, in the change's transaction): the current version becomes
  superseded and the new one, with the same number, is generated and emailed as the first one was.
  Sick leave over the leave's days never changes its decision, and a decision covers all the
  request's own approved days, interrupted ones included (`snapshot`: counted and interrupted
  days; shortened and cancelled ones left out): decisions follow time off requests
  only (Aleksandar, 8 Dec). No code sets `outdated` any more. The API reads stored `superseded` and `outdated` as
  **`archived`** (`decisionState`; `?state=archived` lists both; no data changed). The PDF is never changed and documents are never deleted.
- **Routes** (`/api/timeoff/decisions`): `GET` the Decisions tab (Admins, filters year and
  state), `GET :id/pdf` (the employee's own and Admins; 404 for managers and anyone else, 409 while
  not ready), `POST :id/acknowledge` ("Confirm receipt", the employee only; no UI and no email
  line since CD-584), `POST :id/regenerate
  { email }` (Admins: a new version from today's data, the same number, the earlier version
  superseded and still downloadable). Request views carry `decision` for the employee and Admins
  only.
- **Screens**: the request list shows the decision with Download PDF and Confirm receipt; Settings → Workspace gets
  Country and the Company details card; Settings → Time off gets Vacation decisions.
- **Decisions page** (`/timeoff/decisions`, CD-580, boards TO-Decisions and TO-Decisions-Phone;
  `screens/timeoff/Decisions.tsx`, `styles/timeoff-decisions.css`, logic in
  `store/timeOffDecisions.ts`): owners and admins of a Serbian workspace; anyone else lands on My
  time off. One row of chips: Year (next year, this year and the two before; `?year=`, this year
  by default) and State (All, Valid, Archived, Cancelled; `?state=`). The page reads the year's
  versions once and the State chip filters them there (Archived is `archived`, and `superseded`
  or `outdated` from an older API). One glass table, a row per version, newest number first and each new version right above the one it replaced:
  Decision (the number, "version n" under it from version 2), Employee (a link to the card),
  Dates, Working days, PDF (Ready, Generating, or Failed with the error in red), Sent ("Emailed to
  …", "Not emailed" once ready, "-" before), the state tag and the row ⋯ with Download PDF, only
  on a ready version. No Generate again (commented out; the regenerate and acknowledge APIs stay)
  and no receipt text. The list reads again on any time off change, so a new version going from
  Generating to Ready shows without a reload (`hr_documents` notifies `timeoff`). At 600 px and
  below each row is its own glass card: "number, version n", the name, the dates with the working
  days and a PDF line ("PDF ready, emailed to …"), the tag and the ⋯ on the right. e2e:
  `e2e/tests/timeoff-decisions.test.mjs`.
- **Tests**: `test/integration/timeoff-decisions.spec.ts` (settings validation and permissions,
  the failure without company details and its email, regeneration keeping the number, the email
  with the PDF attached, download and receipt per role and workspace, the recipients, two
  concurrent approvals getting consecutive numbers, cancel marking it cancelled, nothing outside
  Serbia or for other time off).

### Sick leave (CD-169)

`SickLeaveService` (spec 13). **No medical data**: there is no field for a diagnosis, doctor or
clinic and no attachment; the request schemas are strict (`z.strictObject`), so unknown fields
are refused with 400, and the note carries the hint "Do not enter a diagnosis or any medical
information".

- **Tables**: `sick_leave_types` (name, payer note, active; five defaults from spec 13.3,
  provisioned for new workspaces and inserted for existing ones in 0105; since CD-584
  `is_default`, one per workspace by a partial unique index: "Sick leave", position 0, added to
  every workspace by 0138 and provisioned first) and `sick_leaves` (employee, start, end or null
  for "open, until return", type, continuation of an earlier record, sick note reference, note,
  status reported, confirmed, **rejected** (CD-584) or cancelled, the last two with a reason in
  `cancel_reason`). Both with RLS,
  composite FKs, history (note and reference left out) and live hints. `timeoff_request_days`
  gains `sick_leave_id`: the record that interrupted the day.
- **Who** (spec 15.1, with Administration and Payroll folded into Admins by CD-225): the employee
  reports their own and a manager their direct reports', up to 60 days back, with a note but no
  type or reference (the note since CD-584); Admins create any (and Confirmed at once with
  `confirm`), confirm, reject a reported one, edit every field and cancel with a reason.
  **Confirming without a type** gives the workspace's default type (CD-584); a workspace made by
  older code gets its default on demand (its "Sick leave" type in any case, or a new one). The
  default can be renamed, never deactivated or deleted (409 "Sick leave is needed for sick
  leave records"). **Reject** (`POST sick-leave/:id/reject`, Admins, `{ reason }`): only a
  reported record (409 otherwise); audit `timeoff.sick_leave_rejected`; its interrupted days
  still ahead go back and the timesheet follows. A rejected record, like a cancelled one
  (`isVoidSickLeave`), counts nowhere: no days, no calendar, no continuation, no edit, no emails. The employee and the direct manager may set the end
  date while it isn't set or the record isn't confirmed.
- **Visibility** (spec 13.6, enforced in the views): dates and status for the employee, their
  managers and Admins; the type for the employee and Admins, never managers; the note for the
  employee, their managers and Admins (CD-584: the approver reads it in Details); the sick note
  reference for Admins only. The view has `canReject` (Admins, while reported). Other people get 404.
- **Calculated**: calendar and working days (the workspace's working week and holidays), an open
  record counting up to today; the **day-31 date** across the records a record continues
  (`continuation_of_id`, at most 20 links); a suggested continuation for Admins when an earlier
  record ended the day before or with only non-working days between; "Still open" after 30
  days without a change. Pure rules in `sick-leave-rules.ts` (`test/sick-leave-rules.spec.ts`).
- **No overlap** between two active records of the same employee (an open one overlaps
  everything after its start); a 409 names the other record. Checks run under the employee's
  advisory lock.
- **Time off interrupted** (spec 13.4, A9): `applyInterruptions` runs after every create, edit,
  confirm and cancel. Counted days of approved requests inside the record's period (up to today
  while open) become `interrupted` and go back to the balance; days it no longer covers that are
  still ahead become `counted` again unless the employee booked that day meanwhile (cancel answers
  `notRestored` for the rest). The request stays Approved with its working days recounted and its
  vacation decision left as it was issued (decisions follow requests only, Aleksandar, 8 Dec,
  CD-584). Each newly interrupted request emails the employee, the
  approvers and the Admins.
- **Daily job**: open records reach the new day (`extendOpen`, interrupting the time off on it);
  on Mondays each Admin with an employee record gets the "Sick leave to check" list (records
  still Reported, or open and unchanged for 30 days; claimed in `timeoff_notices`, kind
  `sick_leave_check`).
- **Other modules**: `AbsenceService` counts sick leave as absent (an approver on sick leave hands
  requests to the Admins); the team calendar shows `sick_leave` cells without the type.
- **Emails** (`timeoff.sick-email`, `sick-leave-emails.ts`, `test/sick-leave-emails.spec.ts`):
  "Sick leave reported" to the direct manager and the Admins, "Sick leave ended" to the manager,
  "Time off interrupted by sick leave" (can't be turned off), the weekly check. The toggle is
  `memberships.notify_sick_leave` ("Sick leave notices"). No email names the type.
- **Routes** (`/api/timeoff`): `GET/POST sick-leave`, `GET sick-leave/:id`, `PATCH sick-leave/:id`,
  `POST sick-leave/:id/confirm|reject|cancel` (Admins), `GET sick-leave/csv` (Admins; Status
  reads `rejected` too),
  `GET/POST/PATCH/DELETE sick-leave-types` (Admins change).
- **Screens**: My time off and the employee card get a Sick leave section with "Report sick
  leave"; Time off gets a **Sick leave** tab for managers and Admins (filters, CSV, Confirm, Edit,
  Set end date, Cancel); Settings → Time off gets Sick leave types; Profile settings → Notifications gets
  "Sick leave notices"; the request list says how many days sick leave interrupted. Since CD-577 sick leave
  records are rows of the Approvals page (Pending, Approved, Rejected, Cancelled), with Approve (confirm without a
  type), Reject, Edit (no type), Set end date and Cancel sick leave in the row ⋯; no category shows anywhere, and
  "Report sick leave" is gone from it (Request for an employee with Sick leave). Since CD-589 the Person page
  has its own glass Sick leave card (`screens/employee/SickLeaveCard.tsx`, the Approvals dialogs) and `SickLeave.tsx` is gone.
- **Not yet**: timesheet lines for sick leave (CD-170), the business trip conflict flag
  (milestone 17), the Payroll view (no Payroll role since CD-225).
- **Tests**: `test/integration/timeoff-sick-leave.spec.ts` (types, reporting per role and the
  refused fields, visibility per role, confirm, overlap, interruption and restore with the email,
  the open record extended by the daily job and the end date email, day 31 and the suggestion, the
  calendar and the absent manager, the weekly check, another workspace; CD-584: the default type,
  confirming without a type, rejecting, the note; CD-587: the employee's own note read by their manager and the
  Admins, and by no other manager) and `timeoff-default-sick-type.spec.ts` (0138's
  data step replayed and rolled back, the default made on demand).

### Built-in names (CD-584)

The workspace's names for the three built-in types (CD-582's settings page writes them):
`tenants.timeoff_vacation_name` and `timeoff_unpaid_leave_name` (nullable, 1 to 100 characters;
null is "Vacation", "Unpaid leave"; migration 0137) through `GET/PATCH /api/timeoff/settings`
(`vacationName`, `unpaidLeaveName`, defaults filled in; an empty name is 400 "Give the request
type a name"), and the default sick leave type's own name. `timeoff-names.ts` reads them
(`timeoffNames`) and writes them mid-sentence (`midSentence`: "godišnji odmor", "PTO" kept). They
replace the fixed words in the request, decision, withdrawn, changed and reminder emails
(`describeType`), "Vacation days left", the balance and carry-over emails, the sick leave emails,
the first-month refusal and the overlap message, the timesheet's time off and sick leave lines and
"… pending" hints (`labelOf`), and Today's status. A rename of Vacation, Unpaid leave or the
default sick leave type queues `timeoff.sync-timesheet` for everyone from today to the end of next
year, so current and future weeks carry the new name; past weeks keep theirs. Not renamed: the
vacation decision PDF and its subject, the CSV headers, the kind names. The unpaid reason "Other"
is provisioned as "Other unpaid absence" (Aleksandar, 8 Dec), so it isn't mixed up with the paid
"Other, by company rules"; 0138 renamed it in place where it was still exactly "Other". Tests:
`test/timeoff-names.spec.ts` (pure) and `test/integration/timeoff-names.spec.ts`.

### Time off in the timesheet (CD-170)

Spec 14. Approved time off and sick leave fill the timesheet, so nobody logs those days.

- **Lines** (`timesheet_absences`, owned by the timesheet module, RLS, live hint `timesheet`): at
  most one per person and working day, with the kind (vacation, paid leave, unpaid leave, other
  absence, sick leave), the label ("Vacation", "Paid leave: Marriage", "Sick leave", never the type
  of sick leave), the standard day's minutes less a part-day holiday, and the request or sick leave
  record it came from. A line counts as entered hours (Total entered, the approvals list, the
  week status), so the day needs no task hours; Expected doesn't change.
- **Sync** (`timeoff.sync-timesheet { tenantId, employeeId?, from, to }`): queued in the same
  transaction as every change that affects absences: approving, recording, cancelling and
  shortening a request; creating, editing, confirming and cancelling sick leave (the dates it covers
  now and covered before); the daily extension of open sick leave; holiday calendar edits (without
  `employeeId`: everyone with absences this year and next). In the worker
  `TimesheetSyncService.linesFor` works out the lines (counted days of approved requests, sick
  leave's working days up to today while open; sick leave wins a day both claim) and
  `TimesheetAbsencesService.sync` makes the timesheet match. Idempotent: a second run changes
  nothing. Dev only: `POST /api/dev/timeoff/sync-timesheet { employeeId, from, to }` runs it now.
- **Pending requests** show as a grey hint without hours ("Vacation pending"): the time off module
  registers itself as the timesheet's `pendingAbsenceRegistry` source, so the timesheet reads no
  time off table.
- **Task hours on absence days** (spec 14.2) are refused with 409 ("Vacation on this day: no task
  hours. Cancel or shorten the absence first.") by `PUT cells` (more hours only), `POST entries` and
  `PATCH entries` (a new date or more hours); Copy last week skips those days. On a public holiday
  task hours stay allowed.
- **Submitted and approved days** (spec 14.3): absences are authoritative, so the sync writes
  through the lock (lines aren't time entries; task hours are never touched). On a Submitted or
  Approved day each change is an `absence_changed` day event by "Time off" ("Sick leave added"),
  kept in the week's history. The week's days carry `flags` (`absenceFlags`, unit-tested):
  "Changed after submission: …", "Changed after approval: …", "Conflict: absence and task hours"
  (approved, with both), "Missing hours after absence removed" (approved, left without hours). The
  approver's week and the Timesheet list them under the grid.
- **Screens**: the Timesheet grid gets one read-only row per absence ("From Time off") and a row per
  pending hint; cells on absence days take no input. The approver's week shows the absence and
  the flags on the day.
- **Not built**: the payroll email's "Changes to earlier periods" (CD-160, Q17); business trips
  (milestone 17). Holidays keep lowering Expected (CD-153) instead of becoming lines.
- **Tests**: `test/integration/timeoff-timesheet.spec.ts` (pending hint, line, approver's view,
  removal on cancel; recorded paid leave and sick leave with task hours refused; idempotent sync;
  flags on submitted and approved days with the trace in the history; a holiday removing a line),
  `test/timesheet-absence-flags.spec.ts`.

### Time off pages and shell (CD-576)

v1.0.6 redesigns Time off page by page (CD-576 to CD-580, Settings in CD-582). CD-576 carries the shell and My time off.

- **Shell**: one more `GLASS` entry in `components/Layout.tsx` (`timeoff`: `body.to-mod`, teal #0C7C76, amber,
  green and blue blobs, `timeoff-sidebar`). `styles/timeoff.css` points the green tokens at teal for the page and what
  it portals (menus, dialogs, the white date picker); new class names are `tog-*` (the older `.to-*`, `.bal-*`,
  `.req-*` stay for the employee card and the pages not redesigned yet). The top bar searches "people"; its + is
  "Create in Time off" with "Time off request" (`?new=request` on the page you are on), left out without an employee
  record.
- **Routes**: `/timeoff` (My time off), `/timeoff/approvals`, `/timeoff/timeline`, `/timeoff/balances`,
  `/timeoff/decisions` (`App.tsx` `timeoff/*`, host `screens/TimeOff.tsx`, builders in `lib/paths.ts`). Who sees
  what is `store/timeOffTabs.ts`: Approvals and Balances for managers (the caller's own access) and Admins, Decisions
  for Admins in a workspace whose country is RS; the sidebar uses the same rule (`navFor`'s `serbianAdmins`). Old
  `?tab=` links (`approvals`, `requests`, `sick`, `timeline`, `calendar`, `balances`, `decisions`) redirect with
  their other parameters; a page the caller can't open lands on My time off; a manager's link waits for their access
  first (CD-503). Approvals carries the waiting count (`usePendingApprovals`).
- **Shared parts** (`screens/timeoff/parts.tsx`): the status tag (Timesheet's `Tag`: Pending amber, Approved green,
  Rejected red, Withdrawn and Cancelled grey; a sick leave reported is Pending, confirmed Approved, rejected Rejected,
  cancelled Cancelled), the plain row ⋯ (`RowDots`), the single-value chip (`ValueChip`, `filter-chip-<id>`), the
  workspace's names for Vacation, Sick leave and Unpaid leave (`useTimeOffNames`, falling back to those names until
  the API sends them) and `periodLabel`. Dates read "23 to 25 Dec 2026" and "From 12 Oct 2026, still open"
  (`store/timeOffRows.ts`).
- **Shared dialogs**: New request (`RequestDialog.tsx`: one flat Request type list, Vacation, Sick leave, the paid
  types with "up to n days", Unpaid leave, the unpaid types; the typed range date field; the preview; sick leave with
  "The last day isn't known yet"; with `employees` it is Approvals' Request for an employee, managers Sick leave only),
  Details (`DetailsModal.tsx`, an `actions` slot for Approvals), Withdraw, Cancel leave, Shorten and Set end date.
  Every dialog says Back. The glass date picker types ranges with `typeable` (and then needs `onClear`).
- **My time off** (`MyTimeOff.tsx`): the Year chip and New request, four tiles (Vacation, Paid time off, Unpaid time
  off counting unpaid leave and the other absence types, Sick leave), one Requests table of the year's requests and
  sick leave, newest first, each row's ⋯ holding Details, Download PDF, Set end date, Shorten leave, Withdraw and
  Cancel leave as they apply; one block per row at 600 px and below. Report sick leave and Confirm receipt are gone
  from it (`ReportSickButton` stays on the employee card, `DecisionLine` on the pages not redesigned yet).
  It says Loading until the caller's employee id and balance are read (`myTimeOffState`), and "You have no employee
  record" only once that is known (CD-587). From 601 px the table fits its card without scrolling: the type cell gives
  up its width on a narrow card (the note ends in an ellipsis), and a card of 700 px or less gets 8 px column padding
  and dates that may break after the comma or before "to" (`datePieces`).
  Every glass menu (`FloatMenu` in `screens/settings/parts.tsx`: `RowMenu`, `Dropdown`) is measured before it is
  painted and opens under its button when it fits there, above only near the bottom of the window (`menuSide`; until
  CD-587 it wanted 280 px under the button whatever its height).
- **Backend it uses** (CD-584): the sick leave note from the employee and their direct manager, returned to
  them, their managers and admins; unpaid absence types for every employee; the names in `GET /timeoff/settings`
  and the default sick leave type; the `rejected` sick leave state; `confirmedBy` (Details' Approver for sick leave).
- **Days already taken**: New request's date fields grey the person's pending and approved requests and sick leave
  (`DateRangePicker` `disabledDates`, reason on hover) and refuse a range across them, also one typed before those days
  were read (it says why once they arrive, CD-587); sick leave's field greys only
  sick leave, which may interrupt time off. Each mode (a request's range, sick leave's first day or range) has its
  own field, so nothing typed for one carries over to another.
- **Tests**: `frontend/test/timeOffTabs.test.ts`, `timeOffRows.test.ts`, `dateField.test.ts` (typed ranges);
  e2e `timeoff-my.test.mjs` (the shell, the old links, the +, New request, Details, Withdraw, sick leave and Set end
  date, the Year chip, 375 px; CD-587: the load states, the ⋯ menu's side, the table at 900 to 1040 px in the page font
  and Verdana), `popovers`, `module-switcher`, `phone`.

### Timeline (CD-578)

`/timeoff/timeline` (`screens/timeoff/Timeline.tsx`, `CalendarTab`; styles in `styles/timeoff-timeline.css`, class
names `tot-*`, since the older `.cal-*` belong to the Meetings calendar). It reads `GET /timeoff/calendar` as before
(the team calendar above): no backend change.

- **First row**: ‹ › and the month ("March 2027"), the month in `?month=` (the current month without it); then, for
  Admins and the owner, the single-value **Unit** and **Manager** chips (`ValueChip`, "All" by default; remembered per
  person and workspace in this browser by `usePageFilters`, page `timeoff-timeline`; an id that no longer exists is All), which pass
  `unitId` and `managerId`. Managers and members get no chips; the API scopes them (reports and self, self).
- **The card**: one row per person in the API's order, "Name, unit" (the name links to the employee card), one
  column per day with the weekday over the day number. Weekends are shaded, holidays darker (their header too) with their name
  as hover text. The month opens on today's month in the workspace's time zone.
  Each absence (a request or a sick leave record) is one bar from its first to its last day, straight through
  the weekends and holidays inside it (Aleksandar, 8 Dec), 18 px high, rounded at its ends, in its kind's colour and
  hatched while pending (a request waiting, a sick leave reported): Vacation teal, Paid time off light teal, Unpaid
  time off amber (`unpaid_leave` and `other_absence`), Sick leave slate. Two absences on adjacent days are two bars
  with a gap; one that goes on past the month runs to its edge with a square end (the page also reads the months
  either side for that, using a neighbour's answer only for its own month), and a bar breaks around another absence
  inside it. Hover text and aria label cover the whole absence: "Vacation, 14 to 16 Dec", with "(pending)"; for one
  that crosses the month's edge, its real first and last day come from the request or the sick leave
  (`GET /timeoff/requests/:id`, `GET /timeoff/sick-leave/:id`), so a leave of months reads "1 Oct to 29 Jan";
  Vacation and Sick leave use the workspace's names
  (`useTimeOffNames`). The bars are `absenceBars` in `store/timeOffTimeline.ts`. The card is near-solid white. The table has a fixed layout (name 160 px, days at least 24 px, so a month fits at 1280 px) and scrolls sideways inside
  the card below that; the name column stays put, opaque, with an edge once scrolled. The legend follows the card, left out when nobody is shown.
- **600 px and below**: one block per person, the unit and that person's absences in words ("Data team, Vacation 26
  to 28 Oct, Vacation 29 to 30 Oct (pending)", "all month" when every working day is covered), then a strip of the
  month's days with the same bars.
- **Logic** in `store/timeOffTimeline.ts` (kinds, names, month dates, the phone lines); tests
  `frontend/test/timeOffTimeline.test.ts` and e2e `timeoff-timeline.test.mjs` (the shell, ‹ ›, colours and hatching,
  a sick leave turning solid once confirmed, the Unit and Manager chips, who sees whom, the old link, 375 px).


### Time off settings (CD-582)

Settings → Workforce → **Time off** (`/settings/timeoff`, Admins): `screens/settings/TimeOffPage.tsx` (the page and
its Vacation documentation and Holidays sections) and `TimeOffRequests.tsx` (Time off policies and its dialogs); pure
logic in `requestTypes.ts`. It reads `GET /timeoff/settings` once (`useProjectsRead(…, 'timeOffRev')`); no backend
change beyond CD-584's names. The default names ("Vacation", "Sick leave", "Unpaid leave") are `DEFAULT_NAMES` in
`store/timeOffRows.ts`, shared with the Time off pages. The table, and so its Edit dialogs, waits for the settings and the
sick leave types, so an Edit never opens on the defaults and writes them over a renamed type.

- **Time off policies**: one table (Name, Request type, Days, Yearly limit, ⋯) in New request's order, merged in the
  page (`requestTypeRows`): Vacation (the workspace's `vacationName`, Days and Yearly limit from the policies), Sick
  leave (the default sick leave type, `isDefault`), the paid reasons (`paid_leave`), Unpaid leave
  (`unpaidLeaveName`), then the other unpaid reasons (`other_absence`). Inactive rows are muted. The paid time
  off yearly limit (`paidLeaveYearlyLimit`) is a field under the table that saves when left.
- **⋯ menu**: the three built-ins have Edit only; own types have Edit, Deactivate or Activate, and Delete only while
  nobody has requested them (`used` 0), with a confirm.
- **New policy** (`request-type-dialog`): Name, Request type (Paid time off or Unpaid time off), Days per occasion
  (digits, 1 to 60 or empty for no limit), "Counts toward the yearly limit" for paid types; the button is **Add**,
  since "Add policy" is the vacation policy dialog's. Toasts "Policy added", "Policy saved". The **Edit** dialogs show
  the Request type disabled, with "Set when the policy was created".
- **Edit Vacation** (`vacation-dialog`): the name and the vacation policies (one line each, `policyLine`); Add policy
  and a policy's Edit open the policy editor (rule rows on one line down to 375 px, Make default, Delete with a
  confirm) and come back to Edit Vacation. **Edit Sick leave**: the default type's name and "Who pays" (`payerNote`).
  **Edit Unpaid leave**: its name. Renames go through CD-584's settings and sick leave type endpoints.
- **Vacation documentation**: the copy to Admins switch, the HR mailbox (`decisionCopyEmails`, up to 5) and the legal basis
  (`company.legalBasis`, a textarea that saves when left, at least 10 characters); the decision needs Serbia as the country.
- **Holidays**: Add holiday (a dialog with a typeable `DateRangePicker`; Add waits while the field holds something that
  isn't a date, `onBad`, so it never saves the last good range), a Year dropdown (`holidayYears`: last,
  this and next year, plus the year shown) and the year's table, or an empty state.
- **Tests**: `frontend/test/requestTypes.test.ts`; e2e `settings-page.test.mjs` (the sections and table, New policy,
  Edit, Deactivate, Delete, Edit Vacation and its policy editor, Sick and Unpaid leave) and `workforce-settings.test.mjs`
  (holidays: the Year dropdown and typed ranges).

### Today's status (CD-162, CD-591)

Spec 15 section 12: who is working, away or off on a date (90 days back to 60 ahead), for managers
(anyone with reports) and Admins; everyone else gets 403 and no sidebar entry.

- **API:** `GET /api/timesheet/status?date=&scope=reports` (timesheet module, `TeamStatusService`).
  One row per employee: department and team (the top two units of their org line), manager,
  `status`, `label`, `detail`, a pending-request `note` and `report`. Last week's timesheet went
  with its column in CD-591 (decided 13 Dec). `detail` reads "Vacation, 8 to 12 Dec, back on 15 Dec", "Unpaid leave,
  10 Dec" for one day, "Sick leave since 8 Dec" for an open one, years only when not the shown
  day's (`rangeText`, `absenceDetail`); sick leave carries the workspace's name, never its type.
- **The rule** is pure (`team-status.ts`, `dayStatus`, unit-tested): Not employed, full-day public
  holiday, sick leave, time off, business trip, non-working day without hours, Working ("Weekend
  work" with hours on a non-working day; a part-day holiday's name otherwise). First match wins.
- **Absences** come through `statusAbsenceRegistry`: the time off module registers
  `TeamStatusSource` on start (approved requests from their first to their last counted day,
  weekends inside included, except cancelled, returned or interrupted days; active sick leave).
  Trips (milestone 17) add their own source the same way. Half-day time off doesn't exist yet.
- **Visibility (12.3, decided 17 Oct 2026):** managers see their direct and indirect reports (not
  themselves), Admins every employee, both with exact absence types. Deactivated people are for
  Admins only.
- **Frontend:** Employees → Today's status (`screens/TeamStatus.tsx`, pink glass shell, `ems-*` in
  employees.css; CD-591 redesign): the day row (‹ Today › and the date field), two tiles, Working
  and Time off (sick leave counts as Time off; business trips are not shown; a tile filters the
  list), the Department, Team, Manager and Status chips, a name search, Group by department on
  the right of the chips and Show former and future employees as a switch under the Status chip's
  values (on, the chip reads Everyone and offers Not employed), all kept in the address; a push or
  Back (the sidebar's link) reads the search again. The table (Employee, Team, Status, Details;
  Team is empty without a team, and shows the department only in the flat list) becomes one block
  per person below 600 px. A refused typed day leaves the date field when the day changes from
  outside (arrows, Today), in every date picker. The filtering and grouping rules are pure in
  `store/teamStatusView.ts` (unit-tested); `?status=sick_leave` from older links reads as Time
  off. The Team today card on Today was dropped in CD-532. It re-reads on `statusRev` (time off,
  timesheet, holiday, workspace and people hints).

## Products, deal products and currency (CD-83)

Replaces the CD-77 model (products with a currency of their own, payment schedules and
milestones on lines); `drizzle/0022_products_deal_billing.sql` converts existing data.

- **Currencies**: the workspace has one main currency, picked when the owner creates the workspace
  (`POST /api/tenants { name, currency }`) and used for reporting. Each deal has its own
  (`deals.currency`). **Products have no currency**: a deal reads their prices in its currency, so
  any product fits any deal and changing a deal's currency keeps the numbers (no exchange rates).
- **Products** (`products`): name, description, unit ("hour", "seat"), unit price, default
  quantity (the product's price is unit price × quantity), tax rate, billing frequency
  (`one_time`, `weekly`, `monthly`, `quarterly`, `annually`) and, when recurring, billing cycles
  (a number, or null for "renew until canceled"; one-time products have none, a check constraint
  keeps that). The Products screen lists them; a row opens the product dialog, which also adds
  new ones. **Archive** (CD-539, owners and admins, `PATCH /api/crm/products/:id { archived }`,
  `products.archived_at` from `drizzle/0133_product_archive.sql`) takes a product out of the catalog and
  the product pickers; deals that have it keep it, and the API still lists it so they show its name.
  The Products screen's Status filter (Active by default, Archived, All) shows archived ones with a tag;
  their dialog offers Unarchive and Delete. `DELETE` answers 409 unless the product is archived and on
  no deal, with a message that says which.
- **Deal products** are saved as a whole by the deal's products dialog:
  `PUT /api/crm/deals/:id/products { currency?, taxMode, lines, discounts, installments }`
  (`deal-lines.service.ts`). Lines keep their ids (sent back unchanged are updated, new ones are
  inserted, missing ones deleted), so the change history shows only what changed. A line has the
  product, description, billing start date, quantity, unit price, a discount (percent or amount),
  tax rate, billing frequency and cycles.
- **Tax mode** (`deals.tax_mode`): the prices on the deal exclude tax, include it, or have none.
- **Deal discounts** (`deals.discounts`, jsonb `[{ id, label, kind, value }]`) apply to the
  one-time products only, spread over them proportionally.
- **Installments** (`deals.installments`, jsonb `[{ id, description, date, amount }]`) split the
  one-time products into dated payments. A deal with installments can't have recurring products
  (400, both in the API and in the dialog). The dialog warns when they don't add up to the one-time
  products with tax.
- **Money** (`deals/deal-value.ts` in the API, the same rules in `store/dealMath.ts`): a line bills
  quantity × unit price less its discount per cycle; one-time lines once, recurring ones for their
  cycles, "until canceled" counts one year of cycles. The **deal value** (`deals.amount`) is the
  contract value without tax, recalculated on every save. MRR, ARR and ACV (the first year) come
  from the same numbers.
- **Payments** (Overview's "Funnel by payment due date", "When fully billed" bonuses, the proposal
  preview): a deal's installments when it has them, otherwise each line's billings from its
  billing start date (`billingDates`). Payments without a date are left out and counted.
- **Documents**: `{{line.schedule}}` is the billing ("Monthly, 4 cycles"), `{{line.description}}`,
  `{{line.discount}}` and `{{deal.discount}}` are new, and `{{deal.total}}` is labelled
  "Total with tax".

## Header, command palette and record pages (CD-80)

CD-224 additions (the "+" menu's **Employee** was removed by CD-226: people join by invitation). Contact pages are addressed by the backend contact id:
`openContact` resolves a person id ("<deal id>:p" for a deal's primary contact) to it, and an old
`/contacts/<deal id>:p` link redirects. Company **Domain** and contact **LinkedIn** are checked when
the field is left (`components/ui.tsx` `CheckedInput`, `lib/validate.ts`): a domain is a host name
(letters, digits, hyphens, dots, a top-level domain; a pasted address keeps only its host, "Saved as
acme.com"), LinkedIn is a linkedin.com address or a profile path ("in/ana" is saved as
"linkedin.com/in/ana"); an invalid value shows an inline message and is not saved. The Org page's
empty states point to the next step: "Invite people" (Settings → Team, CD-226) when nobody is there, "Clear
filters" when the filters hide everyone, and "Add department" on the department chart and in the
empty Department filter (opens Departments & teams with the new department's form). The deal
composer's WhatsApp and LinkedIn tabs are commented out until those integrations exist.

- **Header** (`Screen` in `components/Layout.tsx`): the screen's name on the left ("Companies /
  Company" on a record, the parent is a link), search and the "+" menu in the middle,
  notifications and the account menu on the right; the same on every screen, Settings included.
  Records show their own name in the page, never in the header. The list screens no longer have
  their own search box or "New …" button (empty states still offer one).
- **Command palette** (`components/CommandPalette.tsx`): Ctrl K / ⌘K from anywhere, or a click on
  the header search. It searches deals, companies and contacts in the loaded workspace
  (`store/search.ts`) and the app's actions (`components/commands.ts`): create a deal, contact,
  company, task or product, go to a screen, or open a setting. Arrows move, Enter runs, Escape
  closes.
- **"+" menu** (`components/NewMenu.tsx`): the same create actions, each with a letter that runs
  it while the menu is open (D deal, P contact, O company, T task, R product). On a deal's screen a
  new task or contact is for that deal.
- **Notifications**: the bell lists your own open tasks that are overdue or due today (nothing
  else is made up). The avatar opens a glass menu on every page (CD-525): your name and sign-in
  email, Profile settings and Sign out. Profile settings (`screens/Profile.tsx`, CD-525) are
  Profile, Preferences and Notifications, each its own page (`/profile`, `/profile/preferences`,
  `/profile/notifications`; the old `/profile#notifications` redirects). They use Workspace
  settings' glass shell (`screens/settings/Shell.tsx`, shared with `Settings.tsx`) and its parts,
  without the search box and without a module rail; workspaces are switched from Home or a
  module's rail, not here. Text fields save on blur or Enter; an empty name ("Enter your name.")
  and a phone with anything but digits, spaces, parentheses and a leading + ("Use digits and
  spaces, with a + for the country code.", dashes included) show why under the field and aren't
  saved (`lib/account.ts`, on the page only: the API takes any phone). Every save shows the
  settings toast ("Your name saved", "Default funnel saved", "Your notification settings saved";
  a failure "Could not save. Try again." and the saved value comes back). With CRM off in the
  workspace the default funnel is disabled ("CRM is off in this workspace"), and a notification
  whose module is off (`NOTIFICATION_MODULE`) keeps its switch, disabled. The avatar is not in
  the sidebar; Settings is back at its bottom (CD-223; on phones both are under "More").
- **Contact pages** look like the deal page: a record header (name, owner, "+ Deal",
  which opens the New deal dialog with this contact, and a menu with Delete for owners
  and admins), on the left Summary and Details with icons, Deals (open ones, won and lost with
  their share and value), the contact's company and documents; on the
  right Focus (open tasks on their deals) and History (activity on their deals, and changes).
  Contacts can be handed to another owner there. The **company page** is the glass board
  C-Company since CD-534 (see "Company status", "The company page").
- The company's **Domain** and **Notes** and the contact's **LinkedIn** (CD-209) edit in place there
  like the other fields (saved after a pause, with If-Match). A domain such as `acme.com`, or a
  LinkedIn value that is a web address (`linkedin.com/in/…` or http(s)), gets an **Open** link next
  to the field, like Email and Call; other text stays plain. Only http(s) links are made.

## Company status (CD-358)

A company's status is computed, never picked: `companies.status` (`lead`, `opportunity`, `client`,
`past_client`, `not_interested`), with `status_changed_at` and `status_set_manually`. The rules are
plain functions in `crm/companies/company-status.ts` (unit tests in `test/company-status.spec.ts`):

- **Lead** until 7 checks pass: name, PIB, matični broj, address (street, city and postal code count
  as one), šifra delatnosti, a company owner, and a contact with a role in the decision (any but
  "Not involved"; `opportunityReadiness`, which also words what is missing). Then **Opportunity**.
- **Client** once an opportunity is won or the company has a project that wasn't cancelled; **Past
  client** when nothing is open (no open opportunity or project) and a project was completed.
- **Not interested** when it has opportunities and every one was lost.
- By hand a status can only be set **back** (`STATUS_RANK`). It then stays there: the automation
  never raises it again until "Back to automatic", but lowers it when the facts drop below it
  (`effectiveStatus`).

`CompanyStatusService.recompute(tx, actor, companyIds | 'all')` loads the facts of many companies in
four queries and stores what changed. The CRM services call it in the same transaction as every
change that can move it: company create and update, contact create, update (both companies when
it moves) and delete, deal create, update (another company, a funnel change), move, lost, reopen
and delete, a deleted stage moving its deals, the CSV import (once, at the end) and the sample
data. Projects don't write CRM tables: `ProjectsService` sends `projects.company-projects-changed`
on create, a status or company change and delete, and the CRM worker (`CompanyStatusJobs`)
recomputes those companies. Migration 0123 gave existing companies their status with the same rules
in SQL.

Every change writes an audit row `company.status_changed` `{ from, to, reason: automatic | manual }`
(actor: whoever made the change behind it). Those rows are the status history:
`GET /api/crm/companies/:id/status-history` (partial index `audit_logs_company_status_idx`); the
company page merges them into its History ("Status: Opportunity, automatic (was Lead)").
`PATCH /api/crm/companies/:id/status` `{ status | null }` sets it back or hands it back to the
automation (owners, admins and the company's owner; a move forward is a 409 with what is missing).
`GET /api/crm/companies` takes `status=lead,opportunity` and `outcome=won|lost` (a won opportunity;
opportunities, all lost).

In the app the status is the header's tag ("Lead, automatic", "Not interested, set by hand") with
a meta line ("5 of 7 ready, owner Ana"; "Ready for the Pipeline, owner Ana"), a lead's amber
readiness banner names the seven checks as tags (`companyReadiness` in `store/selectors.ts` mirrors
the API's checks through `store/companyBoard.ts`, so it updates as fields are filled in), and the
⋯ menu has "Set status back" and, after a manual change, "Back to automatic". The status follows the
API: a field save applies the status the saved row comes back with, both ways (so "New opportunity"
opens the moment the last check is done, and a cleared check makes it a lead with its banner at once,
no reload; the row is kept in the last load, so a colleague's change elsewhere doesn't put the old
status back), and live updates re-read it, also after this tab's other
saves (`refreshCompanyStatus` in the store reads only the status fields back, so a field still
being edited isn't overwritten; a lead that
became an opportunity through this tab's save gets the toast "[name] is now an opportunity. You can
add it to the Pipeline.").

**The seven checks (CD-533, CD-534)**: name, PIB, matični broj, address (street, city and postal
code count as one), šifra delatnosti, a company owner, and a contact with a role in the decision.
A contact counts with any role but "Not involved" (`countsInDecision`; the older values Economic
buyer, Champion, Gatekeeper and End user still count); no role doesn't. A job title or a contact
owner is not part of the check. `BUYER_ROLES` offers Decision maker, Signs off budget, Influencer,
User and Not involved, and keeps the four older values so existing contacts stay valid; a contact
shows its old value until someone picks a new one (owner's decision, 26 Nov: no mapping).

**The company page (CD-534, boards C-Company and C-Company-Client, 28 Nov)**, `screens/Company.tsx`:
breadcrumb, a 52 px initials tile, the name, the status tag and meta line ("N of 7 ready, owner X"
on a lead, "Ready for the Pipeline" on an opportunity, "Client since 2 Sep 2025" on a client),
"New opportunity" (dimmed on a lead, with "Complete the company first" and a toast naming the
missing checks) and the ⋯ menu (Set status back, Back to automatic, Delete company, which is
disabled with a tooltip while the company has opportunities or projects; the API also refuses
meetings, projects and visit plans with a 409). A lead's readiness banner lists the seven checks.
Five KPIs follow (Open value and Lifetime value, always a figure in the workspace currency, "€0"
included; Open tasks with the late count in red; Next meeting; Last activity from
`GET /crm/companies` `lastActivity`), then seven tabs with counts, Details
first (`store/companyTabs.ts` holds the pure parts, unit-tested in `test/companyTabs.test.ts`):

- *Details*: the Company information card saves as you type (`TextRow`: PIB 9 digits, MB 8,
  postal code 5, activity code 4; a wrong value turns red with the message under it and isn't sent;
  a field a lead needs says "Needed for Opportunity" with an amber outline while empty), with
  Industry and Ownership (Private / Public, stored as `private` / `state`) as dropdowns; HQ, Team
  size, Domain, Notes and the custom fields stay on it (owner's decision, 26 Nov). Beside it the
  Sales card (owner and source dropdowns, each change with a toast; the status tag; "Created
  12 Oct 2026, by X" from the company's `createdAt` and its history's `created` row) and the
  Address card (Street, City, Postal code, "Open in Maps" in its header).
- *Contacts*: the company's people, each name a link to the contact page (an `<a>`, so it opens in
  a new tab too), with a 190 px role dropdown, a "Missing role" tag and a ⋯ menu that opens above
  its button (`RowMenu placement="above"`; under it only when it doesn't fit above, `menuSide` in
  `screens/settings/menuPlace.ts`; staging QA case 12): "Edit contact" opens `components/CompanyContactDialog.tsx` ("New contact at [company]" /
  "Edit [name]": name, job title, email, phone, the role as pills), "Remove from [company]" asks
  first and then clears the contact's company and its links to the company's opportunities
  (`removeContactFromCompany`); the contact stays in Contacts. "+" in the header adds one.
- *Opportunities*: "Win rate 67%, 2 won, 1 lost" and "+" (dimmed on a lead) in the header; the
  opportunities in Open, Won and Lost groups, each with its count and sum, a row with the stage
  or "Won 14 Mar 2026" / "Lost 20 Jun 2026", "Closes 18 Dec" or "Reason: Price", the owner and
  the value (grey when lost). A lead without any says "Leads cannot have opportunities yet".
- *Meetings*: planned and held meetings with the company, newest first (`useMeetingList` with
  `companyId`), a date block, "Planned" / "Held" tags; "Show all" in the header opens the Calendar's
  table filtered to the company (as the old card did); "+" opens the meeting dialog with the company.
- *Tasks*: "N open, M late"; the to-dos of the company's opportunities, open ones first, ticked
  here; "+" opens an inline row that adds the to-do on the company's open opportunity (its current
  stage, due today). Without an opportunity the "+" is off with a toast: to-dos belong to
  opportunities (company-level to-dos are a follow-up).
- *Projects*: the company's projects with "In progress" / "Complete" tags, or "A project starts
  here when an opportunity with X is won."
- *History*: one list of the company's field changes, its contacts coming, going and changing
  role, its status changes and the activity on its opportunities, newest first as sentences
  (`store/companyHistory.ts`, unit-tested), four rows then "Show more" / "Show less". The contact
  lines come from `drizzle/0132_company_contact_history.sql`: a trigger on `contacts` writes rows
  on the company (`field` `contact` with `{ id, name }` added or removed, `contactRole` with the
  old and new role), so every write path is covered.

Deleting a company deletes its contacts with it (off other deals' primary contact and upcoming
meetings first), as the dialog says. Pure words and checks are in `store/companyPage.ts`; e2e in
`record-pages.test.mjs` and `company-status.test.mjs` (each opens the tab it checks).

**Companies Kanban (CD-359), switched off for now** (owner, 25 Oct: a drag that can't move a card
felt odd): the page is the table; the toggle and `CompaniesBoard` are commented out in
`screens/Companies.tsx` and `companies-kanban.test.mjs` is skipped. Companies is second in the CRM
sidebar. Built: a Kanban with a
column per status (Lead, Opportunity, Client, Past client, Not interested), toggled to the table
like the Pipeline (`useBoardView`, `crm.companiesView.<user>.<workspace>` in localStorage; the
toggle, board and chevron column are the shared `components/Board.tsx`). A lead's card shows
"Ready for Opportunity N of 7" and the short missing words; `readiness` and `dropOutcome` in
`store/companyBoard.ts` are pure (unit-tested in `test/companyBoard.test.ts`), and
`companyReadiness` wraps the first. A drop follows `STATUS_RANK`, not the column order: a status
further back is set by hand (`PATCH …/status`, if the person may); one further on can't be, so the
company page opens with a toast saying how it gets there (Past client → Client counts as further
on, though its column is to the left). A lead without a PIB can't be dragged. A past client's
"Last project done" month is its `status_changed_at`.

**Companies list (CD-533)**, the glass table of board C-Companies: pinned filters Status, Company
owner and Industry (`COMPANY_PINNED` in `store/filterFields.ts`), the top bar search on this page
filters the rows (`s.listSearch`, `matchesSearch`), and the default order is client, opportunity,
past client, lead, not interested, each by open value (`LIST_STATUS_ORDER`); a header click sorts by
that column. A lead shows "N of 7 ready" and an amber "Incomplete record, no …" line
(`store/companyList.ts`, unit-tested in `test/companyList.test.ts`). Last activity comes from the API:
`GET /crm/companies` returns `lastActivity` (`{ channel, at }`), the newest timeline entry with a
channel on any of the company's opportunities or a held meeting with it, never one dated in the
future. New company (`modals/NewCompanyDialog.tsx`) asks for the name, PIB, matični broj and šifra
delatnosti, and optionally the industry, ownership and a contact: an existing one moves to the new
company, and "+ New contact" opens a stacked glass sheet whose contact is created with the company.

**Contacts list (CD-537)**, the glass table of board C-Contacts (`screens/Contacts.tsx`, the `cl-*` table
with `kl-*` additions): pinned filters Company, Role in the decision and Owner (the contact's own owner),
the top bar search on this page (`matchesSearch`), and the default order by company, then name,
contacts without a company last (`store/contactList.ts`, unit-tested in `test/contactList.test.ts`). A
contact without a role shows an amber "Missing" tag (also the filter's option for no role). New contact
(`modals/NewContactDialog.tsx`, from Contacts, the create menu, the palette and an opportunity) marks Full
name, Company, Job title and Role in the decision with New company's red asterisk (`gs-req`, CD-538):
only the name and the company are needed; the toast says whether the contact is complete. Empty values on
the redesigned pages are a plain "-" (`EMPTY` / `orEmpty` in `store/selectors.ts`), and primary buttons
carry no "+" (Aleksandar, 29 Nov).

**List toolbars (Aleksandar, CD-538 local check):** a list page has no summary line and no "N of N" or
"N in view" count. Its filters and its buttons share one row (`.ov-fbar.top` in `styles/global.css`): the
filters on the left, the primary button and ⋯ (`cl-actions`) on the right, centred on the 40 px chips and
staying on the first row while the chips wrap; on a phone the buttons take their own line above the chips.
Contacts, Today and Companies use it; Overview lost its count line too (its Open pipeline card counts the
opportunities in the filter). Pages not redesigned yet (Pipeline, Meetings, the project module) follow
the rule when they are.

**The contact page (CD-538, board C-Contact laid out like the company page)**, `screens/Contact.tsx`: the
company page's parts, shared through `components/GlassRecord.tsx` (breadcrumb, KPI row, tabs with
counts, `Row`, `HistoryList`, meeting and project rows, `TasksPanel`) and `store/useRecordChanges.ts`
(the field history of a company, contact or deal). Breadcrumb "Contacts / name", a round initials
avatar, the job title and company under the name, "Email" (mailto, off without a valid saved address)
and "Schedule a meeting" (the meeting dialog with the contact as a guest), Delete contact in ⋯. Three
KPIs: Open tasks, Next meeting and Last contacted, the newest held meeting the contact was a guest at or
email logged on one of their opportunities (Aleksandar: "It should count emails and meetings"; an email
is per opportunity, so it counts for every contact on it), "-" when there is none. Tabs, Details first:
- *Details*: Contact information (Full name, Job title, Role in the decision amber with "Needed for a
  complete contact" while empty, Org unit, Source from the company list, Influence, Email, Phone,
  LinkedIn with "Open", Notes and the custom fields), Sales (Owner, editable, starting as the company's
  owner; Added from the history's `created` row) and Personal (Birthday as "14.03.", keeping the stored
  year or 2000 without one; Spouse, Children, Pets). `store/contactPage.ts` holds the pure parts
  (unit-tested in `test/contactPage.test.ts`).
- *Company* (its industry, city and status tag; "Change" moves the contact), *Opportunities* (stage or
  Won/Lost and value, the contact's role as the tag; "+" starts New opportunity), *Meetings* (as the
  company's, "date, time, place" or "minutes sent"), *Tasks* and *Projects* (its company's) as on the
  company page, and *History* (`historyRows(…, 'contact')`: the contact's field changes and the activity
  on their opportunities). Each list tab has a one-line empty state. Old `<deal>:p` links redirect.

### Pipeline entry and sale type (CD-360)

- Only a company that is an **opportunity or a client** takes an opportunity: Opportunity, Client
  and Past client pass, a Lead never does, and a Not interested company only when it is complete
  (set back from Lead by hand, it would slip past otherwise). `CreateDeal` requires `companyId`;
  `DealsService.create` and a company change in `update` lock the company row (`for update`, the
  lock the status recompute takes anyway; a company change locks both companies in id order, so
  nothing deadlocks) and refuse it with 409 `{ message, blockers }` (the company page's list from
  `opportunityReadiness`; empty for a company set back to Lead by hand). A company of another workspace is a 400 without
  blockers. The CSV import makes the same rule a row error: no company, a company the file would
  create (a lead), a lead, or an incomplete Not interested company (only those the file names are
  read).
- The New opportunity dialog (a glass sheet since CD-534; redesigned in CD-556, board C-Pipeline;
  `modals/Modals.tsx` `NewDealModal`, rules in `store/newDeal.ts`) starts with no company. Its
  searchable list shows every company with its status (none when it isn't loaded); a blocked one is
  dimmed, can't be picked and says what it misses ("Missing: …"). One passed in (from its contact's
  page) that is blocked says why ("… is still a lead. Missing: …. Only an opportunity or a client can
  enter the Pipeline.") with "Complete the company", which leaves for its page. Only from a meeting
  form (leaving would drop the meeting) does it show a form for just the missing fields (the
  identity fields, the company owner when it has none, and a role in the decision for the contact
  closest to counting, "Not involved" not offered, or a new contact; CD-534): "Save and continue",
  and once it is an opportunity the dialog goes on. "New company" at the foot of the list opens the
  New company dialog over this one (`stacked`); `createCompany` then puts the new company in
  `newLeadCompanyId` instead of opening its page, and the dialog selects it. Opened from here, New
  company asks for all seven checks of `opportunityReadiness` (also street, city, postal code, the
  company owner, you to begin with, and a contact with a role in the decision: a new one needs a role
  other than "Not involved", an existing one without a role gets one there), so the company is an
  opportunity once created and Create works right away (Aleksandar, 5 Dec). The selected company shows no status tag (only the list does). The opportunity name
  (optional: empty, it is the company's name) goes to `POST /crm/deals` as `title`; there is no value
  field: the value comes from the opportunity's products (Aleksandar, CD-556 local check). The
  primary contact is picked from the company's contacts (`companyContactsToPick`; the passed-in one,
  else the first), never typed: "New contact" at the foot of that list opens the New contact dialog
  over this one with the company fixed, and the new contact comes back selected (`newLeadContactId`).
  The inline completion's owner and role, and custom fields in glass dialogs (a list, a date, a
  yes/no), are glass controls, not native ones. Each funnel is a card with its stage count (before
  Won), its note, a bar of its stages in the Pipeline's shades and "first to last". The sale type
  has no default (Aleksandar, 29 Nov) and is required. "Create opportunity" opens the new
  opportunity with the toast "Opportunity created in [funnel] · [first stage]." A company page's
  "+ Opportunity" is disabled while it is blocked. Sample companies always get a PIB (`freePib`:
  the next free valid one when theirs is taken), so none is a lead the form can't complete; one
  still missing its PIB (from before CD-357) gets no form.
- `deals.sale_type` (`capital` | `transactional`, null on older ones) is required in the dialog,
  editable in the opportunity's Summary, offered under + Filter on Pipeline and Overview, and
  `GET /api/crm/deals?saleType=` filters by it.
- Tests create opportunities for a complete company: `readyCompany` in the integration helpers,
  `createReadyCompany` in the e2e harness; the staging seed's companies are complete too.

## Module and workspace switcher (CD-214)

The button under the Pultly mark in the sidebar (it shows the module you're in, CD-223) opens a
420px popover to its right (`components/ModuleSwitcher.tsx`, styles `.mod-*` in
`styles/header.css`); ⌘J / Ctrl J opens it from anywhere. The mark itself links Home (`/`, CD-288). It replaces the workspace-only switcher of CD-23.

- **Modules** (`components/modules.ts`, one list, CD-223, CD-279), in the design's grid order: CRM
  (`/pipeline`), Projects (`/projects`), Employees (`/org`), Timesheet (`/timesheet`), Time off
  (`/timeoff`), **Workspace settings** (`/settings`),
  Planning, Finance and Reporting. The current one is on a brand-tint row with a Forest tile. Locked
  ones are dimmed with a lock and the reason (`LockReason`, `lockReason(module, role, modules)`):
  "Coming soon" (no target yet), "Not in this workspace" (turned off for the workspace) and
  "Owners and admins" (Workspace settings for members). On Settings the Workspace settings tile is
  the current one, while the trigger and the sidebar keep the module Settings was opened from
  (CD-280; the CD-279 text's "Settings" on the trigger lost to that and the design screenshots).
- **Modules per workspace** (CD-279): `tenants.modules` (`text[]`, all on by default, a check
  keeps it to `planning, crm, projects, employees, timesheet, timeoff, finance, reporting`; CD-521 split
  `workforce` into the three, and migration 0130 turned all three on where it was on. For one release the rows keep
  `workforce` too, on exactly when one of the three is (0131; `storedModules` on save,
  `shownModules` hides it from GET /me and /workspace), so an app rolled back to before CD-521
  still shows Workforce; the contract migration drops it from the rows and the check). GET /me's `tenants` and
  GET /api/workspace return it; owners and admins change it with PATCH /api/workspace `modules` and
  in **Settings → General → Modules** (switches). Turning one off hides nothing else and deletes
  nothing: the switcher locks it.
  - **Employees is always on** (CD-590, `ALWAYS_ON_MODULES` in `schema/platform.ts` and `components/modules.ts`):
    it has no switch, PATCH /api/workspace refuses a list without it, `shownModules` shows it for rows that had it
    off and `storedModules` writes it back on the next save.
- **Workspaces**: with 2+ workspaces a row above the modules shows the current one ("Switch ›");
  with one, its name sits next to "Modules". Either opens the list: each workspace with its member
  count (`memberCount` in GET /me's `tenants`), the current one checked, and "New workspace".
  Switching and creating reuse the session's `switchTenant` / `createTenant`.
  - **Switching lands on Home** (CD-288 spec; from here, from "More" on phones and from Home's own
    switcher). Until CD-288 it kept the module you were in (CD-279).
- Arrow keys move focus (two columns in the grid), every item has a focus ring, Escape or an
  outside click closes it and focus goes back to the switcher button. On phones it opens from
  "More" as a bottom sheet. Tested in `e2e/tests/module-switcher.test.mjs`.

### Home (CD-288)

`/` is **Home** (`screens/Home.tsx`, styles `styles/home.css`; the spec in the issue, board
S-Home), where everyone lands: after sign-in, onboarding, a new workspace, switching workspace, an
unknown URL and every "go home" redirect. It replaced the per-user start page. It is in the
redesign's glass look: its tokens (CD-524 spec, section 4) are set on `.home-page` so nothing else
changes; the page is #EEF2F0 with three blurred blobs. A glass top bar has Pultly, the **workspace
switcher** (initials and name; a glass menu of every workspace with the role and a check on the
current one; picking one loads its Home) and the header's bell and avatar menu (`HeaderRight`).
Then the date, "Good morning, <first name>", a "Find a module" search (name, description and
`keywords` in `modules.ts`, so "hours" finds Timesheet; Escape clears; no match: "No module matches
that."), and one tile per module this person can open (`homeModules(role, modules)` in
`modules.ts`: turned on in Workspace settings, built, allowed for their role; Settings last, for
owners and admins only, CD-523) in a glass card. Tiles come in two groups, daily work and
`planning: true` modules ("Planning and management, a few times a year", the divider only when one
of those shows). A tile is the module's colour (`--mod-<id>` tokens), icon, name and description
(the same text as Workspace settings' Modules section), and opens the module's start page. No
module on: "No modules are on yet." with "Turn on modules" (Settings → Modules) for owners and
admins; members are told to ask an admin of the workspace. No counts or previews on the tiles and
no widget boxes. Below them, **Waiting for you** ("From all your modules";
`useWaiting` in `store/home.ts`, rules in `store/waiting.ts`) lists what needs this person in the
modules they can open, late items first, then the newest; five rows, then "Show all N". The rows: their overdue opportunity tasks (CRM, from the store) and
project tasks (`GET /tasks?assigneeId=me`), the weeks with days waiting that they can approve
(`GET /timesheet/approvals` for the Approvals week and the one before; managers, Admins and the
owner), and the time off requests waiting for their decision (`GET /timeoff/approvals`). Each row:
the module's icon, what it is, the module and when ("Timesheet, Friday"), and Open or Review to where it is acted on.
Nothing: "Nothing is waiting for you." Home itself has no sidebar (nor the phone bar), as in its
design: its tiles are the way in. Everywhere else **Home is the rail's first item in every module**
(`HOME` in `Layout.tsx`), and the Pultly mark opens it too; on phones Home is first under "More";
⌘K has "Home" too.

### Modules as separate apps (CD-223)

Each module is its own app with its own sidebar (`Sidebar` in `components/Layout.tsx`): the Pultly
mark, the module switcher button (icon and name of the current module), the module's pages, and
Settings at the bottom, as in the Workforce design.

- **Pages per module** (`nav` in `modules.ts`): CRM has Overview, Pipeline, Today, Calendar, Visit
  plans, Companies, Contacts, Products and Reports (Reports only for owners, admins and managers who
  see their team, CD-142: `navFor`). Workforce was split in CD-521: **Employees** has Team (owners and
  admins, `admins: true`), Org structure and Today's status (CD-162: managers and Admins);
  **Timesheet** has Timesheet (CD-152) and Approvals (CD-157: managers, Admins and the owner; the API
  answers 403 to anyone else and the page then opens their Timesheet); **Time off** has Time off. Add a module's page there and it shows in the sidebar, the phone bar
  (`phone: true`) or its "More".
- **The current module** comes from the route (`screens` prefixes): meetings, deals, companies,
  contacts, products and reports are CRM; `/team`, `/org`, employee cards (`/people/:id`) and
  `/team-status` are Employees, `/timesheet` and `/approvals` Timesheet, `/timeoff` Time off. A
  remembered `workforce` reads as Employees.
  Home, Settings and the profile belong to none and keep the last module, remembered per user in this
  browser (`localStorage` `crm.module.<userId>`, in try/catch; without storage it falls back to the
  CRM).
- **Desktop overflow**: `useFit` measures the nav's height (a `ResizeObserver`) and the item height;
  when not all pages fit, the ones that don't are hidden (`.nav-overflow`) and a "⋯ More" item
  (`SideMore`) opens a menu to the right with them (the phone sheet's look). It takes focus, arrow
  keys / Home / End move, Escape closes and gives focus back, a pick or an outside click closes it.
- **Command palette**: "Go to" covers every page of every module (Org structure, and Reports for
  those who see it), since the sidebar shows one module at a time.
- The account menu has no Team entry any more (it is a tab of the workspace settings), and the
  profile doesn't show Language and Date format until something applies them (the fields and the
  API stay).

## Meetings (CD-130)

`meetings` (crm module, `modules/crm/meetings/`) are meetings with a customer company or internal
ones (CD-540): title, type (`visit` Customer visit, `online`, `office` Meeting at our office,
`phone`), `starts_at` / `ends_at` (instants; `ends_at > starts_at` is a check), location, agenda,
the company and a deal of that company (CD-213, spec 4.2; both null on an **internal meeting**:
the team alone, no contacts, no timeline entries, no external minutes; `meetings_deal_with_company`
in `drizzle/0134_internal_meetings.sql`, NOT VALID like the CD-213 check it replaces), the organizer and the status (`planned`,
`held`, `cancelled`, with `held_at`, `cancelled_at` and `cancel_reason`). `meeting_participants` has one row per member
(`internal`, `user_id`) or contact (`external`, `contact_id`), with the person's name (and the
contact's email) saved on the row. RLS, the foreign keys that null one column, the triggers and
the live-update hints are in `drizzle/0029_meetings_rls.sql`; the deal rules (CD-213) in
`drizzle/0037_meeting_deal_required.sql`.

- **Times** are stored as instants and shown in the workspace time zone. Timeline entries format
  them with `shared/time/zoned-time.ts` ("Tue 10 Nov 2026, 10:00–11:00", both days when a meeting
  crosses midnight), daylight saving included.
- **API** (`/api/crm/meetings`, any member): `GET ?from=&to=` returns the meetings overlapping
  `[from, to)` (a meeting crossing midnight is on both days), with `userId` (organizer or
  internal participant), `companyId`, `dealId`, `contactId` (external participant), `type` and
  `status` (comma lists), `notClosed=1`, `missingMinutes=1` (held without a summary in the
  internal minutes, CD-132), `ids=` (≤ 200, for live updates), `sort=asc|desc` by start, `limit` (≤ 1000, default
  500) and `offset`: `{ meetings, more }`. Without a period it needs one of companyId, dealId,
  contactId or ids. `GET/POST/PATCH /:id`, `POST /:id/held | cancel ({ reason? }) | undo-held |
  restore`, and `DELETE /:id` (owners and admins). A meeting comes with its company and deal
  names, the deal's owner, the organizer's name ("Organizer left" when null), its participants
  (`deleted` when the contact was deleted or the member left), `notClosed`, the internal minutes'
  status and version (`internalMinutes`, `minutesUpdatedAt`, CD-132), and the external minutes'
  delivery (`externalDelivery`, `sendsUpdatedAt`, CD-133).
- **Rules** (`meeting-rules.ts`, pure and unit-tested): owners, admins, the organizer and the
  internal participants change a meeting (403 otherwise); only owners and admins change its
  organizer on a PATCH (403 for members, spec 5.3; CD-211; the Edit dialog disables the field for
  them), while anyone creating a meeting may name another member as organizer; held only from the start time on and
  only when planned; cancel only when planned; "Undo held" (held → planned) and "Restore"
  (cancelled → planned); a cancelled meeting is read-only (409) until restored, a held one can be
  corrected. "Not closed" = planned and ended more than 24 hours ago.
- **Validation** (400): title 1–200, location ≤ 300, agenda ≤ 5,000 characters, end after start
  (also when a PATCH sends only one of them), an existing company, a deal of that company
  (required: "Pick a deal" without one; a PATCH can change it but never to null, and one that
  moves the meeting to another company must name a deal of that company too),
  organizer and internal participants who are members of the workspace, existing contacts.
  Duplicate people are dropped; the organizer is always an internal participant (the service
  adds them). `internalUserIds` / `externalContactIds` in a PATCH replace the sets; rows of
  deleted contacts and former members are kept.
- **Deal required** (CD-213): the check `meetings_deal_required` (`deal_id is not null`) is added
  `NOT VALID`, so it holds for every new and changed row while meetings saved without a deal
  before (staging) stay readable: they show "No deal", the Edit dialog asks for one, and any change
  to such a row (an edit, held, cancel) is refused until it has one (400 "Pick a deal", also from
  `mapDbError`). Code that reads meetings stays null-safe for them (left joins to deals, visit
  counting credits their organizer, the member-removed job leaves them alone).
- **UI**: the meeting form (dialog and the deal's Composer) requires the deal: the company's
  deals, open ones first (won and lost ones can be picked too), picked for you when the company
  has exactly one open deal. A company without deals shows "This company has no deals yet" with
  **+ New deal**: the New deal dialog for that company (`s.newLeadForMeeting`, above the meeting
  dialog, company fixed); creating it stays on the meeting, which picks the new deal
  (`s.newLeadMade`). Every entry point (calendar, "+" menu and command palette, company and contact
  cards, Composer, "Schedule visit") uses this form.
- **Deal timeline**, in the same transaction: creating writes "Meeting
  scheduled · <title>" (MT) with the time and place, marking as held "Meeting held · <title>" at
  the meeting's start and moves the deal's last contact there (never back in time,
  `ActivitiesService.record`), cancelling "Meeting cancelled · <title>" with the reason, restoring
  "Meeting restored · <title>" with the time (CD-222). Scheduling doesn't count as contact.
- **Related records**: a company with meetings can't be deleted (409, like deals; "Remove sample
  data" keeps a sample company that has meetings). Neither can a deal with meetings (CD-213): 409
  "<deal> has N meetings. Delete them or move them to another deal first." from `DealsService`,
  backed by the foreign key `meetings_deal_fk` (NO ACTION; `mapDbError` turns a racing violation
  into a 409 too), and "Remove sample data" keeps a sample deal that has meetings, with its
  company and primary contact (`kept.deal`). Deleting a contact keeps their row on the meeting with the
  saved name (`ON DELETE SET NULL (contact_id)`). For upcoming meetings see "Participants" below.
- **Conflicts and history**: `updated_at` is the If-Match version (`crm_touch_version`) and PATCH
  checks field-level conflicts as deals do. `record_changes` gets `entity_type = 'meeting'`: the
  fields (`title`, `type`, `startsAt`, `endsAt`, `location`, `agenda`, `companyId`, `dealId`,
  `organizerUserId`, `status`, `cancelReason`) and `participant_added` / `participant_removed`
  (field `participants`, the person's name as `label`; the people a meeting is created with are
  part of its `created` row). `GET /api/crm/history?entityType=meeting` names the company, deal
  and organizer. A change of people alone also moves the meeting's version.
- **Live updates**: both tables send `crm_changes` hints of type `meeting`; participant rows report
  their meeting's id (`crm_notify_changes` takes the id column as an optional second argument).
- **Daily digest**: see "Daily digest" above (meetings today, not closed, and a planned meeting
  ahead counts as a next step).

### Participants and meeting emails (CD-131)

- **Who**: members (internal; the organizer always, and can't be removed) and contacts (external).
  People can be added and removed while a meeting is planned or held, not while cancelled. A
  meeting is on the calendar of everyone internal (`userId` filter) and on the contact page of
  everyone external (`contactId`).
- **Emails go to internal participants only** (decision on CD-131: customers get no invitations;
  the external minutes, CD-133, are the only email to them). `MeetingsService` queues
  `crm.meeting-invite` `{ tenantId, meetingId, userIds: [one member], actorUserId, kind }` in the
  same transaction, never for the person making the change:
  - `added`: members someone else adds to a planned meeting (on create: everyone but the creator;
    on PATCH: the newly added ones). Subject "You were added to a meeting: <title>".
  - `updated`: a planned meeting's start, end or location changed (other fields send nothing), and
    Restore; to the internal participants not just added. "Meeting changed: <title>".
  - `cancelled`: Cancel, to all internal participants. "Meeting cancelled: <title>".
  `meetings.ics_sequence` goes up with every `updated` and `cancelled`, in the same update.
- **The worker** (`meetings/meeting-jobs.ts`, `CrmWorkerModule`) reads everything again when it
  sends: an `added`/`updated` email goes only while the meeting is planned, `cancelled` only while
  it is cancelled; the member must still be on the meeting, in the workspace, have an email and
  "Meeting invitations" on (`memberships.notify_meeting_invites`), and must not be the organizer:
  as in Google Calendar, the meeting is the organizer's own and they get no invitation, update or
  cancellation (CD-376; their reminders tell them about it). One job per member, so a retry
  never emails the others twice. Body: date and time in the workspace time zone, location,
  company, deal, organizer and a link to `APP_URL/meetings/<id>`.
- **The .ics** (`meetings/meeting-invite.ts`, pure and unit-tested): `meeting.ics` with content type
  `text/calendar; charset=utf-8; method=REQUEST|CANCEL`; one VEVENT with `UID:meeting-<id>@pultly.com`,
  `SEQUENCE` = `ics_sequence`, DTSTART/DTEND/DTSTAMP in UTC, SUMMARY, LOCATION, DESCRIPTION
  (company, deal, link), URL, ORGANIZER (the organizer's name with the `MAIL_FROM` address) and the
  recipient as ATTENDEE (`RSVP=FALSE`), and one VALARM with `TRIGGER:-PT1H` (CD-376; the
  person's own email reminders are separate); a cancellation is `METHOD:CANCEL` + `STATUS:CANCELLED`, without the alarm.
  Text is escaped and lines folded at 75 octets (RFC 5545), so Google Calendar and Outlook take it.
- **Deleting a contact** removes their rows from planned meetings that start in the future, in the
  contact's delete transaction; held, past and cancelled meetings keep them as "<name> (deleted)".
- **A member leaving** (removed, or leaving themselves): `TeamService.removeMember` queues
  `identity.member-removed` `{ tenantId, userId }`; the CRM worker takes them off planned meetings
  that start in the future and sets `organizer_user_id = null` where they organized one ("Organizer
  left"). Past meetings keep them (`deleted: true`, shown as "(former member)"). Nothing happens if
  they rejoined before the job ran. Owners and admins see **Pick new organizer** on the meeting page
  (a PATCH of `organizerUserId`; the new organizer gets the default reminders, no email).

### Meeting reminders (CD-376)

As in Google Calendar, each person on a meeting (the organizer and each internal participant) has
their own email reminders: a number of minutes, hours or days before the start, at most 5, at most
4 weeks before, no two at the same time. Nobody sees anyone else's.

- **`meeting_reminders`** (RLS in `drizzle/0128`): one row per reminder, `meeting_id` (composite
  FK, cascade), `user_id`, `minutes_before` (unique per meeting and person) and `unit` (how it was
  entered: 60 minutes or 1 hour), and `sent_for`: the start it was sent for. 0128 also gave the
  people on planned meetings still to come their defaults, marked sent where the time had passed.
- **Defaults**: someone added to a meeting (`syncParticipants`: on create, a new participant or a
  new organizer) gets 1 hour before, and 1 day before too for a customer visit (`visit`). Someone
  taken off it, or leaving the workspace (`identity.member-removed`), loses their reminders of it.
- **API**: `ApiMeeting.myReminders` is the caller's own list; `PUT /crm/meetings/:id/reminders`
  `{ reminders: [{ amount, unit }] }` replaces it (403 for anyone not on the meeting, owners and
  admins too; 409 unless planned; 400 for more than 5, over 4 weeks or two at the same time). A
  reminder that stays keeps its `sent_for`.
- **Never late**: a reminder whose time has already passed when it is saved (added, defaulted, or
  the meeting moved or was restored) gets `sent_for` = the start, so it never goes out
  (`meetings/reminder-rows.ts`).
- **Sending**: `crm.meeting-reminders-tick` every minute runs `MeetingReminderTick.queueDue` per
  workspace: one UPDATE … FROM meetings sets `sent_for` = the start on the reminders of planned
  meetings starting after now − 2 minutes whose time has come and whose `sent_for` is another
  start, while their owner is still on the meeting and a member, and queues `crm.meeting-reminder`
  `{ tenantId, reminderId, startsAt }` for each in the same transaction, so each goes out once per
  start. A moved meeting has a new start, so its reminders go again. The job sends the email only
  if the meeting is still planned at that start and the owner still on it and in the workspace.
  The email (`meetings/meeting-reminders.ts`, unit-tested) has the start in the subject ("Reminder:
  <title> @ Tue 10 Nov 2026, 10:00"), the time in the workspace time zone, the location (with a
  map or join link), the agenda and a link to the meeting. There is no Settings switch for it.
- **Dev trigger**: `POST /api/dev/meetings/reminders-tick` `{ now? }` runs the tick for the
  caller's workspace (AUTH_MODE=dev; the integration tests use it).
- **Screen**: **My reminders** under the agenda on the meeting page, for the people on a planned
  meeting: a number and a unit per row, remove, and **+ Add reminder** up to 5; each change is saved
  (a typed number after a pause). Rows stay where they are on screen when one changes; the API lists
  them earliest first, which is the order after a reload.

## Deal page (CD-83, glass redesign CD-536)

The Opportunity page (`/deals/:id`, `screens/lead/LeadScreen.tsx`, board C-Opportunity). Its texts
and small rules are pure in `store/opportunityPage.ts` (unit-tested in `frontend/test/opportunity-page.test.ts`).

- **Header:** breadcrumb Pipeline / company / opportunity; the name as the title (an input that saves
  as you type and can't be cleared, CD-477); the meta line (company link, its status tag, "funnel,
  value", Qualified). **Mark as lost** opens the glass dialog in `modals/Modals.tsx` (a reason from
  `LOST_REASONS`, required, and a note); its toast "Marked as lost." has Undo, which reopens it.
  **Mark as won** goes through `movePlanFor` like a Pipeline drop: refused with what blocks, or the
  "Mark … as won?" sheet at a value of 0. Closed, the buttons give way to "Won today" / "Lost on 3 Nov"
  (`closedText`), the project action (Create or Open project) once won, and **Reopen** for everyone:
  a lost one reopens where it was lost (`reopenLead`), a won one moves back to the last stage before
  Won and its project stays. ⋯ has Delete opportunity (owners and admins) with the glass confirm.
- **Stage bar card:** chevrons (past light green, current green, Won lime once won). A later stage
  runs `movePlanFor`; a refusal says `Can't move forward: …` with `moveBlockers` (the route to Won,
  no skipping a gated stage, then the gate of the stage it leaves, CD-363 and CD-535). An earlier
  stage moves back with Undo. Under it: "[owner] owns [stage]", target and days in the stage, the
  late tag, Remind the owner, and the amber **Locked** line with the blockers for the next stage.
- **Tabs** (`RecordTabs`, counts on To-do, Products, Documents and Meetings; `?tab=docs` opens
  Documents). **To-do** (`screens/lead/TodoTab.tsx`): the current stage's card (playbook to-dos with a
  round tick and their details: script, outcome, what happened, Skip with reason; off-playbook ones
  named in place; tasks from "New task"; the "Documentation complete" gate row; an add row that
  creates a named off-playbook to-do), then "Left open in earlier stages" (ticked one by one; Dismiss
  all and Complete all are a follow-up). **Meetings** lists the opportunity's meetings (`MeetingRow`)
  with Schedule a meeting (the New meeting page with it picked). **Qualification**
  (`screens/lead/Discovery.tsx`, CD-557): one card of rows, the name and hint on the left and the
  control on the right: the Qualified switch (who and when, or what it is for), Sponsor and Power
  sponsor (glass pickers of the company's contacts, `sponsorContacts` in `store/opportunityTabs.ts`:
  searchable, "-" clears one, "No contacts at <company> yet." instead of an empty list, and New
  contact at the bottom, which opens the shared New contact dialog with `contactSponsor` set: the
  contact joins the opportunity and becomes that sponsor, "Contact created and set as Sponsor."), Pain and Solution, "To be
  qualified" as pills and Other. Each saves as it is typed or picked and says so ("Pain saved.",
  `QUALIFICATION_SAVED` in `store/opportunityTabs.ts`); the switch says "Marked Qualified. Added to
  the activity." **Products** (`screens/lead/DealProducts.tsx`, CD-557): the products table (Product,
  Qty, Price, Discount, Amount excl. VAT, Billing, ×) with Qty and Price edited in place (saved on
  Enter or blur; text is refused with the board's "Quantity must be a number." / "Price must be a
  number, for example 1800 or 1800.50.", so is a total the opportunity can't hold, each cell keeps
  its own message, and Escape puts the saved value back), × removes a line with Undo, "Add product"
  opens the products dialog (`modals/DealProductsDialog.tsx`, glass since CD-557: the wide glass
  `Modal`, glass dropdowns for currency, tax mode and product, the glass calendar for billing dates,
  segmented %/currency and billing cycles, `BillingFields glass`; no native selects or date inputs;
  closing with changes asks first; an empty catalog says so and links to Products), then the installments
  (with a warning when an edit made them stop adding up) and the totals. A line's amount is before
  the discount on the whole opportunity; with one, "Products excl. VAT" and "Opportunity discount"
  come first. Then Amount excl. VAT, a VAT row per rate (`vatRows`: tax is set per line; none with
  No tax) and Total contract value (incl. VAT). The API only takes the whole
  set of lines (`PUT /crm/deals/:id/products`), so `editDealLines` in the store builds it from what
  is saved now with the one change, and queues the saves per opportunity (`lineSaveQueue` in
  `store/opportunityTabs.ts`): a queued edit starts from the lines the previous queued save returned,
  since the store's snapshot only catches up on the next render. That copy lives only while saves are
  queued, so a dialog save or a refresh with someone else's change is never overwritten by an older
  one. The API recalculates the value, which the Summary shows. **Documents**
  (`screens/lead/DealDocuments.tsx`, CD-558): one card: a row per document (its file type, name,
  "Generated from [template]" or "Imported", who and when, its type as a tag, its state only while
  generating or failed, Download, × for its maker, owners and admins,
  after a confirm), then "Add documents" with a Generate / Import switch (before there is a
  proposal its hint says to start with it; after, supporting documents only), then the Proposal row
  (`ProposalActions`): its approval status, what happens next, and Request approval,
  Approve / Decline, Revoke approval (after a glass confirm) and Send proposal. Today's Review link
  (`?tab=docs`) opens this tab. **Notes** (`screens/lead/NotesTab.tsx`, CD-558): a field "Write a
  note for the team" with Save note (off while it is empty), then the notes, newest first, each
  with who and when; its writer, owners and admins change it in place or delete it after a confirm.
  `PATCH` / `DELETE /crm/deals/:id/activities/:activityId` (`ActivitiesService.updateNote` /
  `removeNote`) take notes only: channel NT and the title "Note" (`isNote` on the page); the
  system's own entries on the note channel (Marked as lost, Reopened, Document generated, …) are a
  400. Only the writer or an admin (403 otherwise); another workspace's note is a 404; someone
  else's note changed or deleted leaves an audit row (`deal_note.updated` / `deal_note.deleted`). The Composer is gone: the board's Notes tab
  is notes only. **Activity** (`screens/lead/History.tsx`, rows from `store/dealHistory.ts`,
  CD-558): one timeline of the opportunity's activity and its field changes (the page's
  `useRecordChanges('deal')`), newest first, each "who what" with when, as the Company page's
  History merges them. Field changes the timeline already says in its own words (the creation, a
  stage move, Marked as lost, Marked Qualified) and those that aren't a sentence (discounts, installments) are
  left out. The deals history trigger records every qualification column (migration 0116); the
  sale type (0125) isn't in it, so its changes don't show.
- **Right column** (`screens/lead/OpportunitySide.tsx`): Summary (Opportunity owner, Company owner,
  Value with the Products dialog link, Sale type with no default, Closing date, Funnel, Source,
  Projects, Created from the record history, custom fields), Contacts (title and role, the
  Sponsor or Power sponsor tag from Qualification, Add from the contact directory or New contact, ×
  to take one off) and Company (the company linked to its page with its status tag, Change to move
  the opportunity to another company, and its Industry, HQ and Team size, saved on the company).

## Meetings: screens (CD-130)

- **Store** (`store/meetings.ts`, `store/useMeetings.ts`): meetings aren't part of the workspace
  load. Screens ask for a query (`useMeetingList`: a date range plus filters, or a company, deal or
  contact) and the store keeps every meeting read in `s.meetings` (by id) and each query's ids in
  `s.meetingLists` (by query key). Saves put the API's answer in the cache and fix every loaded list
  with `matchesQuery` (the same filters as the API), so all views update at once. A `meeting` live
  hint re-reads those ids (`?ids=`); one without ids re-runs the lists on screen. Writes that touch
  a deal's timeline re-read the deal and its timeline (this tab gets no hint for its own change).
  The planned meetings of the coming year stay loaded, so "No next step" knows that a deal with
  an upcoming planned meeting has one (`needsNextStep`).
- **Times** are shown and entered in the workspace time zone (`store/time.ts`: `zonedToInstant`,
  `instantToZoned`, day/week/month ranges via Intl, DST-safe; weeks run Monday to Sunday).
- **Calendar** (`/calendar`, "Meetings", `screens/Calendar.tsx` + `screens/calendar/*`, glass since
  CD-540, board C-Meetings): the **week** on a glass card (`calendar/TimeGrid.tsx`): a 56 px time
  column and Monday to Friday, Saturday or Sunday only when a meeting falls on them; 8:00 to 18:00,
  grown to the whole hours of a meeting outside them (`hourSpan`, `workDays` in
  `store/meetingWeek.ts`, unit-tested); 60 px an hour; a client meeting is green with white text, an
  internal one light blue (`meetingKind`); the title and "[where], [who]" (`whereWho`: the location
  or the kind, then the team's first names); overlapping meetings side by side; the red "now" line
  with a dot in today's column; "No meetings this week." over an empty grid. One toolbar row: the
  week switcher (previous, **This week**, highlighted while on it, next), the filter row (People
  and Type pinned: People is the organizer and the team, Type is With a client or Internal; "+
  Filter" adds Meeting type, Status and the rest; cancelled meetings stay off unless Status asks;
  remembered per person as `meetings-week`), the legend and New meeting. The week lives in the URL
  (`date`); moving between weeks keeps the filters. Pressing an empty slot and dragging draws a
  draft block in 15-minute steps (a click makes an hour from the half hour), and the New meeting
  form opens **beside it** in a glass sheet (`components/AnchoredSheet.tsx`, nothing dimmed, as in
  Google Calendar and the pre-redesign calendar of CD-212; Aleksandar, 5 Dec). The draft owns the
  times: dragging the block or its lower edge changes the sheet's Date, Start and End, and a time or
  date picked in the sheet moves the block (a date in another week moves the week); the block shows
  the title and the kind's colour. Escape or a press outside closes it (asking first when something
  was typed); that press does nothing else. New meeting in the toolbar, and a slot on a phone, open
  the dialog over the page. Planned meetings the user may edit can be dragged to another time
  or day and resized by their lower edge (15-minute steps, saved with If-Match; put back with the
  reason when refused; a click on the edge does nothing); a click on a block opens the meeting. On
  phones the week is a list of days (`calendar/DayList.tsx`) and dragging is off. Day and Month
  views are gone (CD-540). The **Table** stays for links (`view=table`, `from`/`to`, a glass
  `DateRangePicker`, "Back to the week"; start, meeting, company, organizer, kind, status,
  internal and external minutes; sort by start; Not closed and missing-minutes toggles; 500 rows at
  a time with "Load more", CD-211). A link's filters (`user`, `type`, `status`, `company`) go into
  the row for that visit; `deal`, `contact`, `notClosed`, `missingMinutes` stay URL chips.
  `?new=1&companyId=…&dealId=…&contactId=…&type=…&organizer=…&start=…` opens the prefilled dialog.
  **`ids=`** (CD-211) shows exactly those meetings (≤ 200) in the Table, whatever the other filters,
  with the removable chip "N meetings from report": every count on a plan page and in Reports links
  this way (`visitsInCalendar` in `store/visitPlans.ts`). Over 200 meetings the link falls back to
  the closest filters plus `report=N`, and the chip says so.
- **New meeting dialog** (CD-540, `modals/NewMeetingDialog.tsx`): every "New meeting"
  (`meetings.openDialog(seed)`, rendered by `modals/MeetingDialog.tsx`; a seed with an `id` opens
  that meeting instead) is a glass dialog over the page it was opened from: Title, **With a client
  or Internal**, Company (searchable) and Opportunity (with "New opportunity" when the company has
  none; a client meeting only), Date (glass calendar, dd.mm.yyyy), Start and End (typed, as 09:30, 9.30 or 930, or picked from quarter-hour glass
  lists; the end's shows each length), Meeting type, Location and Participants (the organizer, Add
  people over the team and the company's contacts, "New contact at …" with a small form, "Invite a
  colleague" while alone in the workspace). Rules as before (spec 4.2, CD-213, CD-221): title
  "Meeting with <company>" and the HQ for a visit until typed, the company's only open deal, picking
  a deal invites its primary contact, the default start (B8, B9), moving the start keeps the length
  (B7), a Customer visit without anyone from the customer warns once, colleagues' overlapping
  meetings are shown. Saving shows "Meeting created" and stays on the page. Escape closes an open
  list first; with something typed, closing asks. `/meetings/new` (old links) opens the dialog over
  the Calendar. The Opportunity page's Schedule a meeting (CD-536) opens this
  dialog with the opportunity picked.
- **Dates, times and people** (`components/MeetingPickers.tsx`, shared by the New meeting dialog
  and the meeting page's Edit and Participants): meetings never use the browser's date and time
  inputs (12-hour on some systems). The date is the glass `DateRangePicker` (dd.mm.yyyy).
  `TimePick` is 24-hour, typed ("09:30", "9.30", "930") or picked from a quarter-hour list (the
  end's shows each length and "next day"); a typed End is on the start's day, and one before the
  Start says "End must be after Start." at once. `CompanyPick` searches companies by name or
  company ID. `Participants` is Add people over the workspace's members and the meeting company's
  contacts (`useCompanyContacts` in `screens/meeting/Guests.tsx`), "New contact at …" with a small
  form that creates a contact of the company (the store's `createContact`) and adds them, and,
  while the workspace has one member, **Invite a colleague** (Settings → Team with the Invite
  dialog, `/settings/team?invite=1`).
- **Meeting page** (`/meetings/:id`, `screens/Meeting.tsx`, glass since CD-541, boards C-Meeting and
  C-Meeting-Sent): the breadcrumb, the title with the status tag (Held, Planned, Not closed,
  Cancelled; `meetingTagOf` in `store/meetingPage.ts`), the meta line ("Wed 28 Oct, 10:00 to 11:00,
  Teams", then the company and the opportunity as links) and the actions: Mark as held (enabled
  once the start has passed), Cancel meeting (glass dialog, optional reason), Undo held (not after
  minutes were sent), Restore, and ⋯ Delete for owners and admins (glass confirm). Tabs (`?tab=`):
  Details, Internal minutes, External minutes, Send history and History (`ChangeHistory`, entity
  `meeting`); a tab once opened stays mounted and hidden, so switching never drops an edit. On the
  right of every tab (`meeting/MeetingAside.tsx`): Participants ("Organizer", "Your team" or
  "[company], [role]"; Add people and remove for those who may change it, through
  `components/MeetingPickers.tsx`, shared with the New meeting dialog) and Reminders, a switch for
  the caller's own reminders of a planned meeting they are on (on: 24 h and 1 h before; it says
  so when someone set others, CD-376). **Details** (`meeting/MeetingDetailsCard.tsx`): read-only
  rows (When, Type "Customer visit, with a client", Location with Open in Maps or Join, Company,
  Opportunity, Organizer, Minutes language); Edit turns them into inputs with Save and Cancel
  (title, date and quarter-hour times, With a client or Internal and the kind, location, company
  and opportunity, organizer for owners and admins, the minutes language); Save sends what changed
  with If-Match. Read-only for people who can't change the meeting and while it is cancelled. Who
  may change a meeting: `canEditMeeting` (owners, admins, organizer, internal participants).
  Former members show as "<name> (former member)", deleted contacts as "<name> (deleted)";
  without an organizer it says "Organizer left", and owners and admins pick a new one under Edit.
- **Minutes on the page** (CD-541): Internal minutes is a glass card with Summary and Agreements
  (the rich text field: bold, italic, underline, list, link; saved as you type) and a Next steps
  card: the step, its owner (the team, or one of the meeting's client participants:
  `ownerContactId` in the step's JSON, CD-541), a dd.mm.yyyy due date, the round green tick that
  saves it as a task on the opportunity ("Task saved", toast "Saved as a task on [opportunity]. It
  shows on Today.") and x. External minutes: English or Srpski (`meeting_minutes.language`, null =
  the workspace's customer email language; the email's fixed text and the PDF follow it, and a text
  nobody changed since the template is filled in again), To and Cc chips, subject, body, the next
  steps the email adds, the PDF's name, Download PDF and Send minutes (a glass preview of the exact
  email, then "Minutes sent to N people, with the PDF." and the Send history tab). An internal
  meeting has no External minutes tab, and has a Send history tab only when minutes went out before
  it was made internal (`externalDelivery` isn't `not_sent`). **Send history** (`meeting/SendHistory.tsx`): one card per
  send, newest first: when, Version N, Latest, how many emails went out ("2 emails sent", the
  addresses the mail server accepted; "Sending" until the worker sent it; `sentCountText`), "By
  [who], [language], to N people" (To and Cc, as the toast and External minutes count them), the PDF's name and size (`meeting_minutes_sends.pdf_bytes`),
  Download PDF, the names of the people it went to and "Show the email" with the exact subject and
  body. Aleksandar's decision (28 Nov, on CD-541): the SMTP tool reports a count, so there is no
  per-person delivery status and no Retry on the screen (the API's retry endpoint stays).
- **Elsewhere**: a Meetings card on company, contact (as external participant) and deal pages
  (`components/MeetingsCard.tsx`: next three, "Show all" → Table filtered to the record from
  2000-01-01 to five years ahead, "+ Meeting" prefilled; on a company "Visits this month" and
  "Visits this quarter" when the current month's or fiscal quarter's plans include it), "Meetings today" on Today, Calendar in the sidebar (after Today; under
  "More" on phones), "Meeting" (M) in the "+" menu and the command palette. Type colors are CSS
  variables in the CD-130 block of `styles/global.css`.

## Meeting minutes (CD-132)

`meeting_minutes` (crm module, `modules/crm/meetings/meeting-minutes.service.ts`) has at most one
row per meeting (`unique (tenant_id, meeting_id)`, cascades with the meeting), created by the first
save. The internal part: `summary` (≤ 10,000 characters), `agreements` (≤ 5,000) and `next_steps`
(jsonb, ≤ 50 items `{ id, text ≤ 500, ownerUserId | null, dueDate | null, taskId | null }`). The
external part (`external_subject`, `external_body` ≤ 10,000, `external_prefilled_at`) belongs to
CD-133 and is a separate text. RLS, the version trigger, the history trigger and the live-update
hints are in `drizzle/0034_meeting_minutes_rls.sql`.

- **API** (`/api/crm/meetings/:id/minutes`): `GET internal` (any member) →
  `{ summary, agreements, nextSteps, updatedAt, updatedByName }`, empty strings and no steps
  before anyone wrote them. `PUT internal` saves the parts sent (partial; blank text is stored as
  empty, other text as written). `nextSteps` replaces the list; each step keeps the `taskId` the
  server has for its id (the browser can't set or clear it, `mergeNextSteps`). Step owners set
  anew must be members (owners who left since may stay). `POST next-steps/:stepId/task` makes the
  step a deal task: `DealTasksService.insertExtra` in the same transaction, i.e. a "New task" task
  (off-playbook, `blocks_advance` false, "Task added" on the timeline) in the deal's current
  stage, channel `MT`, title = the step's text (cut to 200), assignee = the step's owner or the
  caller, due date = the step's (or none). It answers `{ minutes, task }`; 409 for an old meeting
  without a deal (CD-213) or when the step's task still exists (a deleted task can be made again), 400 for an empty step.
- **Who and when**: the same people who may change the meeting write the minutes and create tasks
  (`MeetingsService.lockForChange(…, 'edit')`: organizer, internal participants, admins, owners;
  403 otherwise), while it is planned (preparation) or held; a cancelled meeting's minutes are
  read-only (409). Every member reads them.
- **Recorded / Missing**: a meeting's `internalMinutes` is `recorded` when the summary is not blank.
  `GET /meetings?missingMinutes=1` = held and not recorded. `minutesUpdatedAt` on the meeting is
  the minutes' version.
- **Conflicts and history**: `updated_at` is the If-Match version (`crm_touch_version`). Before the
  first save the browser sends the epoch, so a first save someone else made meanwhile conflicts.
  The trigger writes `record_changes` rows on the **meeting** (`entity_type = 'meeting'`, the
  meeting's id, fields `summary`, `agreements`, `nextSteps`; the first save counts as a change
  from empty), so the meeting's History tab shows them and `RecordHistoryService.assertNoConflict`
  checks them like meeting fields (lists compare by value). Two people saving the same part:
  the usual 409 conflict message. Only real changes are written (CD-222): the service drops parts
  equal to what is stored (next steps as their canonical JSON) and a save that changes nothing
  keeps the version; the trigger compares next steps by id, trimmed text, owner and due date
  (`crm_minutes_steps`, `drizzle/0044_minutes_history_real_changes.sql`), so linking a task to a
  step (its ✓) is no history row. The History tab shows the steps' text and due dates.
- **Past due dates** (CD-222): the ✓ of a step whose due date is before today (workspace
  zone) asks "This date is in the past" first (the app's own dialog); the API accepts it either way.
- **Live updates**: minutes rows send `crm_changes` hints of type `meeting` with the meeting's id;
  the browser re-reads the meeting, and an open minutes tab reads the minutes again when the
  meeting's `minutesUpdatedAt` moved.
- **Never in a customer email** (spec 6.2, AC 2): the internal minutes are read only by this
  service and the digest (which lists meetings, not their text). The external minutes email
  (CD-133) must be built from the external fields (`external_subject`, `external_body`) and the
  meeting's facts only, never from `summary` or `agreements`; "Copy from internal minutes" copies
  text into the external body in the browser, explicitly. The one exception is the next steps
  (CD-374), which the email adds after the text (see "External minutes").
  CD-133 adds the test on its email builder that proves it.
- **Digest**: "Minutes missing" (see "Daily digest").
- **Screen** (`screens/meeting/InternalMinutes.tsx`, store `meetings.loadMinutes / saveMinutes /
  createStepTask`, `s.meetingMinutes` by meeting id): Summary and Agreements are textareas with a
  small toolbar (Bold, Bullet list, Link) that inserts the Markdown subset; out of the editor (and
  read-only) they show formatted through `RichText`. Next steps are a table (Next step, Owner,
  Due date; stacked rows on narrower screens). Next to the remove ✕, a green
  ✓ saves the step as a task on the opportunity, and so on Today, without leaving the meeting
  (`POST next-steps/:stepId/task`); once saved, the ✓ is gone. No ✓ on an old meeting without a
  deal (CD-213). Changes save after a 0.7 s pause (and on blur or leaving), one save at a time,
  each based on the version the previous one returned; "Saving…" / "Saved" next to the heading.
  A conflict shows the API's message and replaces the editor with the minutes read again.
  Read-only for people who can't change the meeting and for cancelled meetings.

### External minutes (CD-133)

A separate text for the customer (`meeting_minutes.external_subject`, `external_body` ≤ 10,000,
with its own version `external_updated_at` / `external_updated_by_user_id`), sent by email.
`meeting_minutes_sends` keeps every send (an exact copy of subject, body and the chrome language,
the sender's name and email); `meeting_minutes_recipients` one row per person (`to`: a contact,
`cc`: a member; name and address used; `status` queued → sent | failed with `error`, `sent_at`).
The foreign key has no cascade: deleting a meeting (owners and admins) deletes its sends first, in the
service, and their PDFs after the commit; while a send is still queued the delete is refused (409,
CD-518). RLS, the contact foreign key
(`ON DELETE SET NULL (contact_id)`) and the live-update hints (type `meeting`, the meeting's id,
on every send and every status change) are in `drizzle/0036_meeting_minutes_sends_rls.sql`.
Service `meetings/external-minutes.service.ts`, email builder `meetings/minutes-email.ts`.

- **API** (`/api/crm/meetings/:id/minutes`): `GET external` →
  `{ subject, body, prefilled, updatedAt, updatedByName, language, lastSend, changedSinceLastSend,
  meetingChanged, nextSteps, nextStepsText }`.
  The first read by someone who may change the meeting once it is held (`external_prefilled_at`
  null; CD-211) fills in the template (spec 7.1: title, date
  and time, location, both sides' participants and the agreements; subject "Minutes: <title>,
  <date>"; in the customer email language)
  and remembers it, with what it was made from (`external_prefill`: the meeting's start and end,
  the subject and body of the template from the meeting alone, and the text it filled in); after
  that nothing is copied automatically. **When the meeting changes** (CD-222; `prefillCheck` in
  `minutes-email.ts`): a later read by an editor compares the template of the meeting as it is now
  with the one stored. A text nobody changed since and never sent is filled in again (a text from
  before `external_prefill` existed, too, while nobody saved it); otherwise it stays and
  `meetingChanged` is `'time'` (it moved) or `'details'` (title, place, people), and the tab shows
  "The meeting time changed since this text was written" with **Update from meeting**
  (`POST external/update-from-meeting`): the meeting lines at the top are replaced and the rest
  kept, or the whole template comes back when those lines were edited; a subject someone changed stays. A read-only viewer, or a read
  before the meeting is held, gets the text as it is (empty, `prefilled: false`) and fixes nothing;
  the open tab reads it again when the meeting's status changes. `PUT external { subject?, body? }`
  (If-Match = `updatedAt`, the epoch before the first save; 409 when someone else changed a part
  sent here since). `POST external/copy-internal` returns `{ subject, body }` of the template from
  the internal minutes as they are now (nothing saved; the browser replaces the text after a
  confirmation). `POST preview` and `POST send` take `{ subject, body, toContactIds, ccUserIds }`
  (strict: unknown fields such as typed addresses are a 400); preview answers the exact email
  `{ from, replyTo, to, cc, subject, text, html }`, send answers 202 with the send. `GET sends`
  (newest first, with recipients) and `POST sends/:sendId/retry` (202; only the failed recipients
  are queued again; 409 when none failed).
- **Next steps** (CD-374): not part of the text. Preview and send add them after the body
  (`withNextSteps`): the internal minutes' next steps with text, as they are at that moment, one line each with the owner's display name and the due date ("- Send the offer (Ana
  Petrović, by 2 Nov 2026)"), under "Next steps" in the customer email language; no section when
  none is left. Owners are named only while they are members, and a display name that is an email
  address is left out, so no member's address reaches the customer. The send stores that full
  body, so its copy and Retry stay exact; text and steps together must fit the send's 10,000
  characters (`meeting_minutes_sends_length_ck`), else preview and send answer 400 ("The minutes
  and the next steps together are too long"). `GET external` returns them as `nextSteps` (`{ text,
  owner, dueDate }`, from `externalNextSteps`, which the PDF minutes of CD-378 are to reuse) and
  `nextStepsText` (the section); "Changed since last send" compares the body with them.
- **Rules**: writing, previewing, sending, retrying and "Update from meeting" take the people who may change the meeting
  (403); the text can be written while planned or held (a cancelled meeting is read-only, 409);
  sending only for a **held** meeting (409). `to` = external participants of this meeting whose
  contact has an email (400 otherwise, at least one), `cc` = members of the workspace (400). The
  sender needs an email (the Reply-To). Once anything was sent, **Undo held** and **DELETE** are
  409 (spec 4.3, 4.5); the text stays editable and can be sent again (each send is a new entry).
- **One transaction per send**: the send and its recipient rows (queued), the deal timeline's
  `EM` activity "Minutes sent · <title>" (recipients and subject in the detail) with the deal's
  last contact moved to now (skipped for an old meeting without a deal), and the job `crm.meeting-minutes-email`
  `{ tenantId, sendId }` (a mail job: retried with backoff).
- **The worker** (`MeetingJobs.sendMinutes`) sends **one email per send** to the recipients still
  queued: contacts in To, members in Cc, From `"<sender name>" <MAIL_FROM address>`, Reply-To the
  sender. `Mailer.send` reports the addresses the server refused (`{ rejected }`): those fail
  ("The mail server refused this address."), the others are sent. When the whole send fails, the
  recipients stay queued while pg-boss retries it and fail with the error on the last attempt.
  The API's retry queues only the failed ones, so the next email goes only to them (nobody gets it
  twice); the screens have no Retry (CD-541, 28 Nov).
  The log driver refuses `.invalid` addresses one by one (all refused = the send fails). In
  production without a provider (`notDelivered`) they fail with that reason.
- **Delivery on the meeting**: `externalDelivery` = the latest send's recipients: `failed` if any
  failed, `queued` while any is queued, else `sent`; `not_sent` without a send. `sendsUpdatedAt`
  moves with every status change. The calendar's Table shows `externalDelivery`.
- **The email** (`minutesEmail`, pure and unit-tested): the workspace name, a heading, the minutes
  rendered from the Markdown subset (every piece escaped, then bold, bullets and http(s) links;
  a plain-text version too), "Sent by <sender>, <workspace>.", a reply hint and a footer. The fixed
  text (and the PDF) is in the meeting's minutes language (`meeting_minutes.language`, CD-541), else
  `tenants.customer_email_language` (CD-208): English, or Serbian Latin ("Zapisnik sa
  sastanka", "Poslao/la: …", "Odgovorite na ovu poruku …"). Its input has no field for the internal
  minutes; the integration test writes a marker into the internal minutes and checks that it is in
  no part of the preview, the email or the send log.
- **Screen** (`screens/meeting/ExternalMinutes.tsx`, store `meetings.loadExternal / saveExternal /
  copyInternal / previewMinutes / sendMinutes / loadSends`; glass since CD-541): the
  English or Srpski switch (the meeting's minutes language; a text nobody changed since the template
  follows it, and text written below the template's lines keeps its place while those lines switch),
  To and Cc as recipient lists, subject, the body (the rich-text editor) with "Copy from internal
  minutes" on its label line (asks with the glass confirm before replacing text), autosave with
  "Saved", then **Next steps** as the email will add them (read-only, from `nextStepsText`). **To**
  starts with the external participants who have an email and **Cc** starts empty; every chip gets
  the email, its × takes the person off, and "+ Add" puts back a client participant (To; those
  without an email or deleted are listed with ", no email" / ", deleted" and can't be picked) or a
  member on the meeting (Cc). Only the listed chips are sent; an empty To keeps Send off with a
  reason. **Send minutes** opens the glass preview (from, reply-to, to, cc, subject, and the HTML in
  a sandboxed iframe); **Send minutes** there sends. Under the editor, the last send
  (`lastSendLine` in `store/meetingPage.ts`, from the count alone): "Minutes sent to N people on
  <date>, with the PDF.", "Sending the minutes." until the worker sent it, or "The minutes didn't go
  out on <date>." when the mail server took none; no names of who failed and no Retry (28 Nov);
  "Changed since last send" while the text differs from the last send. The meeting page hides Undo held once sent; the Send history tab lists every send.

## People: employees and org structure (milestone 13)

Who works in the company, how it is organised, and who may see and do what. The foundation for
every Workforce module (timesheets, time off, travel, lateness, planning). Backend: CD-140
(`backend/src/modules/people/`); screens, departments and teams (since CD-226 named levels and
units), managers, import and roles build on it (CD-137, CD-138, CD-139, CD-141, CD-142, CD-226). Spec: Linear "Functional spec: Employees and org
structure".

### Model

Tables in `shared/database/schema/people.ts`; RLS, the one-column `SET NULL` foreign keys, triggers
and the backfill in `drizzle/0039_people_rls.sql`.

- **`employees`**: a person who works for the company, with or without an app account. Work fields
  (first/last name, `full_name` generated, work email stored lower-case, employee number, job
  title, `unit_id` (CD-226; `department_id` and `team_id` before, unused since), `manager_id`, work
  phone and location), employment fields (start date,
  type `permanent|fixed_term|contractor|student`, weekly hours 1–60, timesheet required, attendance
  tracked, end date, `deactivated_at`, `leaving_reason`), `user_id` (the linked member, unique per
  workspace) and `first_linked_at`.
  - **Status** is derived: `inactive` when `deactivated_at` is set, `leaving` when an end date is
    set but not applied yet, else `active` (`statusOf`). "Active employee" in queries means
    `deactivated_at is null`.
  - **Account**: `linked` (`user_id`), `invited` (a pending invitation with `invitations.employee_id`),
    `none`.
  - **Shown** (CD-226): the app shows only `linked` and `invited` people, and people who left (the
    Admins' Inactive view). Other records (added or imported before CD-226, members who were
    removed) stay in the table but aren't listed and their card is 404 (`shownEmployee` in
    `employees.service.ts`; also left out when finding the top of the organisation).
  - `created_from_invite` (CD-226, `drizzle/0047_employee_created_from_invite.sql`): made by an
    invitation from Settings → Team (see linking below).
  - **Search**: `search_text` = accent-free lower case of name, job title and work email, kept by a
    trigger with `people_fold()`. Query with `search_text like '%' || people_fold(q) || '%'`, so
    "petrovic" finds "Petrović". `normalizeForSearch` (TS) has the same mapping for in-memory search.
- **`employee_personal`** (1:1, own table so lists never read it): date of birth, private email and
  phone, address (country shown as "Serbia" when empty), emergency contact, and the bank account:
  `iban_sealed` (SecretBox, purpose `employee-iban`, key from `APP_SECRET`), `iban_last4`,
  `iban_country`, `iban_masked` (`RS35 •••• 1379`), bank name, and the foreign currency account
  (`fx_same_as_iban`, `fx_iban_*` likewise, SWIFT/BIC, bank name and address). The plain IBAN is
  never stored. Losing `APP_SECRET` loses the IBANs.
- **`org_levels`** and **`org_units`** (CD-226): the named levels of the org structure and its
  units, see "Levels, units and reporting lines" below.
- **`departments`** and **`teams`** (CD-138): the structure before CD-226, moved into units by
  `drizzle/0049_org_units_rls.sql`. Kept for expand/contract (a rolled-back release reads them);
  nothing reads or writes them any more, a later migration drops them with
  `employees.department_id` and `team_id`.
- **`employee_roles`**: once `administration` and `payroll` (CD-142). Unused since CD-225 removed
  those roles: nothing reads or writes it (expand/contract; a later migration may drop it). Manager
  and Admin are derived, never stored.
- `invitations.employee_id` (the card an invitation was sent from), `tenants.employee_default_weekly_hours`
  (40), `employee_number_required` (off), `employee_self_edit_bank` (on) and **`ceo_employee_id`**
  (CD-225, `drizzle/0046_tenant_ceo.sql`: the CEO on the org chart's company node, an active
  employee, FK `(id, ceo_employee_id) → employees(tenant_id, id) ON DELETE SET NULL
  (ceo_employee_id)`; `PATCH` checks it is an active employee of the workspace, deactivating the
  CEO clears it), all in `GET/PATCH /api/workspace`; `memberships.notify_org_changes` (on) in
  `/api/profile`.
- **History**: `record_changes` with entity types `employee`, `org_unit` (CD-226), and `department`,
  `team` from before (`crm_record_changes`). Personal details and bank fields are rows of their employee
  (`people_record_personal_changes`): field names as in the API, IBANs only as the short mask.
  Linking is the `userId` field. Served only by `GET /api/people/history`; the CRM history endpoint
  rejects these types.
- **Versions**: one per card, `employees.updated_at` (If-Match). Saving personal details or the bank
  account touches the employee row.
- **Live updates** on `crm_changes`, ids only: `employee` (employees), `org_unit`, `org_level`
  (CD-226; `department` and `team` before), `employee_role` (ids are employee ids). The browser re-reads through the API, which applies the
  access rules.

### Every member is an employee (linking, spec 4.6)

`linking.ts`, called by identity through `modules/people/index.ts` inside its own transaction:

- **Creating a workspace**: the creator gets a record (`IdentityService.createTenant`).
- **Joining** (`TeamService.join`, only when the membership is new), first rule that applies:
  1. the invitation's `employee_id`, if that record is active and has no account;
  2. an active employee without an account whose work email is the member's sign-in email;
  3. a new record from the profile: `people_create_member_employee(tenant, user)` (SQL, the same
     function the migration's backfill used): display name split at the last space (one word = last
     name, first name = email's local part), work email = sign-in email unless taken, job title and
     phone from the profile, Permanent, weekly hours from the setting, no unit, manager or
     start date.
- **Removing a member** (or leaving): `unlinkMember` clears `user_id`; the employee stays Active
  with "No account" (not shown since CD-226). Deactivation is a separate step.
- The migration created a linked record for every existing membership.
- **Inviting** in Settings → Team (CD-226): `TeamService.invite` calls people's
  `createInvitedEmployee(tx, tenantId, email)` before `createInvitation`, and stores the id in
  `invitations.employee_id` (so rule 1 links it). An active record without an account that has the
  email as work email is reused; a record of a member or someone who left with that email gives
  null (nothing to link); otherwise a new record: names from the email's local part (`emailNames`:
  "ana.petrovic" → Ana Petrovic; one word is both names), work email = the invited email,
  `created_from_invite`. The Org structure shows it as Invited. On joining, a `created_from_invite`
  record takes first and last name from the profile's display name (split at the last space; kept
  when there is none or one word). Withdrawing (`TeamService.revoke`) or expiry deletes the
  records made by invitations that were never linked and have no pending invitation
  (`dropUnusedInvitedEmployees`; expiry: each `people.deactivate-due` tick); deactivated ones stay.
- **Work email = sign-in email** (CD-226): linking (rules 1 and 2) fills an empty work email with
  the sign-in email unless another record has it (rule 3 did already). When the sign-in email
  changes (`IdentityService.upsert`, in its transaction), `syncWorkEmail` sets it on the member's
  records in each workspace whose work email was empty or the old address (not when another record
  has the new one; app.tenant_id is set per workspace). The migration filled empty work emails of
  linked records the same way.

### Access: `PeopleAccess` (spec 9)

Every endpoint of milestone 13 and later Workforce modules checks access through it (import
`PeopleAccess` from `modules/people`; `PeopleModule` exports it):

- `await access.of(ctx)` → `CallerAccess`: `employeeId`, `roles` (`employee`, `manager` = has an
  active direct report, `admin` = workspace owner or admin; Administration and Payroll were removed
  by CD-225: only Admins do HR work),
  `directReportIds`, `reportIds` (all active reports at any depth). One recursive query on
  `manager_id` (index `(tenant_id, manager_id)`), cached per request (keyed by the request's
  `TenantContext`). Pass `tx` to read inside an open transaction.
- Checks (pure, `caller-access.ts`): `isAdmin`, `isManager`, `isHr` (= `isAdmin` since CD-225; kept
  as the name for "HR work"), `isSelf(id)`, `isDirectReport(id)` ("Direct" in the matrix),
  `isReport(id)` ("Indirect"), `canSeeEmployment(id)` (self, managers above, HR), `canSeePersonal(id)`
  and `canSeeBank(id)` (self, HR; never managers), `canSeeHistory(id)` (self, HR),
  `canSeeLeavingReason` and `canSeeInactive` (HR).
- `access.reportIdsOf(tx, managerId, direct?)`: anyone's subtree. `access.employeeForUser(tenantId,
  userId)`: a member's record.
- Which card fields a caller may change: `editableFields(access, employeeId, selfEditBank)`
  (`field-rules.ts`). Admin: all, own card included, except their own work email once set (the sign-in email, CD-525). Everyone else: on their own card only work
  phone, personal details and (setting on) bank. Only an Admin sets a manager or unit.
- `GET /api/people/access` returns the caller's `{ employeeId, roles, directReportIds, reportIds, directReportUserIds, reportUserIds }` (the user ids: reports with an account, for CRM data kept per member).

### Approver rule (spec 7.4)

`access.approversFor(tenantId, employeeId, date, tx?)` → `{ kind: 'manager'|'admins'|'self',
reason: 'manager'|'no_manager'|'manager_inactive'|'manager_no_account'|'manager_absent', approvers:
[{ userId, employeeId }], selfApproved }`. The manager if active, linked to a member and not absent;
otherwise every workspace owner and admin except the requester; the requester alone when they are
the only Admin (`selfApproved`, shown "Self-approved (no other Admin)"). Resolved when someone looks
or acts, never stored. The rule itself is `resolveApprovers` (pure, table-tested). Absence comes from
the `ABSENCE_SOURCE` provider (`AbsenceSource.absentOn(tx, tenantId, employeeIds, date)`); the stub
says nobody is absent until Time off (16) provides it.

### Reporting lines

Every change of a manager (card, bulk actions, unit leads, deactivation, the CEO setting):

1. `await lockReportingLines(tx, tenantId)`: `pg_advisory_xact_lock` per workspace, **before**
   locking employee rows (two crossing changes then queue instead of deadlocking);
2. `await assertValidManager(tx, employeeId, managerId)`: not yourself (400), an active employee of
   the workspace (400), and no loop: it walks up from the proposed manager; reaching the employee is
   409 `{ code: 'reporting_loop', message: 'This would create a loop: Ana Petrović → Marko Ilić → Ivan
   Jović → Ana Petrović' }`;
3. write in the same transaction.

The database also refuses `manager_id = id`. Covered by a concurrent A → B / B → A test.

### API (`/api/people`, any member; rules per caller)

- `GET /employees?unitIds=&managerId=&managerScope=direct|indirect&status=active,leaving,inactive&account=linked,invited,none&issues=no_manager,no_start_date,no_unit,manager_no_account,no_employee_number&q=&ids=`
  → `{ employees, total }`, sorted by last name, all rows in one response, only the people the app
  shows (CD-226, "Shown" above). Default status: active
  and leaving; `inactive` is HR only (403 otherwise), `account` Admin only, `issues` HR only. `q`
  searches name, job title and work email (employee number too for HR); `unitIds` includes the units
  inside them (CD-226). Each row has the directory fields (`id, userId, firstName, lastName,
  fullName, jobTitle, unitId, unitName, managerId, managerName, workEmail, workPhone, workLocation,
  status`), plus `employment`
  (`employeeNumber, startDate, endDate, type, weeklyHours, timesheetRequired, attendanceTracked,
  deactivatedAt`, and `leavingReason` for HR) only for rows in the caller's scope, `hr: { account,
  dataIssues }` for HR and `roles` for Admins. Never personal details or bank accounts. Someone
  leaving shows as `active` to callers who may not see employment dates.
  **Data issues**: `no_manager`, `no_start_date`, `no_unit` (`no_department` before CD-226), `manager_no_account`,
  `no_employee_number` (when the setting requires it); none for inactive people. "No manager" leaves
  out the top of the organisation: the workspace's CEO (CD-225, `tenants.ceo_employee_id`), else
  (CD-224) when exactly one active employee has no manager, that person; when there is no CEO and
  several have none, every one of them is flagged (nobody can tell which of them is the top).
- `GET /employees/:id` → the card: the directory fields, `version` (send as If-Match), `account`,
  `roles`, `manager` (with `hasAccount` and their own manager), `directReports`, `leadsUnit` (the
  unit they lead or null, CD-226), `approvals` (with names), `permissions: { editableFields, canRevealBank,
  canSeeHistory, canDelete }`; and only when allowed: `employment`, `hr: { dataIssues }`, `personal`,
  `bank` (`iban: { masked: 'RS35 •••• •••• •••• ••13 79', last4, country, foreign }`, `bankName`,
  `fxSameAsIban`, `fxIban`, `swiftBic`, `fxBankName`, `fxBankAddress`), `appAccess` (Admin: sign-in
  email, workspace role, pending invitation). A section the caller may not see is absent, not empty.
  Inactive employees are 404 for non-HR; records the app doesn't show are 404 for everyone (CD-226;
  the actions below still return their card).
- `POST /employees` (HR; no UI since CD-226, and the record isn't shown until it is invited or
  linked) and `PATCH /employees/:id` (field rules above; If-Match like CRM, 409
  naming who changed which field) take the work, employment, personal and bank fields and return
  the card. Validation: names ≤ 100 (Serbian and Cyrillic letters), emails, start date required on
  create and at most a year ahead, weekly hours 1–60, age 15–100, the employee number when the
  setting requires it. `unitId` and `managerId` follow the org rules (a new unit brings its lead as
  manager, a new manager their unit; both in one body stay as given); an unknown unit is 400.
  Moving a unit's lead out of their unit is 409 `heads_unit` until the body has `clearLeadRoles:
  true` (see "Levels, units and reporting lines" below).
- **IBAN** input: an IBAN in any spacing or a Serbian domestic number (`260-0056010016113-79`,
  converted to `RS35…`); foreign IBANs by country length and mod 97 (`iban.ts`). Anything else is
  400 "This is not a valid IBAN or Serbian account number". Adding, changing or removing an IBAN (or
  FX IBAN) queues `people.bank-account-changed-email`: masks and who changed it, to the sign-in email
  if linked, else the work email. It can't be turned off.
- `POST /employees/:id/bank/reveal { account: 'iban'|'fxIban' }` → `{ iban, formatted, domestic,
  foreign }` for self and HR (403 otherwise); audit `employee.iban_viewed` each time.
- `DELETE /employees/:id`: Admin; only once deactivated (CD-225; 409 "<name> is still active.
  Deactivate first, then delete."), then for anyone, former app users included (their membership
  went at deactivation). Unit leads, reports and the CEO setting lose the reference (`SET NULL`);
  history keeps the `deleted` row. `permissions.canDelete` = Admin and inactive. Workforce modules
  add their "has data" checks there.
- `GET /employees/:id/approvers?date=yyyy-mm-dd`: the approver rule with names.
- `GET /history?entityType=employee|org_unit|department|team&entityId=&limit=&offset=` → `{ entries, more }`:
  an employee's history for self and HR (403 otherwise), without `leavingReason` for non-HR; fields
  the caller may not see are filtered out; ids come with names (employees as "Name (left)" once
  inactive, units and levels by name). Units (and the old departments and teams): HR only.
- `GET /org-levels`, `GET /org-units`: every member; see "Levels, units and reporting lines" below.

- `POST /employees/bulk { employeeIds (≤5,000), unitId?, managerId?, clearLeadRoles? }` → `{ updated }`
  (CD-137, CD-226: the list's "Set unit" / "Set manager" and the chart's drag): Admins, one
  transaction, all or nothing. Every row passes the card's field rules, the org rules (a unit
  brings its lead as manager, a manager their unit; both sent stay as sent), the lead check (409
  `heads_unit` without `clearLeadRoles`) and the reporting-line rules, refused with the
  foundation's message (409 `reporting_loop`). `unitId` null = No unit. Only rows that change are
  written; one audit entry `employee.bulk_updated` with the fields and the count, history per
  employee from the triggers.
- `POST /employees/export { employeeIds }` → `{ employees: [{ id, personal, bank }] }`: the export's
  "Include personal details and bank accounts" (Admins; 403 otherwise), with full
  IBANs (formatted). Every call writes the audit entry `employee.personal_exported` with the row count.

Friendly messages for the unique constraints and the unit rules are in `shared/database/errors.ts`.
Audit entries for employees list the changed field names only, never values.

### Levels, units and reporting lines (CD-226; departments and teams before, CD-138, CD-139)

`org.controller.ts` / `org.service.ts`, the rules in `org-rules.ts` (pure, unit-tested in
`test/org-rules.spec.ts`) and `org-changes.ts` (the database side). Reading is for every member;
every change is for Admins (403 otherwise).

**Model** (`shared/database/schema/people.ts`, `drizzle/0048_org_units.sql` and
`drizzle/0049_org_units_rls.sql`):

- **`org_levels`** `(tenant_id, id, position, name)`: the named levels top-down (1 = top), at most 5,
  name unique per workspace (case-insensitive, ≤ 50). Default **Department** (1) and **Team** (2):
  the migration made them for every workspace; a newer workspace gets them on its first read
  (`ensureLevels`). Positions are kept 1..n by the service (no unique index: a reorder rewrites
  several rows), under a per-workspace advisory lock.
- **`org_units`** `(tenant_id, id, level_id, parent_id, name, code, lead_employee_id)`: a unit of a
  level, inside a unit of a higher level (`parent_id`) or directly under the company (null). Name
  unique within its parent (`coalesce(parent_id, zero uuid)`), code unique when set. The trigger
  `org_units_check_parent` refuses a parent whose level isn't higher (check violation
  `org_units_parent_level_ck`); because the position only gets smaller going up, loops are
  impossible. Deleting a unit with units inside is refused by `org_units_parent_fk` (the service
  says so first). **Lead** (`lead_employee_id`, `ON DELETE SET NULL (lead_employee_id)`): every
  unit's leader is called Lead; a person leads at most one unit (`org_units_lead_uq`).
- **`employees.unit_id`** (`employees_unit_fk`, `ON DELETE SET NULL (unit_id)`): deleting a unit
  leaves its members without a unit, keeping their managers.
- RLS like every tenant table; versions (`crm_touch_version`); history entity `org_unit` (name,
  code, parentId, levelId, leadEmployeeId; `GET /people/history?entityType=org_unit`, Admins) and
  employees' history gains `unitId`; live hints `org_level` and `org_unit` (ids only).
- **Departments and teams became units** (`people_units_from_departments(tenant)`, run per
  workspace by the migration with `app.tenant_id` set, before the history triggers exist so it
  writes no history): departments → units of the first level (head → lead), teams → units of the
  second level inside their department (lead → lead, unless that person leads a department or an
  earlier team already: a person leads one unit). Units keep the old ids, so history rows, links
  (`?dept=`, `?team=`) and deactivation plans stay readable. `employees.unit_id` = the unit they
  lead, else their team, else their department (a lead is a member of their unit). Scheduled
  deactivations get `unitLeads` from `teamLeads` and `departmentHeads`. It skips what exists, so a
  second run changes nothing (the integration test runs it on a workspace set up the old way).
- **Expand/contract**: `departments`, `teams`, `employees.department_id` and `team_id` stay as they
  were; nothing reads or writes them any more and a later migration drops them. A rolled-back
  release still works on the new schema: it reads its old tables (as they were at the migration),
  plans written by the new code still carry `teamLeads: []` and `departmentHeads: []`, and the new
  code reads `unitLeads`, or a plan the old release wrote after the migration through its old keys
  (`unitLeadsOf`). Changes made in the old release after a rollback aren't copied to units when
  the new release comes back.

**Automatic managers** (`org-rules.ts`): every path that changes a unit, a manager or a lead goes
through it, under the reporting-line lock (`lockReportingLines`, then one snapshot of the
workspace's people, units and CEO, `loadOrgSnapshot`), and queues the "New manager" / "New direct
report" emails (`queueManagerEmails`): the card's PATCH and create, `POST /employees/bulk` (the
list's "Set unit" and "Set manager", the chart's drag), `POST /assignments`, `POST
/reporting-lines`, unit leads, deactivation and the CEO setting.

- `managerForUnit(unit, person)`: the unit's lead (unless that is the person), else the nearest
  lead above, else the CEO; never someone who left or who would close a loop; none when there is
  nobody. The CEO never gets a manager this way.
- **Unit set**: the manager becomes `managerForUnit` (kept when there is nobody), unless the same
  change sets a manager too: the explicit choice wins.
- **Manager set**: the unit becomes the one the manager leads, else the manager's own unit (kept
  when the manager has none, and for someone who leads a unit: a lead stays in their unit), unless
  the same change sets a unit too. A loop is 409 `reporting_loop` with the same message as
  `assertValidManager` (`assertManagerFits`); a bulk change is checked step by step against what it
  changed already.
- **Lead set** (`planLead`): the lead joins the unit and reports to the nearest lead above, else
  the CEO; direct members of the unit and leads of the units right inside it who reported to the
  previous lead, or to nobody, now report to the new lead; someone for whom that would close a loop
  keeps their manager (`loops`). This replaced CD-139's "Make team members report to" checkbox.
- **Unit moved** (`planUnitMoved`): its lead, if they reported to the nearest lead above (or to
  nobody), reports to the nearest lead above the new place.
- **CEO set** (`planCeo`, people's `applyCeoRule`, called by `PATCH /api/workspace` in its
  transaction): the CEO reports to nobody (their manager is cleared, CD-228), and leads of units
  directly under the company who reported to the previous CEO, or to nobody, report to the new
  CEO; a lead with another manager keeps them. Clearing first breaks the loop when the new CEO
  used to report to one of those leads. Then everyone in a unit who still has no manager gets one
  by the rules (`planFillManagers`: a lead the nearest lead above, else the CEO; a member the
  unit's lead, else the nearest lead above, else the CEO; units stay; loops skipped; people
  without a unit left alone), so the chart and the cards agree (CD-228).
- **Leads move** (`heads.ts`): a change that takes a lead out of the unit they lead (the card, bulk,
  "Add people", the drag, or leading another unit) is 409 `{ code: 'heads_unit', message: 'Ana
  Petrović is lead of Sales. Moving them to Service removes them as lead of Sales.', people }`
  unless the request has `clearLeadRoles: true`; then the role is cleared in the same transaction.
  The UI asks "<message> Continue?" and sends it again (`lib/headMoves.ts` `withHeadConfirm`).
- Writes are grouped by target (one `UPDATE` per distinct unit and manager), so a bulk change of
  thousands is a few statements; history rows come from the triggers.

**API** (`/api/people`):

- `GET /org-levels` → `{ id, name, position, version, units }[]` top-down. Admins: `POST /org-levels
  { name, position? }` (default the bottom; the levels from there move down; 409 above 5),
  `PATCH /org-levels/:id { name }`, `PUT /org-levels/order { ids }` (every level once, top-down; 409
  "North is inside Sales, so Team must stay below Department. Move the unit first." when a unit
  would be inside one of the same or a lower level), `DELETE /org-levels/:id` (409 "Team has 2
  units. Delete them or move them first.", and "Keep at least one level"). Each answers with all
  levels.
- `GET /org-units` → `{ id, levelId, parentId, name, code, leadEmployeeId, leadName, version,
  members, units }[]` by name (`members`: active people the app shows, not counting units inside;
  `units`: units right inside it).
- `POST /org-units { levelId, parentId?, name, code?, leadEmployeeId?, clearLeadRoles? }`,
  `PATCH /org-units/:id { name?, code?, parentId?, leadEmployeeId?, clearLeadRoles? }` → `{ unit,
  managersChanged, loops }`. A parent of a lower or the same level is 400 ("A Department can only be
  inside a unit of a higher level: North is a Team"), the unit itself or one inside it 400. A lead
  must be an active employee.
- `DELETE /org-units/:id`: 409 while it has units inside ("Operations has 2 units (Alpha and
  Beta). Move or delete them first.") or another module uses it (`UNIT_USAGE` provider,
  `unit-usage.ts`, like `ABSENCE_SOURCE`: nothing until Projects (14) and Planning (21)); its
  members end up without a unit. `GET /org-units/:id/usage` → `{ id, name, units, usedBy, members }`.
- `GET /org-units/:id/lead-preview?leadEmployeeId=` → `{ managerId, managerName, members, loops,
  leavesUnit }`: what a new lead would change, nothing saved (the dialog shows it).
- **Add people**: `POST /assignments { unitId|null, employeeIds (≤500), managers?: { [employeeId]:
  managerId|null }, clearLeadRoles? }` → `{ updated, managersChanged }`: the rules, except the
  managers given.
- **Set manager**: `POST /reporting-lines { employeeIds, managerId|null, clearLeadRoles? }` →
  `{ changed }`; all or nothing (one loop refuses the whole change, 409 naming it); people who left
  are 400. Each joins the manager's unit (the rule above).
- `GET /departments`, `/teams` and their changes were removed with the UI (CD-226).

**Changing managers in code** (`reporting-lines.ts`, exported from `modules/people`):
`setManagers(tx, tenantId, [{ employeeId, managerId }])` still takes the reporting-line lock,
checks each change against the lines already changed and returns the `ManagerChange[]` it wrote
(no org rules: for other modules' needs). In people, `changeOrg(tx, tenantId, changes, opts)`
(`org-changes.ts`) applies the org rules; `queueManagerEmails(jobs, tx, tenantId, actorUserId,
changes, { employee?, manager? })` queues `people.reporting-line-changed` in the same transaction:
one job per change and recipient, "New manager" to the employee and "New direct report" to the new
manager; deactivation's reassignment passes `{ manager: false }`. Removing a manager emails nobody.

**The emails** (`org-email.ts`, worker `ReportingLineEmailJob` in `people-jobs.ts`): sent only if
the line is still as it was changed and both people are active, to a member (sign-in email) who
isn't the one who made the change and has "Org changes" on (`memberships.notify_org_changes`, read
when sending, so switching it off stops queued emails). Names and job titles only, a link to the
other person's card. Retried like every email job.

**"Manager has no account"**: the data issue `manager_no_account` (list filter `issues=`, card
`hr.dataIssues`) while an active employee's manager has no linked member; approvals then go to the
Admins (`approvals.reason = 'manager_no_account'`).

**Screens**:

- **Settings → Employees → Organization levels** (`screens/settings/EmployeesTab.tsx`, Admins): the
  levels top-down; rename inline (Enter or leaving the field saves), add (at the bottom), remove
  (only without units; asks first), reorder by dragging a row or with ↑ ↓; the API's refusal shows
  under the title. Read again on every org change (`s.orgRev`).
- **Org structure header** (Admins): **Create** (`data-testid=org-create`), a menu "New <level>" per
  level (the design system's `menu-pop` / `menu-item`) that opens `CreateUnitDialog`
  (`screens/org/UnitDialogs.tsx`: name, "Inside" = a unit of a higher level or "Directly under the
  company", lead); `?new=unit` opens it for the top level. There is no separate Organization panel
  (CD-228): Admins set the units up on the **By unit** chart (`screens/org/UnitChart.tsx`). Each
  unit is a column: a header card (name, level, people, **Lead** picker `unit-lead-select`, which
  opens the lead dialog with the preview: "Nina will report to Cira", who will report to the lead,
  who keeps their manager because of a loop, the unit they stop leading), the lead on top ("Lead"
  badge), the unit's people hanging below the lead ("Manager" badge for anyone with direct
  reports, no badge for employees), **Add person** ("They will report to <lead>") and the "⋯" menu
  (`unit-menu`): Add <lower level>, Rename, Move (to a unit of a higher level or under the company;
  the unit's people and units go along), Delete (names the members; a unit with units inside says
  which). Phones get the same actions in the indented list. Data: `store/org.ts`
  `useOrgStructure()` reads levels, units, the directory and the caller's access through
  `lib/orgApi.ts`, and again ~300 ms after any `employee`, `org_unit`, `org_level` or
  `employee_role` hint (`s.orgRev`). Every change reads the Org structure page's directory again.
  Works at 375 px.
- **Dialogs** (CD-228): `Modal` (`components/ui.tsx`) renders into `document.body` through a portal,
  never inside the element that opens it, and locks the page's scroll while open. A dialog opened
  from inside another dialog, a transformed or scrolling element would otherwise be positioned
  and clipped by it (the backdrop disappeared when scrolling). Questions such as "Change the
  lead?" or "Delete <name>?" use `askConfirm()` (`components/ConfirmDialog.tsx`, shown by
  `<ConfirmHost />` in the Layout), not the browser's `window.confirm`.


### App access and leaving (CD-140, spec 4.6–4.8)

`lifecycle.service.ts` (API), `lifecycle.ts` (shared with the worker), `lifecycle.controller.ts`.
People reaches identity only through `modules/identity/index.ts`: `createInvitation`,
`withdrawEmployeeInvitations`, `removeMembership`, `keepAnOwner`, `membershipRole`
(`identity/membership.ts`, plain functions taking the open transaction, so the worker can use them;
`TeamService` uses the same ones). Every action returns the card.

- `POST /employees/:id/invite { role }` (Admin): an invitation to the work email with
  `employee_id`, so accepting links to this record (linking rule 1). Needs a work email, an
  active or leaving record and no account. A member with that email: 409 `code: 'linked_elsewhere'`
  ("… already has an account linked to <name>") when their own record holds data, else 409
  `code: 'link_instead'` with `userId` (the dialog offers "Link instead of invite"). Returns
  `{ invitation, token, card }`. Resend, Copy link and Withdraw are the Team endpoints.
- Changing the **work email** (PATCH) withdraws the record's pending invitations.
- CD-226 removed "Invite selected" (`POST /employees/invite` and the `people.bulk-invite` job) and
  the card's Invite to Pultly, Link to member and Unlink: people are invited in Settings → Team.
  The single-record invite, link and unlink endpoints stay in the API, without a UI.
- **Link to member** (Admin): `GET /employees/:id/link-candidates` → members with `mergeable` and
  `blockers`; `POST /employees/:id/link { userId }` deletes the member's own record and links this
  one. A record with data of its own (unit, manager, reports, a unit it leads, personal details or
  bank account; `mergeBlockers`, Workforce modules add
  theirs) is never merged (409). `POST /employees/:id/unlink`: "No account"; the member gets a new
  automatic record (`people_create_member_employee`).
- **Deactivate** `POST /employees/:id/deactivate { lastWorkingDay, reason?, reportsManagerId?,
  unitLeads? }` (Admins; on their own record not the only Admin). Last working day at most 90 days ago in the workspace's time zone. With
  active direct reports `reportsManagerId` is required (null = "No manager"; the dialog defaults
  to the skip level); the loop rule applies to every report, and a report picked as the new
  manager goes to the skip level. The last owner can't go ("Make someone else an owner first").
  - Today or earlier: applied now (`applyDeactivation`, under the reporting-line lock): end date,
    reason, `deactivated_at`; reports moved; the unit they lead gets the chosen new lead (who joins
    it and reports to the lead above, CD-226; someone who leads another unit is refused) or none;
    pending invitations withdrawn; the CEO setting cleared if it was them (CD-225); the membership
    removed through identity (audit
    `member.deactivated`); job **`people.employee-deactivated`** `{ tenantId, employeeId, userId }`.
    CRM handles it like `identity.member-removed` (off future planned meetings).
  - Later: status Leaving (`employment_end_date` set), the choices in `employees.deactivation_plan`
    (jsonb, `drizzle/0041_employee_deactivation_plan.sql`). The cron job **`people.deactivate-due`** (`5,20,35,50 * * * *` UTC) applies, in each
    workspace where it is 00:05 or later, the plans whose last working day is before the local
    date, leniently: a chosen manager or replacement who left meanwhile (or would now close a
    loop) falls back to the skip level, else nobody. One that can't apply (last owner) stays
    Leaving and is logged. Dev auth: `POST /api/dev/people/deactivate-due { now? }` runs it for
    the caller's workspace.
  - Each moved report gets one "New manager" email (`people.reporting-line-changed`, CD-139).
- **Reactivate** `POST /employees/:id/reactivate { employmentStartDate? }` (Admins):
  Inactive → Active with the new start date (required), no account until invited; Leaving →
  cancels the plan.
- The card's `permissions` add `canInvite`, `canLink`, `canUnlink` (Admin), `canDeactivate`,
  `canReactivate` (HR); `appAccess.invitation` has `emailStatus` and `hasLink`.
- `GET /api/team` members carry `employeeId` (Settings → Team links to the card).

### Person page (CD-140, redesigned by CD-589)

`/people/:id` (`screens/EmployeeCard.tsx`, `screens/employee/*`), store slice
`store/employeeCard.ts` (`useStore().employeeCard`, cards in `s.employeeCards`, pickers in
`s.peoplePickers`, `s.myEmployeeId`), hook `useEmployeeCard(id)`, API client `peopleCardApi` in
`lib/api.ts`. Glass, in the Employees shell (boards HRM-Person*, styles `emr-*` in
`styles/employees.css`).

- Where it sits (CD-589): breadcrumb and top bar "Team / [name]" for Admins and the owner (Team lit
  in the sidebar, `navOn` in `components/Layout.tsx`), "Org chart / [name]" for the others, who
  can't open Team.
- Header card: initials, name, **one status tag** from the account (linked Active, invited Pending,
  none Inactive), **Save** and the "⋯" (`emp-menu`, "More actions for [name]"; none when empty).
  The menu holds what the caller may do: Resend invitation and Copy invite link (an open invitation
  with a stored link), Reactivate or Cancel leaving; then after a separator the red ones: Withdraw
  invitation, Deactivate (not while leaving) and Delete (only once deactivated). Delete and Withdraw
  ask in the glass confirm and go back to Team. CD-226 took out Invite to Pultly, Link to member and
  Unlink. Deactivate and Reactivate are glass dialogs (`screens/employee/dialogs.tsx`).
- Layout: two columns (`minmax(0, 1.45fr) minmax(340px, 1fr)`, one below 1100 px). Left: the tabs
  Overview (Time off, Sick leave, Timesheet) and Personal (Personal details, Family information;
  the tabs only when the API returned personal details); right on both tabs: Work. Work has the
  **Team picker** (`screens/employees/TeamPicker.tsx` with "No team" last and the "How teams work"
  popover when there are no teams; shows "Implementation in Delivery") and **Manager** (CD-228: any
  active colleague or "No manager", with the note on what saving does, `data-testid=emp-derived`).
  No Leads row (the Org chart shows who leads what). Time off: policy and prior experience, the balance
  figures with Adjust balance (`AdjustBalanceDialog`), a short note for a year with individual days
  or a policy change, no "Vacation days <year>" rows (Aleksandar, 15 Dec); Edit (glass) changes the
  policy, the prior experience and the individual days of this year or next; Recalculate is on Time
  off, Balances only. A link to the balance history (My time off for one's own
  page, Balances for others). Sick leave (`SickLeaveCard.tsx`): the person's sick leave with each
  row's ⋯ (Details, Edit, Set end date, Cancel sick leave; approving stays on Approvals) and Report
  sick leave (`RequestDialog` with `sickOnly`). Timesheet: late weeks and returned weeks; "Open
  timesheet" on one's own page.
- Not shown: Bank account (CD-589; `BankSection`, its data, reveal endpoint and `lib/iban.ts`
  stay), App access (CD-225; actions in the menu, sign-in email and workspace role in Settings →
  Team), History (the API and `HistorySection` stay), Roles, Reporting (CD-228; `ReportingSection`
  stays). "Timesheet required" is commented out (a future feature; the column and API stay, default
  Yes).
- **One draft, one Save** (CD-225): every field in `permissions.editableFields` is an input, the rest
  plain values (`EditableSection` with `CardEditContext`, `screens/employee/parts.tsx`; dates are
  the white `dd.mm.yyyy` field, choices glass dropdowns). The draft
  holds only what was typed (`store/cardDraft.ts`, unit-tested: `changedFields`, `patchOf`), over
  the card as it is now; `cardPatch` (sections.tsx) validates and Save sends one `PATCH` with the
  changed fields and If-Match. Save is disabled when nothing changed and highlighted when
  something did. A problem shows in a glass card (`emp-save-problem`); a 409 keeps the draft and
  offers "Reload"; `heads_unit` asks first in the glass confirm (`employeeCard.save(id, patch,
  confirm)`; see "Levels, units and reporting lines"). Leaving with unsaved changes asks "Discard
  your changes?" in the glass confirm (react-router `useBlocker`, so `main.tsx` uses a data router
  with one catch-all route; and `beforeunload`).
- Pickers (employees, levels, units) are read again when the org changed since they were read
  (`s.orgRev`), so a unit added on the Org page is offered at once. The Manager field in edit mode says
  what saving will do to the other field ("Saving makes Lena Lead their manager.", "Saving moves
  them to Commercial › Sales.", `data-testid=emp-derived`), from the org rules mirrored in
  `store/orgChart.ts`; the server decides. The Deactivate dialog asks for the new lead of the unit
  they lead (people who lead another unit aren't offered).
- Live hints `employee`, `org_unit`, `org_level`, `employee_role` re-read the open cards and the
  pickers only (not the CRM lists), ~300 ms after the last one. This tab's own changes too
  (CD-225): the people hints are handled before the "own change" early return in `store.tsx`
  `onLiveEvent`; for those the saved card is current already, so only the pickers and the
  directory (`people.refresh()`) are read again. Card actions call `people.refresh()` as well.
- Profile → "My employee card"; Settings → Team: "Employee card" column, and removing someone asks
  "<name> also left the company", which opens the page's Deactivate dialog (`?deactivate=1`)
  instead of removing the membership directly.
### Import from Excel and CSV (CD-141; removed by CD-226)

The employee import (`employee-import*.ts`, `POST /api/people/import/*`, the Excel reading in
`frontend/src/lib/spreadsheet.ts`) and the `people.bulk-invite` job were removed by CD-226: people
join by invitation from Settings → Team, which creates their record. `drizzle/0040_employee_import.sql`
(history rows that say `imported`) stays for the rows it wrote.

### Org structure page (CD-137)

`/org` (`screens/OrgStructure.tsx`, parts in `screens/org/`; glass since CD-588), "Org chart" in the Employees module's
glass sidebar (CD-590, pink `body.em-mod`), for every member. One page: the filter chips and the
actions on one row, then the chart by unit (board HRM-Org). The list, Reporting lines and bulk
actions went with CD-588: the Team page is the list, and a person's Team and Manager change on the
chart or on their page.

- **Data**: the store's people slice (`store/people.ts`, `s.people`) reads `GET /people/access`, then
  the whole directory (inactive too for HR), the org levels and units, when a screen watches it
  (`people.watch()`; Ctrl/⌘K calls `people.ensure()`). Live hints `employee`, `org_unit`,
  `org_level`, `employee_role` read it again (debounced), this tab's own included (CD-225); they
  don't reload the CRM lists. Filters and the chart run in the browser on that copy, with the API's
  rules mirrored in pure functions (`filterEmployees`, `reportIdsBelow`, `unitChart`, `orgMove`).
  The UI never assumes `employment`, `hr` or `roles` exist on a row.
- **URL state**: `?unit=&manager=&scope=indirect&status=&account=&issues=` (`paths.org(...)`). Links
  from before CD-226 (`dept=`, `team=`) still filter: the units kept those ids
  (`unitIdsFromParams`). Old `tab`, `mode`, `sort` and `q` are ignored; `?new=unit` opens New
  <top level> for an Admin.
- **Search**: one way, the top bar's (Ctrl/⌘K lists up to five employees, accent- and case-free
  through `foldName`, and opens their card at `/people/:id`). The page has no search field.
- **Filter chips** (`screens/org/Filters.tsx`, the glass `fr-chip` pattern): Unit (each unit by its
  path; a unit includes the units inside it), Manager (searchable; once one is chosen, "Direct
  reports only" / "Including indirect reports" in the same popover) and Status (Active and Leaving by
  default, at least one; Inactive for Admins). Admins add Account and Data issues from "+ Filter";
  "Clear" resets them. On a phone only Status is pinned, the rest are under "+ Filter".
- **Actions** (Admins): Create ▾ (New <level> per level, `org-create-<Level>`) and ⋯ with Export CSV
  (`ExportDialog`): the people the filters show, inactive included, with the columns of
  `exportColumns` (Name, Job title, Team, Manager, contacts, Start date, Employment type, Status,
  Account, Roles), and "Include personal details and bank accounts" from `POST /employees/export`
  (audited).
- **Chart** (`ChartFrame`, a glass card): a legend (Admins on desktop: what dragging does) and zoom
  (−, 100%, +, Fit; CSS transform, the box takes the scaled size); it scrolls inside its card, never
  the page, and pans by dragging the background. Inactive people never appear.
  - *Company node* on top: the workspace's name, "Company", the CEO (`workspace.ceoEmployeeId`;
    Admins "Set CEO" / "Change CEO" with the glass person picker, saved through `PATCH
    /api/workspace`). The CEO is never in a unit.
  - *Units* (`screens/org/UnitChart.tsx`): the top units side by side below the company, each unit's
    units nested below it, joined by CSS connector lines (`.emo-kids`). Each box: name, level, ⋯ (Admins:
    Add <level> inside, Change lead, Rename, Move, Delete), "Lead" with the lead's card (shown once),
    "Members", and "Add people" on units with no units inside. "No team" (dashed) last. A person card
    is the face, the name and the job title, with data-issue icons for Admins; it opens their page.
    Filters hide units with nobody in them or below.
  - *Dragging* (Admins on desktop): onto a team moves the person (`MoveDialog`: "Move X to Y?",
    the Team row and, when it changes, the Manager row: the team's lead, else the lead above, else
    the CEO, from `orgMove`); onto a person makes them the manager (`ManagerDropDialog`, saying
    which team they move to). The target gets a pink ring and a hint follows the cursor
    (`dropHint`, portaled to the body: the glass card's blur would hold a fixed element). Both save
    with `POST /employees/bulk` for that one id; moving a lead asks first ("Change the lead?",
    `withHeadConfirm`). The server's loop message shows in the sheet.
  - Every sheet is a glass `Modal` with Back and one primary button (`UnitDialogs.tsx`,
    `OrgDialogs.tsx`); Delete unit is a glass `Confirm`, blocked while units sit inside it or something else uses it; its people are left without a team and keep their managers.
  - Phones (≤700px): an indented list (company, then units → people, "No team" last), no dragging;
    people are added from a team's ⋯ menu.
  - `unitChart`, `orgMove`, `dropHint`, `todayLine` and the unit helpers (`unitTree`, `unitPath`,
    `unitsBelow`, `managerForUnit`, `unitForManager`) are in `store/orgChart.ts`, pure and
    unit-tested in `frontend/test` (`people.test.ts`, `orgMove.test.ts`). `reportingTree` stays for
    other screens.
- **Empty states**: no units yet (Admins: "Add <level>"), nobody matches the filters ("Clear
  filters"), nobody yet ("Invite people"), and a load error with "Try again".
- **Who is on it** (CD-226): members and people with a pending invitation (Inactive: people who
  left, for HR); the API leaves out everyone else. There is no Add employee or Import: people join
  by invitation in Settings → Team, which creates their record (Invited).

### Roles and permissions (CD-142; Administration and Payroll removed by CD-225)

- **The roles** (`people/caller-access.ts`): Employee (has a record), Manager (has an active direct
  report, from reporting lines) and Admin (workspace owner or admin, from the membership). Nothing
  is assigned by hand. CD-225 removed Administration and Payroll: only Admins do HR work (create
  and edit employees, levels, units and managers, export, deactivate, delete). The
  role routes (`PUT|DELETE /api/people/employees/:id/roles/:role`, `GET /api/people/roles`), the
  "Role granted / removed" email (`people.role-changed-email`) and the invite dialog's checkboxes
  are gone; `employee_roles` and `invitations.assigned_roles` stay unused (expand/contract).
- **One definition** (`people/permissions.ts`): the matrix of spec 9.3 as data, `PERMISSION_MODULES`
  (`crm`, `org`, `projects`, `timesheet`, `time_off`, `travel`, `lateness`, `planning`, `settings`;
  `live` false for the modules still to come). Each row has a stable id (`crm.visit_plans.manage`,
  `org.bank`, …) and a cell per role (Employee, Manager, Admin): `scope` (`none`, `own`, `direct`,
  `indirect` = direct and deeper, `all`) and the `label` ("If setting on", …).
  `relationsFor(rowId, roles)` is the union of the cells of the caller's roles (Employee always
  counts: roles are additive) as relations `self`/`direct`/`indirect`/`other`; `allows(rowId, roles,
  relation?)`. `CallerAccess.relationTo(employeeId)` / `relationToUser(userId)` give the relation.
  A change of the matrix is a change of this file (and of the spec).
- **Who uses it**: `GET /api/people/permissions` (`{ roles, modules }`); the visit plan scope
  (`VisitScope`, below); `test/integration/permissions-matrix.spec.ts` is generated from it: for
  every row of the live modules and every role it calls the API for the caller themselves, a direct
  report, an indirect report and someone else, and expects exactly what the cell says. A new row
  fails the suite until it has a test (or an `it.todo` naming the issue that builds its endpoint).
  It also checks that a leftover Administration / Payroll row gives nothing and the role routes 404.
- **Workspace roles**: changing someone to admin in Settings → Team gives them Admin on their next
  request (it is read from the membership); back to member takes it away.
- **UI**: Settings → Roles & permissions (`screens/settings/RolesTab.tsx`) shows the workspace roles'
  matrix only. The matrix's labels are product text: no open spec questions such as "(Q1)" (a unit
  test checks it). `s.peopleRev` goes up on every `employee` and `employee_role` hint and on
  resync; the open card re-reads.
- **Settings → Employees** (CD-215, Admins; `screens/settings/EmployeesTab.tsx`): default weekly
  hours (1–60), "Employee number required", "Employees can edit their own bank account", saved through
  `PATCH /api/workspace` (owners and admins) like the other workspace settings; the time format and
  max hours per day, and a Standard working day card (CD-153, see "Timesheet"); and the
  Organization levels (CD-226, their own endpoints, see "Levels, units and reporting lines"). Settings →
  Notifications has "Org changes" (`notifyOrgChanges`). **Settings → Approvals** (the submission
  deadline, its live line and auto submit) and **Settings → Holidays** (CD-153,
  `screens/settings/WorkforceSettings.tsx`) are for Admins too.

## Onboarding after sign-up (CD-115)

After the first sign-up (email or Google), a new user goes through onboarding before the app
(`components/Onboarding.tsx`, shown by `SessionGate`). Returning users go straight to the app.

| Step | Who | Fields | Can be skipped |
|---|---|---|---|
| 1. **Workspace** | everyone | Join a workspace an invitation waits for, **or** create one: name (required, ≤100), main currency (required, EUR by default), time zone (required, the browser's by default) | no |
| 2. **About you** | everyone | Full name (required, the sign-in's name by default), job title (optional) | no |
| 3. **Invite your team** | whoever created the workspace (owners) | Up to 10 email addresses, each Member or Admin | yes, "Skip for now" |

- **Saved progress.** `users.onboarding_steps` lists the finished stored steps (`profile`, `team`);
  the workspace step is done once the user has a membership. A refresh or a new session resumes at
  the first unfinished step. When every step that applies is done, `users.onboarded_at` is set and
  onboarding never comes back (not for a second workspace either). The migration
  (`drizzle/0026_user_onboarding.sql`) marks everyone who already had a workspace as onboarded.
- `GET /api/me` carries `onboarding` (`required`, `steps` with `done` and `skippable`,
  `invitations`); `GET /api/me/onboarding` returns the same. `PUT /api/me/onboarding/profile`
  `{ name, jobTitle? }` saves "About you"; `POST /api/me/onboarding/team` finishes or skips the team
  step (the invitations themselves go through `POST /api/team/invitations`). `POST /api/tenants`
  takes an optional `timezone`.
- **Invited users join, they don't duplicate.** An invite link is remembered for the tab and
  handled first ("Join <workspace>"). Without the link (the sign-up confirmation email opens in
  another tab), onboarding lists the invitations still pending for the user's email address:
  `POST /api/me/invitations/:id/accept` joins one, with the same rules as the link (the signed-in
  email must be the invited one; someone else's invitation id is 404). Creating a separate
  workspace stays possible behind "Create a new workspace instead". Invited users don't get the
  team step; after "About you" they land in the workspace they joined.
- Someone onboarded who later has no workspace left (they left it) sees only the workspace step.

## First-run onboarding (CD-68)

Owners and admins of a workspace see a getting-started checklist above the main screens
(`components/GettingStarted.tsx`), backed by `OnboardingService` in the CRM module
(`modules/crm/onboarding/`). All routes are `@RequireTenant('admin')`:

- `GET /api/onboarding` returns the workspace's four activation steps (CD-115), each derived from
  the workspace's own records, never stored: **invite** (another member, or an invitation that
  isn't revoked), **records** (at least one contact, company, product and deal that isn't sample
  data; `items` says which of the four are there, and the checklist links to the first missing
  one), **template** (a document template was uploaded) and **funnel** (any `funnel.*` action in
  `audit_logs`, i.e. someone changed the playbook). It also returns `dismissed` and the
  sample-data counts.
- `PUT /api/onboarding/dismissed` `{ dismissed }` hides or shows the checklist. Dismissal is stored
  per user (`memberships.onboarding_dismissed_at`), not per workspace: each owner or admin finishes
  or hides their own checklist without hiding it for the others. It also disappears once every
  step is done. Settings → Workspace can show it again.
- `POST /api/onboarding/sample-data` creates, in one transaction, 4 companies, 5 contacts,
  3 products and 6 deals (with lines, an extra contact, stage history, timeline entries and 4
  dated tasks: one overdue, one today, two ahead) in the first funnel, owned by the caller
  (`sample-data.ts`). Amounts come from the lines; there are no figures of its own, so Overview
  measures them like any deals. Dates follow the workspace time zone. Loading twice is refused (409).
- `DELETE /api/onboarding/sample-data` deletes exactly those records. Each one is listed in
  `sample_records (tenant_id, kind, record_id)`, an RLS table, so the CRM tables need no flag.
  Deals go first (their lines, tasks, activities and history cascade); a sample company, contact
  or product that a real record now uses is kept and becomes an ordinary record (the response
  counts `removed` and `kept`). A per-workspace advisory lock serializes load and remove.

Each main screen (Pipeline, which is also the deals list, Companies, Contacts, Products, Today,
Overview) shows an empty state with the one action that fills it (`components/EmptyState.tsx`),
plus "Or load sample data" for owners and admins. A filter that matches nothing says so in the
table instead.

## Phones and tablets (CD-70)

Media queries at the end of `styles/global.css` (≤1024px and ≤700px) adapt the desktop styles;
the desktop layout is unchanged. On phones the sidebar becomes a bottom bar with the current
module's everyday pages (CD-223; CRM: Pipeline, Today, Calendar, Companies; Workforce: Org
structure) and **More** (a sheet with the module's other pages, Settings, Profile, the module and
workspace switcher as a bottom sheet, and the workspace switch). The header puts the title on its own row and keeps search and "New…" full
width. Filter bars wrap two per row; tables scroll sideways inside their card; the pipeline board
scrolls with snapping columns; dialogs are bottom sheets with their buttons always visible. On a
deal, the composer and to-dos come before the details, and the stage line names only the current
stage. Contacts have one-tap `mailto:` and `tel:` links (only for a real address or number). The
page itself never scrolls sideways at 390px or 768px (`e2e/tests/phone.test.mjs`).
