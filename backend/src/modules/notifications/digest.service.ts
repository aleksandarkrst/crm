import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../../shared/database/database.service';
import { companies, deals, dealTasks, funnels, funnelStages, meetingMinutes, meetingParticipants, meetings, memberships, tenants, users } from '../../shared/database/schema';
import { planGroupsOf, progressOfGroups, stageLateDays, VISIT_PLANS_ENABLED, visitPeriodOf, visitPeriodStartOf } from '../crm';
import { buildDigest, type Digest, MINUTES_REMINDER_MS, NOT_CLOSED_AFTER_MS, zonedNow } from './digest-content';

/**
 * Loads a member's daily digest from the CRM tables (read only), inside withTenant so RLS applies:
 * - tasks assigned to them, not done, due today or earlier (the "New task" tasks; playbook to-dos
 *   have no due date), on deals that aren't lost;
 * - their open deals (not won, not lost) without an open task or a planned meeting still ahead:
 *   the "No next step" flag;
 * - meetings (CD-130) starting today that they organize or take part in (planned or held), and
 *   the planned meetings they organize that ended more than 24 hours ago ("Not closed"), and the
 *   held ones they organize that started in the last 7 days without a summary ("Minutes missing", CD-132);
 * - their visit plan for the current month, and the quarter as the sum of its monthly plans
 *   (CD-212), counted as the plan page counts them (CD-135, "Visits planned this period: N of M held");
 *   left out while visit plans are switched off (CD-522).
 * "Today" is the workspace's date (its time zone), as on the Today screen.
 */
@Injectable()
export class DigestService {
  constructor(private readonly database: DatabaseService) {}

