import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, lt, or, type SQL, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { StorageService } from '../../../infrastructure/storage/storage.service';
import { AuditService } from '../../../shared/audit/audit.service';
import type { TenantContext } from '../../../shared/authorization';
import { DatabaseService, type Tx } from '../../../shared/database/database.service';
import { mapDbError } from '../../../shared/database/errors';
import { JobsService } from '../../../shared/events/jobs.service';
import {
  activities,
  companies,
  contacts,
  deals,
  MEETING_STATUSES,
  MEETING_TYPES,
  type MeetingStatus,
  type MeetingType,
  meetingMinutes,
  meetingMinutesRecipients,
  meetingMinutesSends,
  meetingParticipants,
  meetings,
  memberships,
  tenants,
  users,
} from '../../../shared/database/schema';
import { formatTimeRange } from '../../../shared/time/zoned-time';
import { IdList, nonEmptyPatch, optionalText } from '../../../shared/validation/common';
import { ActivitiesService } from '../deals/activities.service';
import { RecordHistoryService } from '../history/record-history.service';
import { userNameOf } from '../owner';
import type { InviteKind } from './meeting-invite';
import { type Reminder, remindersError, REMINDER_INPUT } from './meeting-reminders';
import { canManageMeeting, isNotClosed, type MeetingChange, meetingChangeError, NOT_CLOSED_AFTER_MS } from './meeting-rules';
import { addDefaultReminders, remindersOf, removeReminders, replaceReminders, skipPastReminders } from './reminder-rows';

const instant = z.iso.datetime({ offset: true });
/** Ids of people, without duplicates (the same person can't be added twice). */
const people = z
  .array(z.uuid())
  .max(100)
  .transform((ids) => [...new Set(ids)]);

const PICK_DEAL = 'Pick an opportunity';
const INTERNAL_HAS_NO_DEAL = 'An internal meeting has no opportunity. Pick a company for a meeting with a client.';
const INTERNAL_NO_CONTACTS = 'An internal meeting is for your team only. Make it a meeting with a client to invite contacts.';

const meetingFields = {
  title: z.string().trim().min(1).max(200),
  type: z.enum(MEETING_TYPES),
  startsAt: instant,
  endsAt: instant,
  location: optionalText(300),
  agenda: optionalText(5000),
  /** Null for an internal meeting (CD-540): the team alone, without a company, opportunity or contacts. */
  companyId: z.uuid().nullable(),
  /** Required with a company (CD-213, spec 4.2): a deal of the meeting's company; null when internal. */
  dealId: z.uuid({ error: (issue) => (issue.input === undefined ? PICK_DEAL : undefined) }).nullable(),
  /** Defaults to the caller on create. Must be a member; always an internal participant. */
  organizerUserId: z.uuid().optional(),
  /** Members besides the organizer. On update the set is replaced (the organizer is always kept). */
  internalUserIds: people.optional(),
  /** Contacts of the workspace. On update the set is replaced. */
  externalContactIds: people.optional(),
};
const END_AFTER_START = 'The end must be after the start';
/** The meeting's internal minutes have a summary (CD-132): the calendar's "Recorded", else "Missing". */
const minutesRecorded = sql`exists (select 1 from ${meetingMinutes} mm where mm.meeting_id = ${meetings.id} and btrim(coalesce(mm.summary, '')) <> '')`;
/**
 * The external minutes' delivery (CD-133): the latest send's recipients, failed when any failed,
 * queued while any is queued, else sent; not_sent before the first send.
 */
const externalDelivery = sql<'not_sent' | 'queued' | 'sent' | 'failed'>`(select case when count(*) = 0 then 'not_sent' when bool_or(r.status = 'failed') then 'failed' when bool_or(r.status = 'queued') then 'queued' else 'sent' end
  from ${meetingMinutesRecipients} r
  where r.send_id = (select s.id from ${meetingMinutesSends} s where s.meeting_id = ${meetings.id} order by s.created_at desc, s.id desc limit 1))`;
/** The last change of any send's delivery: an open External minutes tab reads the send log again when it moves. */
const sendsUpdatedAt = sql<Date | null>`(select max(r.updated_at) from ${meetingMinutesRecipients} r where r.meeting_id = ${meetings.id})`.mapWith(meetingMinutesRecipients.updatedAt);
/** External minutes were sent: the meeting stays held (spec 4.3); owners and admins can still delete it (CD-518). */
const SENT_HOLDS = 'Minutes were sent to the customer, so this meeting stays held.';
/** A send still being delivered keeps the meeting (CD-518): the worker reads it to mail the minutes. */
const SENDING_KEEPS = 'Minutes for this meeting are still being sent. Try again once they have gone out.';


