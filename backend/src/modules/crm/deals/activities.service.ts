import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../../../shared/audit/audit.service';
import { hasRole, type TenantContext } from '../../../shared/authorization';
import { DatabaseService, type Tx } from '../../../shared/database/database.service';
import { mapDbError } from '../../../shared/database/errors';
import { activities, CHANNELS, deals, memberships, users } from '../../../shared/database/schema';
import { optionalText } from '../../../shared/validation/common';

export const CreateActivity = z.object({
  channel: z.enum(CHANNELS),
  title: z.string().trim().min(1).max(300),
  detail: optionalText(5000),
  occurredAt: z.iso.datetime().optional(),
});
export type CreateActivity = z.infer<typeof CreateActivity>;

/** The title of a note written on the Notes tab; system entries with channel NT have their own (CD-558). */
const NOTE_TITLE = 'Note';

/** A note's new text (CD-558): required, like a new note's. */
export const UpdateNote = z.object({ detail: z.string().trim().min(1).max(5000) });
export type UpdateNote = z.infer<typeof UpdateNote>;

const FORMER_MEMBER = 'Former member';
const activityColumns = {
  id: activities.id,
  tenantId: activities.tenantId,
  dealId: activities.dealId,
  actorUserId: activities.actorUserId,
  channel: activities.channel,
  title: activities.title,
  detail: activities.detail,
  occurredAt: activities.occurredAt,
  createdAt: activities.createdAt,
};
export interface ActivityView {
  id: string;
  tenantId: string;
  dealId: string;
  actorUserId: string | null;
  channel: (typeof CHANNELS)[number] | null;
  title: string;
  detail: string | null;
  occurredAt: Date;
  createdAt: Date;
  /** null: the system. A member who left is "Former member" (userId null). */
  actor: { userId: string | null; name: string } | null;
}

/** Channels that count as talking to the customer (resets the "days since contact" stall). */
const CONTACT_CHANNELS = new Set(['EM', 'LI', 'WA', 'MT', 'PH']);

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** The deal's timeline, newest first, each entry with who did it (CD-318; null for the system). */
  list(ctx: TenantContext, dealId: string): Promise<ActivityView[]> {
    return this.database.withTenant(ctx.tenantId, async (tx) => {
      // The actor is named only while they are a member of this workspace; after that they are "Former member".
      const rows = await tx
        .select({ ...activityColumns, memberId: memberships.userId, actorName: sql<string | null>`coalesce(${users.displayName}, ${users.email})` })
        .from(activities)
        .leftJoin(memberships, and(eq(memberships.userId, activities.actorUserId), eq(memberships.tenantId, activities.tenantId)))
        .leftJoin(users, eq(users.id, memberships.userId))
        .where(eq(activities.dealId, dealId))
        .orderBy(desc(activities.occurredAt))
        .limit(500);
      return rows.map(({ actorName, memberId, ...row }) => ({
        ...row,
        actor: row.actorUserId ? (memberId && actorName ? { userId: memberId, name: actorName } : { userId: null, name: FORMER_MEMBER }) : null,
      }));
    });
  }

  create(ctx: TenantContext, dealId: string, input: CreateActivity) {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
        const [row] = await tx
          .insert(activities)
          .values({ ...input, occurredAt, tenantId: ctx.tenantId, dealId, actorUserId: ctx.userId })
          .returning();
        if (CONTACT_CHANNELS.has(input.channel)) {
          const [deal] = await tx.update(deals).set({ lastContactAt: occurredAt }).where(eq(deals.id, dealId)).returning({ id: deals.id });
          if (!deal) throw new NotFoundException('Opportunity not found');
        }
        return row!;
      })
      .catch(mapDbError);
  }

  /**
   * Changes a note's text (CD-558, the Notes tab). Only a note someone wrote (channel NT, title
   * "Note") can be changed, and only by who wrote it, or an owner or admin; everything else on the
   * timeline (Marked as lost, Document generated, … also NT) is a record of what happened. Someone
   * else's note changed or deleted leaves an audit row.
   */
  updateNote(ctx: TenantContext, dealId: string, activityId: string, input: UpdateNote) {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const note = await this.editableNote(tx, ctx, dealId, activityId);
        const [row] = await tx
          .update(activities)
          .set({ detail: input.detail })
          .where(and(eq(activities.id, activityId), eq(activities.dealId, dealId)))
          .returning();
        if (note.actorUserId !== ctx.userId) await this.audit.record(tx, ctx, { action: 'deal_note.updated', entityType: 'deal', entityId: dealId, data: { activityId, writerUserId: note.actorUserId } });
        return row!;
      })
      .catch(mapDbError);
  }

  /** Deletes a note (CD-558), with the same rules as changing one. */
  removeNote(ctx: TenantContext, dealId: string, activityId: string) {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const note = await this.editableNote(tx, ctx, dealId, activityId);
        if (note.actorUserId !== ctx.userId) await this.audit.record(tx, ctx, { action: 'deal_note.deleted', entityType: 'deal', entityId: dealId, data: { activityId, writerUserId: note.actorUserId, detail: note.detail } });
        await tx.delete(activities).where(and(eq(activities.id, activityId), eq(activities.dealId, dealId)));
      })
      .catch(mapDbError);
  }

  /** The note on this deal that `ctx` may change: 404 if there is none, 400 for another kind of entry, 403 for someone else's. */
  private async editableNote(tx: Tx, ctx: TenantContext, dealId: string, activityId: string) {
    const [row] = await tx
      .select({ channel: activities.channel, title: activities.title, detail: activities.detail, actorUserId: activities.actorUserId })
      .from(activities)
      .where(and(eq(activities.id, activityId), eq(activities.dealId, dealId)))
      .for('update');
    if (!row) throw new NotFoundException('Note not found');
    if (row.channel !== 'NT' || row.title !== NOTE_TITLE) throw new BadRequestException('Only notes can be changed or deleted.');
    if (row.actorUserId !== ctx.userId && !hasRole(ctx.role, 'admin')) throw new ForbiddenException('Only who wrote the note, owners and admins can change or delete it.');
    return row;
  }

  /**
   * A timeline entry written by another change, in its transaction (meetings, CD-130). With
   * `countsAsContact`, the deal's last contact moves to `occurredAt`, but never back in time
   * (marking last week's meeting as held after yesterday's call keeps yesterday).
   */
  async record(
    tx: Tx,
    ctx: TenantContext,
    dealId: string,
    entry: { channel: (typeof CHANNELS)[number] | null; title: string; detail: string | null; occurredAt?: Date },
    { countsAsContact = false } = {},
  ): Promise<void> {
    const occurredAt = entry.occurredAt ?? new Date();
    await tx.insert(activities).values({ ...entry, occurredAt, tenantId: ctx.tenantId, dealId, actorUserId: ctx.userId });
    if (countsAsContact) {
      await tx
        .update(deals)
        .set({ lastContactAt: sql`greatest(coalesce(${deals.lastContactAt}, ${occurredAt}::timestamptz), ${occurredAt}::timestamptz)` })
        .where(eq(deals.id, dealId));
    }
  }
}