  /** The workspace's name and time zone, and the member's email and name (null if not a member). */
  async recipient(tenantId: string, userId: string) {
    const [row] = await this.database.db
      .select({
        email: users.email,
        name: users.displayName,
        dailyDigest: memberships.dailyDigest,
        workspaceName: tenants.name,
        timezone: tenants.timezone,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
      .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)));
    return row ?? null;
  }

  /** Today's digest for a member, in the workspace time zone (the preview endpoint). */
  async today(tenantId: string, userId: string): Promise<Digest> {
    const who = await this.recipient(tenantId, userId);
    if (!who) throw new NotFoundException('Not a member of this workspace');
    return this.load(tenantId, userId, zonedNow(who.timezone).date);
  }

  load(tenantId: string, userId: string, today: string, now: Date = new Date()): Promise<Digest> {
    return this.database.withTenant(tenantId, async (tx) => {
      // tenants is a platform table without RLS, so filter by the tenant explicitly.
      const [workspace] = await tx.select({ timezone: tenants.timezone, fiscal: tenants.fiscalYearStartMonth }).from(tenants).where(eq(tenants.id, tenantId));
      const timeZone = workspace?.timezone ?? 'UTC';
      const tasks = await tx
        .select({
          id: dealTasks.id,
          title: dealTasks.label,
          dueDate: sql<string>`${dealTasks.dueDate}::text`,
          dealId: deals.id,
          dealTitle: deals.title,
          company: companies.name,
        })
        .from(dealTasks)
        .innerJoin(deals, eq(deals.id, dealTasks.dealId))
        .leftJoin(companies, eq(companies.id, deals.companyId))
        .where(and(eq(dealTasks.assigneeUserId, userId), eq(dealTasks.done, false), isNotNull(dealTasks.dueDate), lte(dealTasks.dueDate, today), isNull(deals.lostAt)))
        .orderBy(asc(dealTasks.dueDate));

      // A next step is an open task from the "New task" dialog (not a stage to-do), as on the Pipeline card.
      const withNextStep = tx
        .select({ dealId: dealTasks.dealId })
        .from(dealTasks)
        .where(and(eq(dealTasks.blocksAdvance, false), eq(dealTasks.done, false)));
      // So is a planned meeting still ahead (CD-130).
      const withMeetingAhead = tx
        .select({ dealId: meetings.dealId })
        .from(meetings)
        .where(and(isNotNull(meetings.dealId), eq(meetings.status, 'planned'), gt(meetings.startsAt, now)));
      const stalled = await tx
        .select({ id: deals.id, title: deals.title, company: companies.name, stage: funnelStages.name })
        .from(deals)
        .innerJoin(funnelStages, eq(funnelStages.id, deals.stageId))
        .leftJoin(companies, eq(companies.id, deals.companyId))
        .where(
          and(eq(deals.ownerUserId, userId), isNull(deals.lostAt), eq(funnelStages.isWon, false), notInArray(deals.id, withNextStep), notInArray(deals.id, withMeetingAhead)),
        );

      // Late in a stage they answer for (CD-363): the stage owner, else the deal owner when the stage has none.
      const targetDays = sql<number | null>`coalesce(${funnelStages.targetDays}, ${funnels.targetDays})`;
      const late = await tx
        .select({ id: deals.id, title: deals.title, company: companies.name, stage: funnelStages.name, stageEnteredAt: deals.stageEnteredAt, targetDays })
        .from(deals)
        .innerJoin(funnelStages, eq(funnelStages.id, deals.stageId))
        .innerJoin(funnels, eq(funnels.id, deals.funnelId))
        .leftJoin(companies, eq(companies.id, deals.companyId))
        .where(
          and(
            isNull(deals.lostAt),
            eq(funnelStages.isWon, false),
            or(eq(funnelStages.ownerUserId, userId), and(isNull(funnelStages.ownerUserId), eq(deals.ownerUserId, userId))),
            sql`${targetDays} is not null`,
          ),
        );
      const lateInStage = late.map(({ stageEnteredAt, targetDays: target, ...d }) => ({ ...d, lateDays: stageLateDays(stageEnteredAt, target, now) }));

      // Proposals waiting for them as a funnel's approver (CD-120): requested, not yet approved, still open.
      const approvalsPending = await tx
        .select({ id: deals.id, title: deals.title, company: companies.name, stage: funnelStages.name })
        .from(deals)
        .innerJoin(funnelStages, eq(funnelStages.id, deals.stageId))
        .innerJoin(funnels, eq(funnels.id, deals.funnelId))
        .leftJoin(companies, eq(companies.id, deals.companyId))
        .where(and(eq(funnels.proposalApproval, true), eq(funnels.approverUserId, userId), isNotNull(deals.approvalRequestedAt), isNull(deals.approvedAt), isNull(deals.lostAt), eq(funnelStages.isWon, false)));

      const meetingRow = {
        id: meetings.id,
        title: meetings.title,
        startsAt: meetings.startsAt,
        endsAt: meetings.endsAt,
        company: companies.name,
        status: meetings.status,
      };
      const takesPart = or(
        eq(meetings.organizerUserId, userId),
        sql`exists (select 1 from ${meetingParticipants} p where p.meeting_id = ${meetings.id} and p.user_id = ${userId})`,
      );
      const meetingsToday = await tx
        .select(meetingRow)
        .from(meetings)
        // Internal meetings (CD-540) have no company: a left join keeps them, company null.
        .leftJoin(companies, eq(companies.id, meetings.companyId))
        .where(and(takesPart, inArray(meetings.status, ['planned', 'held']), sql`(${meetings.startsAt} at time zone ${timeZone}::text)::date = ${today}::date`))
        .orderBy(asc(meetings.startsAt));
      const notClosed = await tx
        .select(meetingRow)
        .from(meetings)
        // Internal meetings (CD-540) have no company: a left join keeps them, company null.
        .leftJoin(companies, eq(companies.id, meetings.companyId))
        .where(and(eq(meetings.organizerUserId, userId), eq(meetings.status, 'planned'), lt(meetings.endsAt, new Date(now.getTime() - NOT_CLOSED_AFTER_MS))))
        .orderBy(asc(meetings.startsAt))
        .limit(100);
      const minutesMissing = await tx
        .select(meetingRow)
        .from(meetings)
        // Internal meetings (CD-540) have no company: a left join keeps them, company null.
        .leftJoin(companies, eq(companies.id, meetings.companyId))
        .where(
          and(
            eq(meetings.organizerUserId, userId),
            eq(meetings.status, 'held'),
            gte(meetings.startsAt, new Date(now.getTime() - MINUTES_REMINDER_MS)),
            lte(meetings.startsAt, now),
            sql`not exists (select 1 from ${meetingMinutes} mm where mm.meeting_id = ${meetings.id} and btrim(coalesce(mm.summary, '')) <> '')`,
          ),
        )
        .orderBy(asc(meetings.startsAt))
        .limit(100);

      // The current month's plan, and the quarter as the sum of its monthly plans (CD-212).
      const fiscal = workspace?.fiscal ?? 1;
      const periods = (['month', 'quarter'] as const).map((type) => visitPeriodOf(type, visitPeriodStartOf(type, today, fiscal), fiscal)!);
      // None while visit plans are switched off (CD-522).
      const shown = !VISIT_PLANS_ENABLED ? [] : (await Promise.all(periods.map(async (period) => ({ period, group: (await planGroupsOf(tx, period, userId))[0] })))).filter((x) => !!x.group);
      const counted = await progressOfGroups(
        tx,
        shown.map((x) => x.group!),
        timeZone,
        now,
      );
      const planRows = shown.map(({ period, group }, i) => {
        const { totals } = counted[i]!.progress;
        // A quarter links to this month's plan when there is one.
        const plan = group!.plans.find((p) => p.periodStart === periods[0]!.start) ?? group!.plans[0]!;
        return { planId: plan.id, periodType: period.type, periodLabel: period.label, held: totals.heldCapped, planned: totals.planned };
      });

      const iso = (rows: typeof meetingsToday) => rows.map((m) => ({ ...m, startsAt: m.startsAt.toISOString(), endsAt: m.endsAt.toISOString() }));
      return buildDigest(today, tasks, stalled, { today: iso(meetingsToday), notClosed: iso(notClosed), minutesMissing: iso(minutesMissing), timeZone, now, visitPlans: planRows, lateInStage, approvalsPending });
    });
  }
}