export const CreateMeeting = z
  .object(meetingFields)
  .refine((m) => new Date(m.endsAt).getTime() > new Date(m.startsAt).getTime(), { message: END_AFTER_START, path: ['endsAt'] })
  .refine((m) => !m.companyId || !!m.dealId, { message: PICK_DEAL, path: ['dealId'] })
  .refine((m) => !!m.companyId || !m.dealId, { message: INTERNAL_HAS_NO_DEAL, path: ['dealId'] })
  .refine((m) => !!m.companyId || !m.externalContactIds?.length, { message: INTERNAL_NO_CONTACTS, path: ['externalContactIds'] });
export const UpdateMeeting = nonEmptyPatch(z.object(meetingFields).partial());
export const CancelMeeting = z
  .object({ reason: optionalText(1000) })
  .nullish()
  .transform((v) => v ?? {});

const flag = z.enum(['1', 'true', '0', 'false']).transform((v) => v === '1' || v === 'true');
const enumList = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(values)).min(1));

export const MeetingsQuery = z
  .object({
    /** Meetings overlapping [from, to): starting before `to` and ending after `from`. */
    from: instant.optional(),
    to: instant.optional(),
    /** Organizer or internal participant. */
    userId: z.uuid().optional(),
    companyId: z.uuid().optional(),
    dealId: z.uuid().optional(),
    /** External participant. */
    contactId: z.uuid().optional(),
    type: enumList(MEETING_TYPES).optional(),
    status: enumList(MEETING_STATUSES).optional(),
    notClosed: flag.optional(),
    missingMinutes: flag.optional(),
    ids: IdList.optional(),
    sort: z.enum(['asc', 'desc']).default('asc'),
    limit: z.coerce.number().int().min(1).max(1000).default(500),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .refine((q) => !q.from || !q.to || new Date(q.from).getTime() < new Date(q.to).getTime(), { message: '"from" must be before "to"', path: ['to'] })
  .refine((q) => q.from || q.to || q.companyId || q.dealId || q.contactId || q.ids, {
    message: 'Give a period (from, to) or one of companyId, dealId, contactId, ids',
  });

/** The caller's own reminders of a meeting (CD-376): the whole list, at most 5. */
export const SetReminders = z.object({ reminders: z.array(REMINDER_INPUT).max(20) });

export type CreateMeeting = z.infer<typeof CreateMeeting>;
export type UpdateMeeting = z.infer<typeof UpdateMeeting>;
export type CancelMeeting = z.infer<typeof CancelMeeting>;
export type MeetingsQuery = z.infer<typeof MeetingsQuery>;
export type SetReminders = z.infer<typeof SetReminders>;

export interface ApiMeetingParticipant {
  id: string;
  kind: 'internal' | 'external';
  userId: string | null;
  contactId: string | null;
  name: string;
  email: string | null;
  /** The contact was deleted, or the member is no longer in the workspace. */
  deleted: boolean;
}

export interface ApiMeeting {
  id: string;
  title: string;
  type: MeetingType;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  agenda: string | null;
  /** Null for an internal meeting (CD-540). */
  companyId: string | null;
  companyName: string | null;
  dealId: string | null;
  dealTitle: string | null;
  dealOwnerUserId: string | null;
  organizerUserId: string | null;
  organizerName: string | null;
  status: MeetingStatus;
  cancelReason: string | null;
  heldAt: Date | null;
  cancelledAt: Date | null;
  notClosed: boolean;
  participants: ApiMeetingParticipant[];
  /** Recorded once the internal minutes have a summary (CD-132). */
  internalMinutes: 'missing' | 'recorded';
  /** The version of the minutes (null before anyone wrote them): an open minutes tab re-reads them when it changes. */
  minutesUpdatedAt: Date | null;
  /** The minutes' own language (CD-541, English or Srpski); null: the workspace's customer email language. */
  minutesLanguage: 'en' | 'sr' | null;
  /** The external minutes' latest send (CD-133): failed when any recipient failed, queued while any is queued. */
  externalDelivery: 'not_sent' | 'queued' | 'sent' | 'failed';
  /** The last change of a send's delivery (null before the first send): an open send log reads again when it moves. */
  sendsUpdatedAt: Date | null;
  /** The caller's own email reminders (CD-376), earliest first; nobody sees anyone else's. */
  myReminders: Reminder[];
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

type MeetingRow = typeof meetings.$inferSelect;
interface ListedRow {
  meeting: MeetingRow;
  companyName: string | null;
  dealTitle: string | null;
  dealOwnerUserId: string | null;
  organizerName: string | null;
  minutesRecorded: boolean;
  minutesUpdatedAt: Date | null;
  minutesLanguage: 'en' | 'sr' | null;
  externalDelivery: ApiMeeting['externalDelivery'];
  sendsUpdatedAt: Date | null;
}

/** Who a meeting's people are, checked against the workspace (members, contacts). */
interface People {
  members: Map<string, string>; // user id → name
  contacts: Map<string, { name: string; email: string | null }>;
}

/**
 * Meetings with customer companies (CD-130). Everyone in the workspace sees all meetings and can
 * create them; changing one takes an owner or admin, its organizer or an internal participant
 * (meeting-rules.ts). Every meeting has a deal of its company (CD-213) and writes its timeline
 * entries there in the same transaction: scheduled, held (which counts as contact with the
 * customer) and cancelled. Meetings saved without a deal before that stay readable (the check
 * constraint is NOT VALID), but any change to one needs an opportunity first ("Pick an opportunity", 400).
 *
 * Internal participants are emailed (with an .ics) by the worker, through "crm.meeting-invite" jobs
 * queued in the same transaction (CD-131): when someone else adds them to a planned meeting, and
 * when a planned meeting's time or place changes, it is cancelled or restored. Customers never
 * get these emails.
 */
@Injectable()
export class MeetingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly activities: ActivitiesService,
    private readonly changes: RecordHistoryService,
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
  ) {}

  list(ctx: TenantContext, query: MeetingsQuery) {
    const now = new Date();
    const filters: (SQL | undefined)[] = [];
    if (query.from) filters.push(gt(meetings.endsAt, new Date(query.from)));
    if (query.to) filters.push(lt(meetings.startsAt, new Date(query.to)));
    if (query.userId) {
      filters.push(
        or(
          eq(meetings.organizerUserId, query.userId),
          sql`exists (select 1 from ${meetingParticipants} p where p.meeting_id = ${meetings.id} and p.user_id = ${query.userId})`,
        ),
      );
    }
    if (query.companyId) filters.push(eq(meetings.companyId, query.companyId));
    if (query.dealId) filters.push(eq(meetings.dealId, query.dealId));
    if (query.contactId) filters.push(sql`exists (select 1 from ${meetingParticipants} p where p.meeting_id = ${meetings.id} and p.contact_id = ${query.contactId})`);
    if (query.type) filters.push(inArray(meetings.type, query.type));
    if (query.status) filters.push(inArray(meetings.status, query.status));
    if (query.notClosed) filters.push(eq(meetings.status, 'planned'), lt(meetings.endsAt, new Date(now.getTime() - NOT_CLOSED_AFTER_MS)));
    // Held without internal minutes: no summary written yet (CD-132).
    if (query.missingMinutes) filters.push(eq(meetings.status, 'held'), sql`not ${minutesRecorded}`);
    if (query.ids) filters.push(inArray(meetings.id, query.ids));
    const order = query.sort === 'desc' ? [desc(meetings.startsAt), desc(meetings.id)] : [asc(meetings.startsAt), asc(meetings.id)];

    return this.database.withTenant(ctx.tenantId, async (tx) => {
      const rows = await this.select(tx)
        .where(and(...filters))
        .orderBy(...order)
        .limit(query.limit + 1)
        .offset(query.offset);
      const page = rows.slice(0, query.limit);
      return { meetings: await this.present(tx, ctx, page, now), more: rows.length > query.limit };
    });
  }

  get(ctx: TenantContext, id: string): Promise<ApiMeeting> {
    return this.database.withTenant(ctx.tenantId, (tx) => this.load(tx, ctx, id));
  }

  /** New meetings are planned; the organizer defaults to the caller and is always an internal participant. */
  create(ctx: TenantContext, input: CreateMeeting): Promise<ApiMeeting> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const organizerUserId = input.organizerUserId ?? ctx.userId;
        if (input.companyId && input.dealId) await this.assertCompanyAndDeal(tx, input.companyId, input.dealId);
        const internal = [...new Set([organizerUserId, ...(input.internalUserIds ?? [])])];
        const found = await this.people(tx, ctx, internal, input.externalContactIds ?? []);
        if (!found.members.has(organizerUserId)) throw new BadRequestException('The organizer must be a member of this workspace');
        this.assertAllFound(found, internal, input.externalContactIds ?? []);

        const [row] = await tx
          .insert(meetings)
          .values({
            tenantId: ctx.tenantId,
            title: input.title,
            type: input.type,
            startsAt: new Date(input.startsAt),
            endsAt: new Date(input.endsAt),
            location: input.location ?? null,
            agenda: input.agenda ?? null,
            companyId: input.companyId,
            dealId: input.dealId,
            organizerUserId,
            createdByUserId: ctx.userId,
          })
          .returning();
        const meeting = row!;
        const { addedUserIds } = await this.syncParticipants(tx, ctx, meeting, organizerUserId, found, internal, input.externalContactIds ?? []);
        await this.invite(tx, ctx, meeting.id, 'added', addedUserIds);
        if (input.dealId) await this.activities.record(tx, ctx, input.dealId, { channel: 'MT', title: `Meeting scheduled · ${meeting.title}`, detail: await this.when(tx, ctx, meeting) });
        await this.audit.record(tx, ctx, { action: 'meeting.created', entityType: 'meeting', entityId: meeting.id });
        return this.load(tx, ctx, meeting.id);
      })
      .catch(mapDbError);
  }

  /**
   * Changes the fields sent; `internalUserIds` and `externalContactIds` replace the sets (the
   * organizer always stays). A cancelled meeting can't be changed until it is restored. With a
   * `version` (If-Match), a field someone else changed since then is a 409 conflict, as on deals.
   */
  update(ctx: TenantContext, id: string, input: UpdateMeeting, version?: Date): Promise<ApiMeeting> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const current = await this.lockForChange(tx, ctx, id, 'edit');
        if (version) await this.changes.assertNoConflict(tx, ctx, 'meeting', comparable(current), comparable(input), version);

        const startsAt = input.startsAt !== undefined ? new Date(input.startsAt) : current.startsAt;
        const endsAt = input.endsAt !== undefined ? new Date(input.endsAt) : current.endsAt;
        if (endsAt.getTime() <= startsAt.getTime()) throw new BadRequestException(END_AFTER_START);
        const companyId = input.companyId !== undefined ? input.companyId : current.companyId;
        // Made internal: the opportunity goes with the company (CD-540).
        const dealId = input.dealId !== undefined ? input.dealId : input.companyId === null ? null : current.dealId;
        if (companyId) {
          // A meeting saved without a deal before CD-213 needs one with its next change.
          if (!dealId) throw new BadRequestException(PICK_DEAL);
          // Another company takes another deal: the current one belongs to the old company (400).
          if (input.companyId !== undefined || input.dealId !== undefined) await this.assertCompanyAndDeal(tx, companyId, dealId);
        } else {
          if (dealId) throw new BadRequestException(INTERNAL_HAS_NO_DEAL);
          if (input.externalContactIds?.length) throw new BadRequestException(INTERNAL_NO_CONTACTS);
        }
        // Picking another organizer (e.g. after "Organizer left") is for owners and admins (spec 5.3).
        if (input.organizerUserId !== undefined && input.organizerUserId !== current.organizerUserId && ctx.role !== 'owner' && ctx.role !== 'admin') {
          throw new ForbiddenException('Only admins and owners can change the organizer');
        }
        const organizerUserId = input.organizerUserId ?? current.organizerUserId;

        const newMembers = [...(input.organizerUserId ? [input.organizerUserId] : []), ...(input.internalUserIds ?? [])];
        const found = await this.people(tx, ctx, newMembers, input.externalContactIds ?? []);
        if (input.organizerUserId && !found.members.has(input.organizerUserId)) throw new BadRequestException('The organizer must be a member of this workspace');
        this.assertAllFound(found, newMembers, input.externalContactIds ?? []);

        const { internalUserIds, ...fields } = input;
        // An internal meeting has no contacts: making one internal takes them off.
        const externalContactIds = companyId ? input.externalContactIds : current.companyId ? [] : input.externalContactIds;
        delete fields.externalContactIds;
        const patch: PgUpdateSetSource<typeof meetings> = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
        if (input.companyId === null) patch.dealId = null;
        if (input.startsAt !== undefined) patch.startsAt = startsAt;
        if (input.endsAt !== undefined) patch.endsAt = endsAt;
        // A planned meeting moved to another time or place: its participants' calendars get the new version.
        const planned = current.status === 'planned';
        const moved =
          planned &&
          (startsAt.getTime() !== current.startsAt.getTime() || endsAt.getTime() !== current.endsAt.getTime() || (input.location !== undefined && (input.location ?? null) !== current.location));
        if (moved) patch.icsSequence = sql`${meetings.icsSequence} + 1`;
        const after = { id, type: input.type ?? current.type, startsAt };
        const sync = internalUserIds
          ? await this.syncParticipants(tx, ctx, after, organizerUserId, found, internalUserIds, externalContactIds)
          : await this.syncParticipants(tx, ctx, after, organizerUserId, found, [], externalContactIds, true);
        // A change of people alone still moves the version, so the next If-Match is current.
        if (Object.keys(patch).length || sync.changed) await tx.update(meetings).set(Object.keys(patch).length ? patch : { updatedAt: new Date() }).where(eq(meetings.id, id));
        // A new start: the reminders count from it, sent ones too, but none whose time has passed (CD-376).
        if (startsAt.getTime() !== current.startsAt.getTime()) await skipPastReminders(tx, after, new Date());
        if (planned) {
          await this.invite(tx, ctx, id, 'added', sync.addedUserIds);
          if (moved) await this.invite(tx, ctx, id, 'updated', (await this.internalUserIds(tx, id)).filter((u) => !sync.addedUserIds.includes(u)));
        }
        await this.audit.record(tx, ctx, { action: 'meeting.updated', entityType: 'meeting', entityId: id, data: input });
        return this.load(tx, ctx, id);
      })
      .catch(mapDbError);
  }

  /** Planned → held, not before the start. On the deal: "Meeting held" at the start time, and last contact. */
  markHeld(ctx: TenantContext, id: string): Promise<ApiMeeting> {
    return this.changeStatus(ctx, id, 'held', { status: 'held', heldAt: new Date() }, async (tx, m) => {
      if (!m.dealId) return; // an internal meeting (CD-540), or one saved without a deal before CD-213
      const entry = { channel: 'MT' as const, title: `Meeting held · ${m.title}`, detail: await this.when(tx, ctx, m), occurredAt: m.startsAt };
      await this.activities.record(tx, ctx, m.dealId, entry, { countsAsContact: true });
    });
  }

  /** Planned → cancelled, with an optional reason. */
  cancel(ctx: TenantContext, id: string, input: CancelMeeting): Promise<ApiMeeting> {
    const reason = input.reason ?? null;
    return this.changeStatus(ctx, id, 'cancel', { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason, icsSequence: sql`${meetings.icsSequence} + 1` }, async (tx, m) => {
      await this.invite(tx, ctx, id, 'cancelled', await this.internalUserIds(tx, id));
      if (!m.dealId) return; // as above
      const when = await this.when(tx, ctx, m);
      await this.activities.record(tx, ctx, m.dealId, { channel: 'MT', title: `Meeting cancelled · ${m.title}`, detail: reason ? `${when}\nReason: ${reason}` : when });
    });
  }

  /** Held → planned ("Undo held"). Refused (409) once external minutes were sent (CD-133). */
  undoHeld(ctx: TenantContext, id: string): Promise<ApiMeeting> {
    return this.changeStatus(ctx, id, 'undo-held', { status: 'planned', heldAt: null }, undefined, async (tx) => {
      if (await this.minutesSent(tx, id)) throw new ConflictException(SENT_HOLDS);
    });
  }

  /** Cancelled → planned ("Restore"). The participants' calendars get it back (an update); "Meeting restored" on the deal (CD-222). */
  restore(ctx: TenantContext, id: string): Promise<ApiMeeting> {
    return this.changeStatus(ctx, id, 'restore', { status: 'planned', cancelledAt: null, cancelReason: null, icsSequence: sql`${meetings.icsSequence} + 1` }, async (tx, m) => {
      // The reminders whose time passed while it was cancelled don't go out late (CD-376).
      await skipPastReminders(tx, m, new Date());
      await this.invite(tx, ctx, id, 'updated', await this.internalUserIds(tx, id));
      if (!m.dealId) return; // as above
      await this.activities.record(tx, ctx, m.dealId, { channel: 'MT', title: `Meeting restored · ${m.title}`, detail: await this.when(tx, ctx, m) });
    });
  }

  /**
   * Replaces the caller's own reminders of a planned meeting (CD-376). Only the people on it
   * (organizer included) have reminders (403 for anyone else, owners and admins too); at most 5,
   * no two at the same time (400). One whose time has already passed is kept but never sent.
   */
  setReminders(ctx: TenantContext, id: string, input: SetReminders): Promise<ApiMeeting> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const [meeting] = await tx.select().from(meetings).where(eq(meetings.id, id)).for('update');
        if (!meeting) throw new NotFoundException('Meeting not found');
        if (!(await this.internalUserIds(tx, id)).includes(ctx.userId)) throw new ForbiddenException('Only the people on this meeting have reminders of it');
        if (meeting.status !== 'planned') throw new ConflictException('Reminders are only for planned meetings.');
        const error = remindersError(input.reminders);
        if (error) throw new BadRequestException(error);
        await replaceReminders(tx, ctx.tenantId, meeting, ctx.userId, input.reminders, new Date());
        return this.load(tx, ctx, id);
      })
      .catch(mapDbError);
  }

  /**
   * Owners and admins only (the route says so). Participants and minutes go with the meeting, and
   * so does the log of external minutes sent (CD-518): with it kept, a meeting whose minutes were
   * sent could never be deleted, and neither could its opportunity and company. The emails went
   * out already; their PDFs are removed once the delete has committed. While a send is still being
   * delivered the meeting stays (409), so the worker never mails the minutes of a deleted meeting.
   */
  async remove(ctx: TenantContext, id: string): Promise<void> {
    const files = await this.database
      .withTenant(ctx.tenantId, async (tx) => {
        // Locked, so a send can't start (its row references the meeting) until this is done.
        const [locked] = await tx.select({ id: meetings.id }).from(meetings).where(eq(meetings.id, id)).for('update');
        if (!locked) throw new NotFoundException('Meeting not found');
        const [sending] = await tx
          .select({ id: meetingMinutesRecipients.id })
          .from(meetingMinutesRecipients)
          .where(and(eq(meetingMinutesRecipients.meetingId, id), eq(meetingMinutesRecipients.status, 'queued')))
          .limit(1);
        if (sending) throw new ConflictException(SENDING_KEEPS);
        // A send's recipients go with it (foreign key cascade).
        const sends = await tx.delete(meetingMinutesSends).where(eq(meetingMinutesSends.meetingId, id)).returning({ key: meetingMinutesSends.pdfStorageKey });
        const [row] = await tx.delete(meetings).where(eq(meetings.id, id)).returning({ id: meetings.id, title: meetings.title, dealId: meetings.dealId });
        if (!row) throw new NotFoundException('Meeting not found');
        if (row.dealId) {
          // The deal's timeline drops the meeting's entries and says it was deleted (CD-479).
          // shortcut: entries are matched by the meeting's current title, so ones written before a rename stay; link activities to meetings if that matters.
          const titles = ['scheduled', 'held', 'cancelled', 'restored'].map((verb) => `Meeting ${verb} · ${row.title}`);
          await tx.delete(activities).where(and(eq(activities.dealId, row.dealId), eq(activities.channel, 'MT'), inArray(activities.title, titles)));
          await this.activities.record(tx, ctx, row.dealId, { channel: null, title: `Meeting deleted · ${row.title}`, detail: null });
        }
        await this.audit.record(tx, ctx, { action: 'meeting.deleted', entityType: 'meeting', entityId: id, data: { title: row.title, minutesSends: sends.length } });
        return sends.flatMap((x) => (x.key ? [x.key] : []));
      })
      .catch(mapDbError);
    // A file that can't be removed stays behind unreferenced; the meeting is deleted either way.
    for (const key of files) await this.storage.delete(ctx.tenantId, key).catch(() => undefined);
  }

  // ------------------------------------------------------------------ helpers

  private changeStatus(
    ctx: TenantContext,
    id: string,
    change: Exclude<MeetingChange, 'edit'>,
    set: PgUpdateSetSource<typeof meetings>,
    after?: (tx: Tx, meeting: MeetingRow) => Promise<void>,
    check?: (tx: Tx) => Promise<void>,
  ): Promise<ApiMeeting> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        await this.lockForChange(tx, ctx, id, change);
        await check?.(tx);
        const [row] = await tx.update(meetings).set(set).where(eq(meetings.id, id)).returning();
        await after?.(tx, row!);
        await this.audit.record(tx, ctx, { action: `meeting.${change}`, entityType: 'meeting', entityId: id, data: set.cancelReason ? { reason: set.cancelReason } : undefined });
        return this.load(tx, ctx, id);
      })
      .catch(mapDbError);
  }

  /**
   * Locks the meeting, then checks who is changing it (403) and that its status allows the change
   * (409). The minutes (MeetingMinutesService) use it too: same people, read-only when cancelled.
   */
  async lockForChange(tx: Tx, ctx: TenantContext, id: string, change: MeetingChange): Promise<MeetingRow> {
    const [meeting] = await tx.select().from(meetings).where(eq(meetings.id, id)).for('update');
    if (!meeting) throw new NotFoundException('Meeting not found');
    const internalUserIds = await this.internalUserIds(tx, id);
    if (!canManageMeeting(ctx, { organizerUserId: meeting.organizerUserId, internalUserIds })) {
      throw new ForbiddenException('Only its organizer, its internal participants, admins and owners can change this meeting');
    }
    const error = meetingChangeError(change, meeting, new Date());
    if (error) throw new ConflictException(error);
    return meeting;
  }

  /** Whether the meeting's external minutes were ever sent (CD-133). */
  private async minutesSent(tx: Tx, meetingId: string): Promise<boolean> {
    const [sent] = await tx.select({ id: meetingMinutesSends.id }).from(meetingMinutesSends).where(eq(meetingMinutesSends.meetingId, meetingId)).limit(1);
    return !!sent;
  }

  /** Whether the caller may change this meeting (and write its minutes): see canManageMeeting. */
  async mayChange(tx: Tx, ctx: TenantContext, meeting: { id: string; organizerUserId: string | null }): Promise<boolean> {
    return canManageMeeting(ctx, { organizerUserId: meeting.organizerUserId, internalUserIds: await this.internalUserIds(tx, meeting.id) });
  }

  /** The members on the meeting (organizer included). */
  private async internalUserIds(tx: Tx, meetingId: string): Promise<string[]> {
    const rows = await tx
      .select({ userId: meetingParticipants.userId })
      .from(meetingParticipants)
      .where(and(eq(meetingParticipants.meetingId, meetingId), eq(meetingParticipants.kind, 'internal')));
    return rows.flatMap((p) => (p.userId ? [p.userId] : []));
  }

  /**
   * Queues the email to each of these members but the caller, one job each (a retry never emails
   * the others twice). The worker decides at send time whether it still goes (meeting-jobs.ts).
   */
  private async invite(tx: Tx, ctx: TenantContext, meetingId: string, kind: InviteKind, userIds: readonly string[]) {
    for (const userId of new Set(userIds)) {
      if (userId === ctx.userId) continue;
      await this.jobs.send('crm.meeting-invite', { tenantId: ctx.tenantId, meetingId, userIds: [userId], actorUserId: ctx.userId, kind }, tx);
    }
  }

  /** The company must exist; the deal must exist and belong to that company (400 otherwise). */
  private async assertCompanyAndDeal(tx: Tx, companyId: string, dealId: string) {
    const [company] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId));
    if (!company) throw new BadRequestException('Company not found');
    const [deal] = await tx.select({ companyId: deals.companyId }).from(deals).where(eq(deals.id, dealId));
    if (!deal) throw new BadRequestException('Opportunity not found');
    if (deal.companyId !== companyId) throw new BadRequestException("The opportunity belongs to another company. Pick one of the meeting company's opportunities.");
  }

  /** Names of the given members (of this workspace only: users is global) and contacts. */
  private async people(tx: Tx, ctx: TenantContext, userIds: string[], contactIds: string[]): Promise<People> {
    const members = userIds.length
      ? await tx
          .select({ id: users.id, name: sql<string>`coalesce(${users.displayName}, ${users.email}, 'Member')` })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(eq(memberships.tenantId, ctx.tenantId), inArray(memberships.userId, userIds)))
      : [];
    const found = contactIds.length ? await tx.select({ id: contacts.id, name: contacts.fullName, email: contacts.email }).from(contacts).where(inArray(contacts.id, contactIds)) : [];
    return { members: new Map(members.map((m) => [m.id, m.name])), contacts: new Map(found.map((c) => [c.id, { name: c.name, email: c.email }])) };
  }

  private assertAllFound(found: People, userIds: string[], contactIds: string[]) {
    if (userIds.some((id) => !found.members.has(id))) throw new BadRequestException('Internal participants must be members of this workspace');
    if (contactIds.some((id) => !found.contacts.has(id))) throw new BadRequestException('Contact not found');
  }

  /**
   * Makes the meeting's people match: `internal` (always including the organizer) and, when given,
   * `external`. With `keepInternal`, only the organizer is added if missing and nobody is removed.
   * Rows of deleted contacts and former members (no id any more) are kept. Returns whether
   * anything changed, and the members added.
   */
  private async syncParticipants(
    tx: Tx,
    ctx: TenantContext,
    meeting: { id: string; type: MeetingType; startsAt: Date },
    organizerUserId: string | null,
    found: People,
    internal: string[],
    external: string[] | undefined,
    keepInternal = false,
  ): Promise<{ changed: boolean; addedUserIds: string[] }> {
    const meetingId = meeting.id;
    const existing = await tx.select().from(meetingParticipants).where(eq(meetingParticipants.meetingId, meetingId));
    const wantedUsers = new Set(internal);
    if (organizerUserId) wantedUsers.add(organizerUserId);
    const haveUsers = new Set(existing.flatMap((p) => (p.userId ? [p.userId] : [])));
    const haveContacts = new Set(existing.flatMap((p) => (p.contactId ? [p.contactId] : [])));
    const remove = existing.filter(
      (p) => (!keepInternal && p.userId && !wantedUsers.has(p.userId)) || (external !== undefined && p.contactId && !external.includes(p.contactId)),
    );
    const addUsers = [...wantedUsers].filter((id) => !haveUsers.has(id));
    const addContacts = (external ?? []).filter((id) => !haveContacts.has(id));
    if (remove.length) {
      await tx.delete(meetingParticipants).where(inArray(meetingParticipants.id, remove.map((p) => p.id)));
      await removeReminders(tx, meetingId, remove.flatMap((p) => (p.userId ? [p.userId] : [])));
    }
    // The organizer may have left the workspace's member list since: only add people we found.
    const rows = [
      ...addUsers.filter((id) => found.members.has(id)).map((userId) => ({ kind: 'internal' as const, userId, contactId: null, name: found.members.get(userId)!, email: null })),
      ...addContacts.map((contactId) => ({ kind: 'external' as const, userId: null, contactId, name: found.contacts.get(contactId)!.name, email: found.contacts.get(contactId)!.email })),
    ];
    if (rows.length) await tx.insert(meetingParticipants).values(rows.map((r) => ({ ...r, tenantId: ctx.tenantId, meetingId })));
    const addedUserIds = rows.flatMap((r) => (r.userId ? [r.userId] : []));
    // Each person added starts with the default reminders (CD-376).
    await addDefaultReminders(tx, ctx.tenantId, meeting, addedUserIds, new Date());
    return { changed: remove.length > 0 || rows.length > 0, addedUserIds };
  }

  /** "Tue 6 Oct 2026, 10:00–11:00 · <location>", in the workspace time zone, for the deal's timeline. */
  private async when(tx: Tx, ctx: TenantContext, m: Pick<MeetingRow, 'startsAt' | 'endsAt' | 'location'>): Promise<string> {
    // tenants is a platform table without RLS, so filter by the caller's tenant explicitly.
    const [workspace] = await tx.select({ timezone: tenants.timezone }).from(tenants).where(eq(tenants.id, ctx.tenantId));
    const when = formatTimeRange(m.startsAt, m.endsAt, workspace?.timezone ?? 'UTC');
    return m.location ? `${when} · ${m.location}` : when;
  }

  private select(tx: Tx) {
    return tx
      .select({
        meeting: meetings,
        companyName: companies.name,
        dealTitle: deals.title,
        dealOwnerUserId: deals.ownerUserId,
        organizerName: userNameOf(meetings.organizerUserId),
        minutesRecorded: sql<boolean>`${minutesRecorded}`,
        minutesUpdatedAt: sql<Date | null>`(select mm.updated_at from ${meetingMinutes} mm where mm.meeting_id = ${meetings.id})`.mapWith(meetingMinutes.updatedAt),
        minutesLanguage: sql<'en' | 'sr' | null>`(select mm.language from ${meetingMinutes} mm where mm.meeting_id = ${meetings.id})`,
        externalDelivery,
        sendsUpdatedAt,
      })
      .from(meetings)
      .leftJoin(companies, eq(companies.id, meetings.companyId))
      .leftJoin(deals, eq(deals.id, meetings.dealId));
  }

  /** One meeting as the API returns it (404 when it doesn't exist), inside a transaction. */
  async load(tx: Tx, ctx: TenantContext, id: string): Promise<ApiMeeting> {
    const rows = await this.select(tx).where(eq(meetings.id, id));
    if (!rows.length) throw new NotFoundException('Meeting not found');
    return (await this.present(tx, ctx, rows, new Date()))[0]!;
  }

  /**
   * Meetings as the API returns them, with their people: current names and emails while the
   * member or contact exists, the names saved on the meeting otherwise ("deleted"). The organizer
   * comes first, then the other members, then the contacts.
   */
  private async present(tx: Tx, ctx: TenantContext, rows: ListedRow[], now: Date): Promise<ApiMeeting[]> {
    if (!rows.length) return [];
    const people = await tx
      .select({
        participant: meetingParticipants,
        contactName: contacts.fullName,
        contactEmail: contacts.email,
        memberName: sql<string | null>`(select coalesce(u.display_name, u.email) from ${memberships} ms join ${users} u on u.id = ms.user_id where ms.tenant_id = ${ctx.tenantId} and ms.user_id = ${meetingParticipants.userId})`,
      })
      .from(meetingParticipants)
      .leftJoin(contacts, eq(contacts.id, meetingParticipants.contactId))
      .where(inArray(meetingParticipants.meetingId, rows.map((r) => r.meeting.id)))
      .orderBy(asc(meetingParticipants.createdAt), asc(meetingParticipants.name));
    const reminders = await remindersOf(tx, ctx.userId, rows.map((r) => r.meeting.id));
    const byMeeting = new Map<string, ApiMeetingParticipant[]>();
    for (const { participant: p, contactName, contactEmail, memberName } of people) {
      const internal = p.kind === 'internal';
      const live = internal ? !!memberName : !!contactName;
      const list = byMeeting.get(p.meetingId) ?? [];
      list.push({
        id: p.id,
        kind: p.kind,
        userId: p.userId,
        contactId: p.contactId,
        name: (internal ? memberName : contactName) ?? p.name,
        email: internal ? null : live ? contactEmail : p.email,
        deleted: !live,
      });
      byMeeting.set(p.meetingId, list);
    }
    return rows.map(({ meeting: m, companyName, dealTitle, dealOwnerUserId, organizerName, minutesRecorded: recorded, minutesUpdatedAt, minutesLanguage, externalDelivery: delivery, sendsUpdatedAt: sendsAt }) => {
      const rank = (p: ApiMeetingParticipant) => (p.kind === 'external' ? 2 : p.userId && p.userId === m.organizerUserId ? 0 : 1);
      const participants = (byMeeting.get(m.id) ?? []).sort((a, b) => rank(a) - rank(b));
      return {
        id: m.id,
        title: m.title,
        type: m.type,
        startsAt: m.startsAt,
        endsAt: m.endsAt,
        location: m.location,
        agenda: m.agenda,
        companyId: m.companyId,
        companyName,
        dealId: m.dealId,
        dealTitle: m.dealId ? dealTitle : null,
        dealOwnerUserId: m.dealId ? dealOwnerUserId : null,
        organizerUserId: m.organizerUserId,
        organizerName: m.organizerUserId ? organizerName : null,
        status: m.status,
        cancelReason: m.cancelReason,
        heldAt: m.heldAt,
        cancelledAt: m.cancelledAt,
        notClosed: isNotClosed(m, now),
        participants,
        internalMinutes: recorded ? 'recorded' : 'missing',
        minutesUpdatedAt,
        minutesLanguage: minutesLanguage ?? null,
        externalDelivery: delivery ?? 'not_sent',
        sendsUpdatedAt: sendsAt,
        myReminders: reminders.get(m.id) ?? [],
        createdByUserId: m.createdByUserId,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
      };
    });
  }
}

/**
 * Times as ISO strings on both sides, so the conflict check (RecordHistoryService) compares the
 * stored value with the one sent by value rather than by Date object.
 */
function comparable<T extends Record<string, unknown>>(record: T): T {
  const out: Record<string, unknown> = { ...record };
  for (const key of ['startsAt', 'endsAt']) {
    const v = out[key];
    if (v instanceof Date) out[key] = v.toISOString();
    else if (typeof v === 'string') out[key] = new Date(v).toISOString();
  }
  return out as T;
}
