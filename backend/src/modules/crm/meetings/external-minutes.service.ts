import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ENV, type Env } from '../../../infrastructure/config/config.module';
import { StorageService } from '../../../infrastructure/storage/storage.service';
import { AuditService } from '../../../shared/audit/audit.service';
import type { TenantContext } from '../../../shared/authorization';
import { DatabaseService, type Tx } from '../../../shared/database/database.service';
import { mapDbError } from '../../../shared/database/errors';
import {
  contacts,
  CUSTOMER_EMAIL_LANGUAGES,
  type CustomerEmailLanguage,
  type ExternalPrefill,
  type MinutesDeliveryStatus,
  type MinutesRecipientKind,
  meetingMinutes,
  meetingMinutesRecipients,
  meetingMinutesSends,
  meetingParticipants,
  meetings,
  memberships,
  tenants,
  users,
} from '../../../shared/database/schema';
import { JobsService } from '../../../shared/events/jobs.service';
import { nonEmptyPatch } from '../../../shared/validation/common';
import { ActivitiesService } from '../deals/activities.service';
import { userNameOf } from '../owner';
import { type ApiMeeting, MeetingsService } from './meetings.service';
import { type ExternalNextStep, externalNextSteps, type MinutesEmail, minutesEmail, minutesTemplate, nextStepsSection, prefillCheck, updateFromMeeting, withNextSteps } from './minutes-email';
import { minutesPdfFileName, renderMinutesPdf } from './minutes-pdf';

/** Limits of the external minutes (spec 7.1). */
export const EXTERNAL_BODY_MAX = 10_000;
export const EXTERNAL_SUBJECT_MAX = 300;
/** Recipients of one send, per kind. */
const RECIPIENTS_MAX = 50;

const ids = z
  .array(z.uuid())
  .max(RECIPIENTS_MAX)
  .transform((v) => [...new Set(v)]);

/** A save of the external text: the fields sent replace the stored ones. */
export const SaveExternalMinutes = nonEmptyPatch(
  z.object({
    subject: z.string().max(EXTERNAL_SUBJECT_MAX).optional(),
    body: z.string().max(EXTERNAL_BODY_MAX).optional(),
    /** This meeting's minutes language (CD-541): the email's fixed text and the PDF. A text nobody changed since the template follows it. */
    language: z.enum(CUSTOMER_EMAIL_LANGUAGES).optional(),
  }),
);
export type SaveExternalMinutes = z.infer<typeof SaveExternalMinutes>;

/**
 * Preview and send: the text, the contacts it goes to (external participants of the meeting with
 * an email) and the members copied. Strict: there is no field for typed addresses, and an unknown
 * field (`to: ["someone@…"]`) is refused rather than ignored.
 */
export const MinutesEmailRequest = z.strictObject({
  subject: z.string().trim().min(1, 'Write a subject').max(EXTERNAL_SUBJECT_MAX),
  body: z
    .string()
    .max(EXTERNAL_BODY_MAX)
    .refine((v) => v.trim().length > 0, 'Write the minutes before sending them'),
  toContactIds: z.array(z.uuid()).min(1, 'Pick at least one recipient').max(RECIPIENTS_MAX).transform((v) => [...new Set(v)]),
  ccUserIds: ids.default([]),
});
export type MinutesEmailRequest = z.infer<typeof MinutesEmailRequest>;

export interface ApiMinutesRecipient {
  id: string;
  kind: MinutesRecipientKind;
  contactId: string | null;
  userId: string | null;
  name: string;
  email: string;
  status: MinutesDeliveryStatus;
  error: string | null;
  sentAt: Date | null;
}

/** One send of the external minutes: an exact copy of what was sent, and each recipient's delivery. */
export interface ApiMinutesSend {
  id: string;
  meetingId: string;
  senderUserId: string | null;
  senderName: string;
  senderEmail: string;
  subject: string;
  body: string;
  language: CustomerEmailLanguage;
  /** The PDF this send attached (CD-378), downloadable from the send log; null for sends before it. */
  pdfFileName: string | null;
  /** Its size in bytes (CD-541); null for sends before it was kept. */
  pdfBytes: number | null;
  /** failed when any recipient failed, queued while any is still queued, else sent. */
  status: MinutesDeliveryStatus;
  recipients: ApiMinutesRecipient[];
  createdAt: Date;
}

export interface ApiExternalMinutes {
  subject: string;
  body: string;
  /** The template was filled in (the first time someone opened the tab). */
  prefilled: boolean;
  /** The version (If-Match) of the external text; null before it was written. */
  updatedAt: Date | null;
  updatedByName: string | null;
  /** The language of the email's fixed text and the PDF: the meeting's (CD-541), else the workspace's customer email language. */
  language: CustomerEmailLanguage;
  lastSend: ApiMinutesSend | null;
  /** The text differs from what was last sent. */
  changedSinceLastSend: boolean;
  /**
   * The meeting changed since the template filled in the text, which someone has changed since
   * (CD-222): 'time' when it moved, 'details' for its place, title or people. null otherwise.
   */
  meetingChanged: 'time' | 'details' | null;
  /**
   * The internal minutes' next steps the email adds after the text (CD-374), as they are now,
   * with the owner's display name and the due date.
   */
  nextSteps: ExternalNextStep[];
  /** Those steps as the section the email adds (`nextStepsSection`, in the customer email language); empty when none. */
  nextStepsText: string;
}

/** The aggregate status of one send's recipients. */
export const deliveryOf = (statuses: readonly MinutesDeliveryStatus[]): MinutesDeliveryStatus =>
  statuses.includes('failed') ? 'failed' : statuses.includes('queued') ? 'queued' : 'sent';

const usableEmail = (email: string | null | undefined): email is string => !!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
const subjectLine = (subject: string) => subject.replace(/[\r\n]+/g, ' ').trim();

interface Prepared {
  meeting: typeof meetings.$inferSelect;
  email: MinutesEmail;
  to: { contactId: string; name: string; email: string }[];
  cc: { userId: string; name: string; email: string }[];
  sender: { name: string; email: string };
  language: CustomerEmailLanguage;
  /** The body as sent: the external text, then the next steps (CD-374). */
  body: string;
  /** The next steps in that body: the PDF's table (CD-378). */
  steps: ExternalNextStep[];
}

/** A PDF to download: its file name and bytes. */
export interface MinutesPdfFile {
  name: string;
  content: Buffer;
}

/**
 * The external minutes of a meeting (CD-133): a separate text for the customer, prefilled once
 * from a template, and sent by email to the meeting's external participants who have an email
 * (CC: workspace members). Only a held meeting's minutes are sent; the people who may change the
 * meeting send them and write the text (organizer, internal participants, admins, owners).
 *
 * A send stores an exact copy of the email's text and one row per recipient (queued), writes the
 * deal timeline's "Minutes sent" (and last contact) and queues "crm.meeting-minutes-email", all
 * in one transaction. The worker sends one email to the recipients still queued (contacts in To,
 * members in Cc) and marks each sent or failed; Retry queues the failed ones again.
 *
 * The internal minutes never reach the email: `minutesEmail` only takes the external text and
 * facts about the sender and the workspace. They are read here only for the template and "Copy
 * from internal minutes", which return text for the user to edit, and for the next steps
 * (CD-374), which `withNextSteps` adds after the text when the email is made.
 */
@Injectable()
export class ExternalMinutesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly meetings: MeetingsService,
    private readonly activities: ActivitiesService,
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * The external text. The first time someone who may change the meeting opens it once the meeting
   * is held, it is filled from the template (and that is remembered); after that nothing is copied
   * from the internal minutes automatically. A read-only viewer, or a read before the meeting is
   * held, gets the text as it is (empty, not prefilled) and fixes nothing in place.
   *
   * The template is built from the meeting as it is then. When the meeting moved (or its place or
   * people changed) since, a text nobody changed is filled in again; one somebody changed is kept,
   * and `meetingChanged` says so ("Update from meeting", CD-222).
   */
  getExternal(ctx: TenantContext, meetingId: string): Promise<ApiExternalMinutes> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const [meeting] = await tx.select({ id: meetings.id, status: meetings.status, organizerUserId: meetings.organizerUserId }).from(meetings).where(eq(meetings.id, meetingId));
        if (!meeting) throw new NotFoundException('Meeting not found');
        const [existing] = await tx.select({ prefilledAt: meetingMinutes.externalPrefilledAt }).from(meetingMinutes).where(eq(meetingMinutes.meetingId, meetingId));
        if (meeting.status === 'held' && (await this.meetings.mayChange(tx, ctx, meeting))) {
          if (!existing) await tx.insert(meetingMinutes).values({ tenantId: ctx.tenantId, meetingId }).onConflictDoNothing({ target: [meetingMinutes.tenantId, meetingMinutes.meetingId] });
          const row = await this.lockMinutes(tx, meetingId);
          if (row && !row.externalPrefilledAt) {
            const filled = await this.template(tx, ctx, meetingId);
            const now = new Date();
            await tx
              .update(meetingMinutes)
              .set({ externalSubject: filled.subject, externalBody: filled.body, externalPrefill: filled, externalPrefilledAt: now, externalUpdatedAt: now })
              .where(eq(meetingMinutes.id, row.id));
          } else if (row?.externalPrefilledAt) {
            await this.refillIfMoved(tx, ctx, row);
          }
        }
        return this.present(tx, ctx, meetingId);
      })
      .catch(mapDbError);
  }

  /**
   * Saves the subject and/or body. With If-Match (the text's `updatedAt`; the epoch before it
   * was written), a change someone else made since then to a part sent here is a 409 conflict.
   */
  saveExternal(ctx: TenantContext, meetingId: string, input: SaveExternalMinutes, version?: Date): Promise<ApiExternalMinutes> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        await this.meetings.lockForChange(tx, ctx, meetingId, 'edit');
        let row = await this.lockMinutes(tx, meetingId);
        // Another language (CD-541): stored first, so the template below speaks it.
        let refilled: { externalSubject?: string; externalBody?: string; externalPrefill?: ExternalPrefill } = {};
        if (input.language !== undefined && input.language !== row?.language) {
          if (row) await tx.update(meetingMinutes).set({ language: input.language }).where(eq(meetingMinutes.id, row.id));
          else await tx.insert(meetingMinutes).values({ tenantId: ctx.tenantId, meetingId, language: input.language });
          row = await this.lockMinutes(tx, meetingId);
          // The parts nobody changed since the template filled them in follow the language. A body
          // written below the template's lines (date, place, people) keeps that text and gets those
          // lines in the new language, as "Update from meeting" does, so the basis stays the text's
          // (Bugbot on #267: else a later "Update from meeting" would replace the whole body).
          if (row?.externalPrefill) {
            const basis = row.externalPrefill;
            const now = await this.template(tx, ctx, meetingId);
            const subject = row.externalSubject ?? '';
            const body = row.externalBody ?? '';
            const keepsBody = input.body !== undefined;
            refilled = {
              ...(input.subject === undefined && subject === basis.subject ? { externalSubject: now.subject } : {}),
              ...(keepsBody ? {} : body === basis.body ? { externalBody: now.body } : body.startsWith(basis.headBody) ? { externalBody: now.headBody + body.slice(basis.headBody.length) } : {}),
              externalPrefill: now,
            };
          }
        }
        const fields = {
          ...(input.subject !== undefined ? { externalSubject: input.subject } : {}),
          ...(input.body !== undefined ? { externalBody: input.body } : {}),
        };
        if (row && version && row.externalUpdatedAt && row.externalUpdatedAt.getTime() > version.getTime() && row.externalUpdatedByUserId !== ctx.userId) {
          const changed = (Object.keys(fields) as (keyof typeof fields)[]).filter((k) => (row[k] ?? '') !== fields[k]);
          if (changed.length) await this.conflict(tx, row, changed);
        }
        const now = new Date();
        // Only the language changed. When that changed the text, it is the switcher's edit: the version
        // moves and they are its writer, so their own editor's next save (still on the version before)
        // isn't taken for someone else's and its draft isn't thrown away (Bugbot on #267). Otherwise the
        // text, its version and its writer stay; only the basis follows the language.
        if (!Object.keys(fields).length) {
          const textChanged = refilled.externalSubject !== undefined || refilled.externalBody !== undefined;
          if (row && (textChanged || refilled.externalPrefill))
            await tx
              .update(meetingMinutes)
              .set({ ...refilled, ...(textChanged ? { externalUpdatedAt: now, externalUpdatedByUserId: ctx.userId } : {}) })
              .where(eq(meetingMinutes.id, row.id));
          await this.audit.record(tx, ctx, { action: 'meeting.external_minutes_updated', entityType: 'meeting', entityId: meetingId, data: { fields: ['language'] } });
          return this.present(tx, ctx, meetingId);
        }
        const set = { ...refilled, ...fields, externalUpdatedAt: now, externalUpdatedByUserId: ctx.userId };
        // Written before anyone opened it: the template no longer applies.
        if (row) await tx.update(meetingMinutes).set({ ...set, externalPrefilledAt: row.externalPrefilledAt ?? now }).where(eq(meetingMinutes.id, row.id));
        else await tx.insert(meetingMinutes).values({ ...set, tenantId: ctx.tenantId, meetingId, externalPrefilledAt: now });
        await this.audit.record(tx, ctx, { action: 'meeting.external_minutes_updated', entityType: 'meeting', entityId: meetingId, data: { fields: Object.keys(input) } });
        return this.present(tx, ctx, meetingId);
      })
      .catch(mapDbError);
  }

  /** "Copy from internal minutes": the template made from the internal minutes as they are now. Nothing is saved. */
  copyInternal(ctx: TenantContext, meetingId: string): Promise<{ subject: string; body: string }> {
    return this.database.withTenant(ctx.tenantId, async (tx) => {
      const { subject, body } = await this.template(tx, ctx, meetingId);
      return { subject, body };
    });
  }

  /**
   * "Update from meeting" (CD-222): the date, place and participants in the text as the meeting is
   * now, keeping what was written below them (or the whole template again when those lines were
   * changed). Saved like an edit by the caller.
   */
  updateFromMeeting(ctx: TenantContext, meetingId: string): Promise<ApiExternalMinutes> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        await this.meetings.lockForChange(tx, ctx, meetingId, 'edit');
        const row = await this.lockMinutes(tx, meetingId);
        const now = await this.template(tx, ctx, meetingId);
        const text = updateFromMeeting({ subject: row?.externalSubject ?? '', body: row?.externalBody ?? '' }, row?.externalPrefill ?? null, now);
        const at = new Date();
        const set = { externalSubject: text.subject, externalBody: text.body, externalPrefill: now, externalUpdatedAt: at, externalUpdatedByUserId: ctx.userId };
        if (row) await tx.update(meetingMinutes).set({ ...set, externalPrefilledAt: row.externalPrefilledAt ?? at }).where(eq(meetingMinutes.id, row.id));
        else await tx.insert(meetingMinutes).values({ ...set, tenantId: ctx.tenantId, meetingId, externalPrefilledAt: at });
        await this.audit.record(tx, ctx, { action: 'meeting.external_minutes_updated', entityType: 'meeting', entityId: meetingId, data: { fields: ['subject', 'body'], fromMeeting: true } });
        return this.present(tx, ctx, meetingId);
      })
      .catch(mapDbError);
  }

  /** The email exactly as Send would send it now (same checks as sending). */
  preview(ctx: TenantContext, meetingId: string, input: MinutesEmailRequest): Promise<MinutesEmail> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => (await this.prepare(tx, ctx, meetingId, input)).email)
      .catch(mapDbError);
  }

  /**
   * Records the send and queues the email; the worker delivers it. The PDF (CD-378) is made here,
   * once, and stored with the send: the email attaches it, a retry attaches the same file, and the
   * send log downloads it. It is removed again when the send isn't recorded.
   */
  send(ctx: TenantContext, meetingId: string, input: MinutesEmailRequest): Promise<ApiMinutesSend> {
    const sendId = randomUUID();
    const pdfKey = `meeting-minutes/${sendId}.pdf`;
    let stored = false;
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const p = await this.prepare(tx, ctx, meetingId, input);
        const pdf = await this.pdf(tx, ctx, meetingId, { subject: p.email.subject, summary: input.body, steps: p.steps });
        await this.storage.putBuffer(ctx.tenantId, pdfKey, pdf.content);
        stored = true;
        await tx.insert(meetingMinutesSends).values({
            id: sendId,
            tenantId: ctx.tenantId,
            meetingId,
            senderUserId: ctx.userId,
            senderName: p.sender.name,
            senderEmail: p.sender.email,
            subject: p.email.subject,
            body: p.body,
            language: p.language,
            pdfStorageKey: pdfKey,
            pdfFileName: pdf.name,
            pdfBytes: pdf.content.length,
          });
        await tx.insert(meetingMinutesRecipients).values([
          ...p.to.map((r) => ({ tenantId: ctx.tenantId, sendId, meetingId, kind: 'to' as const, contactId: r.contactId, userId: null, name: r.name, email: r.email })),
          ...p.cc.map((r) => ({ tenantId: ctx.tenantId, sendId, meetingId, kind: 'cc' as const, contactId: null, userId: r.userId, name: r.name, email: r.email })),
        ]);
        if (p.meeting.dealId) {
          const list = (people: { name: string; email: string }[]) => people.map((r) => `${r.name} (${r.email})`).join(', ');
          const detail = [`To: ${list(p.to)}`, p.cc.length ? `Cc: ${list(p.cc)}` : null, `Subject: ${p.email.subject}`].filter(Boolean).join('\n');
          await this.activities.record(tx, ctx, p.meeting.dealId, { channel: 'EM', title: `Minutes sent · ${p.meeting.title}`, detail }, { countsAsContact: true });
        }
        await this.jobs.send('crm.meeting-minutes-email', { tenantId: ctx.tenantId, sendId }, tx);
        await this.audit.record(tx, ctx, { action: 'meeting.minutes_sent', entityType: 'meeting', entityId: meetingId, data: { sendId, to: p.to.length, cc: p.cc.length } });
        return (await this.loadSends(tx, meetingId, sendId))[0]!;
      })
      .catch(async (err: unknown) => {
        if (stored) await this.storage.delete(ctx.tenantId, pdfKey).catch(() => undefined);
        return mapDbError(err);
      });
  }

  /**
   * "Download PDF" on the External minutes tab (CD-378): the PDF of the saved text and the next
   * steps as they are now, the same a send right now would attach. Every member who reads the meeting.
   */
  draftPdf(ctx: TenantContext, meetingId: string): Promise<MinutesPdfFile> {
    return this.database.withTenant(ctx.tenantId, async (tx) => {
      const [row] = await tx.select({ subject: meetingMinutes.externalSubject, body: meetingMinutes.externalBody }).from(meetingMinutes).where(eq(meetingMinutes.meetingId, meetingId));
      return this.pdf(tx, ctx, meetingId, { subject: subjectLine(row?.subject ?? ''), summary: row?.body ?? '', steps: await this.externalSteps(tx, ctx, meetingId) });
    });
  }

  /** The PDF a send attached (CD-378), exactly as it went out. 404 for a send before PDFs. */
  async sendPdf(ctx: TenantContext, meetingId: string, sendId: string): Promise<MinutesPdfFile> {
    const [send] = await this.database.withTenant(ctx.tenantId, (tx) =>
      tx
        .select({ key: meetingMinutesSends.pdfStorageKey, name: meetingMinutesSends.pdfFileName })
        .from(meetingMinutesSends)
        .where(and(eq(meetingMinutesSends.id, sendId), eq(meetingMinutesSends.meetingId, meetingId))),
    );
    if (!send) throw new NotFoundException('Send not found');
    if (!send.key) throw new NotFoundException('This send went out before minutes had a PDF');
    return { name: send.name ?? 'Minutes.pdf', content: await this.storage.getBuffer(ctx.tenantId, send.key) };
  }

  /** Every send of the meeting, newest first. */
  listSends(ctx: TenantContext, meetingId: string): Promise<ApiMinutesSend[]> {
    return this.database.withTenant(ctx.tenantId, async (tx) => {
      const [meeting] = await tx.select({ id: meetings.id }).from(meetings).where(eq(meetings.id, meetingId));
      if (!meeting) throw new NotFoundException('Meeting not found');
      return this.loadSends(tx, meetingId);
    });
  }

  /** Queues the recipients of a send that failed again (only those). 409 when none failed. */
  retry(ctx: TenantContext, meetingId: string, sendId: string): Promise<ApiMinutesSend> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        await this.meetings.lockForChange(tx, ctx, meetingId, 'edit');
        const [send] = await tx
          .select({ id: meetingMinutesSends.id })
          .from(meetingMinutesSends)
          .where(and(eq(meetingMinutesSends.id, sendId), eq(meetingMinutesSends.meetingId, meetingId)));
        if (!send) throw new NotFoundException('Send not found');
        const again = await tx
          .update(meetingMinutesRecipients)
          .set({ status: 'queued', error: null, updatedAt: new Date() })
          .where(and(eq(meetingMinutesRecipients.sendId, sendId), eq(meetingMinutesRecipients.status, 'failed')))
          .returning({ id: meetingMinutesRecipients.id });
        if (!again.length) throw new ConflictException('Nothing to retry: no recipient of this send failed.');
        await this.jobs.send('crm.meeting-minutes-email', { tenantId: ctx.tenantId, sendId }, tx);
        await this.audit.record(tx, ctx, { action: 'meeting.minutes_retried', entityType: 'meeting', entityId: meetingId, data: { sendId, recipients: again.length } });
        return (await this.loadSends(tx, meetingId, sendId))[0]!;
      })
      .catch(mapDbError);
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Checks a preview or send and builds the email: the meeting is held (409) and the caller may
   * change it (403); every recipient is an external participant of this meeting with an email
   * (400); every CC is a member of the workspace with an email (400).
   */
  private async prepare(tx: Tx, ctx: TenantContext, meetingId: string, input: MinutesEmailRequest): Promise<Prepared> {
    const meeting = await this.meetings.lockForChange(tx, ctx, meetingId, 'edit');
    if (meeting.status !== 'held') throw new ConflictException('Minutes can only be sent for a held meeting. Mark it as held first.');
    if (!meeting.companyId) throw new ConflictException('An internal meeting has no external minutes: nobody from a client takes part.');

    const external = await tx
      .select({ contactId: meetingParticipants.contactId, name: contacts.fullName, email: contacts.email })
      .from(meetingParticipants)
      .innerJoin(contacts, eq(contacts.id, meetingParticipants.contactId))
      .where(and(eq(meetingParticipants.meetingId, meetingId), eq(meetingParticipants.kind, 'external')));
    const byContact = new Map(external.map((c) => [c.contactId!, c]));
    const to = input.toContactIds.map((id) => {
      const c = byContact.get(id);
      if (!c) throw new BadRequestException("Minutes go only to this meeting's external participants");
      if (!usableEmail(c.email)) throw new BadRequestException(`${c.name} has no email address`);
      return { contactId: id, name: c.name, email: c.email.trim() };
    });

    const members = input.ccUserIds.length
      ? await tx
          .select({ userId: users.id, name: sql<string>`coalesce(${users.displayName}, ${users.email}, 'Member')`, email: users.email })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(eq(memberships.tenantId, ctx.tenantId), inArray(memberships.userId, input.ccUserIds)))
      : [];
    if (members.length !== input.ccUserIds.length) throw new BadRequestException('CC recipients must be members of this workspace');
    const byMember = new Map(members.map((m) => [m.userId, m]));
    const cc = input.ccUserIds.map((id) => {
      const m = byMember.get(id)!;
      if (!usableEmail(m.email)) throw new BadRequestException(`${m.name} has no email address`);
      return { userId: id, name: m.name, email: m.email.trim() };
    });

    const [me] = await tx.select({ name: sql<string>`coalesce(${users.displayName}, ${users.email}, 'Member')`, email: users.email }).from(users).where(eq(users.id, ctx.userId));
    if (!me || !usableEmail(me.email)) throw new BadRequestException('Your account has no email address for the customer to reply to');
    const sender = { name: me.name, email: me.email.trim() };
    // tenants is a platform table without RLS, so filter by the caller's tenant explicitly.
    const [workspace] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, ctx.tenantId));
    const language = await this.languageOf(tx, ctx, meetingId);
    const steps = await this.externalSteps(tx, ctx, meetingId);
    const body = withNextSteps(input.body, steps, language);
    // The send keeps the whole body, next steps included, within the same limit as the text (CD-374).
    if (body.length > EXTERNAL_BODY_MAX)
      throw new BadRequestException(`The minutes and the next steps together are too long (${body.length.toLocaleString('en-US')} of ${EXTERNAL_BODY_MAX.toLocaleString('en-US')} characters). Shorten the text or the next steps.`);

    const email = minutesEmail({
      language,
      subject: input.subject,
      body,
      workspaceName: workspace?.name ?? 'Pultly',
      sender,
      mailFrom: this.env.MAIL_FROM,
      to: to.map(({ name, email }) => ({ name, email })),
      cc: cc.map(({ name, email }) => ({ name, email })),
    });
    return { meeting, email, to, cc, sender, language, body, steps };
  }

  /**
   * The minutes PDF (CD-378) of this text and these next steps, with the meeting and the workspace
   * (name, language, time zone, logo) as they are now. 404 when the meeting doesn't exist.
   */
  private async pdf(tx: Tx, ctx: TenantContext, meetingId: string, text: { subject: string; summary: string; steps: ExternalNextStep[] }): Promise<MinutesPdfFile> {
    const meeting = await this.meetings.load(tx, ctx, meetingId);
    // tenants is a platform table without RLS, so filter by the caller's tenant explicitly.
    const [workspace] = await tx
      .select({ name: tenants.name, timezone: tenants.timezone, logoKey: tenants.logoStorageKey })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId));
    const timeZone = workspace?.timezone ?? 'UTC';
    const language = await this.languageOf(tx, ctx, meetingId);
    // A logo file that went missing leaves the name alone in the header rather than failing the minutes.
    const logo = workspace?.logoKey ? await this.storage.getBuffer(ctx.tenantId, workspace.logoKey).catch(() => null) : null;
    const content = await renderMinutesPdf({
      language,
      timeZone,
      workspaceName: workspace?.name ?? '',
      logo,
      subject: text.subject,
      meeting: {
        title: meeting.title,
        type: meeting.type,
        startsAt: new Date(meeting.startsAt),
        endsAt: new Date(meeting.endsAt),
        location: meeting.location,
        companyName: meeting.companyName ?? '',
        organizerName: meeting.organizerName,
        internalNames: meeting.participants.filter((p) => p.kind === 'internal').map((p) => p.name),
        externalNames: meeting.participants.filter((p) => p.kind === 'external').map((p) => p.name),
      },
      summary: text.summary,
      nextSteps: text.steps,
    });
    return { name: minutesPdfFileName(meeting.title, new Date(meeting.startsAt), timeZone), content };
  }

  /**
   * The template from the meeting and its internal minutes as they are now (spec 7.1), with what it
   * was made from: the meeting's time, and the subject and body from the meeting alone (CD-222).
   */
  private async template(tx: Tx, ctx: TenantContext, meetingId: string): Promise<ExternalPrefill> {
    const meeting: ApiMeeting = await this.meetings.load(tx, ctx, meetingId);
    const [workspace] = await tx
      .select({ name: tenants.name, timezone: tenants.timezone })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId));
    const [internal] = await tx.select({ agreements: meetingMinutes.agreements }).from(meetingMinutes).where(eq(meetingMinutes.meetingId, meetingId));
    const facts = {
      language: await this.languageOf(tx, ctx, meetingId),
      timeZone: workspace?.timezone ?? 'UTC',
      workspaceName: workspace?.name ?? '',
      meeting,
      internalNames: meeting.participants.filter((p) => p.kind === 'internal').map((p) => p.name),
      externalNames: meeting.participants.filter((p) => p.kind === 'external').map((p) => p.name),
    };
    const filled = minutesTemplate({ ...facts, agreements: internal?.agreements ?? '' });
    const head = minutesTemplate({ ...facts, agreements: '' });
    return {
      startsAt: new Date(meeting.startsAt).toISOString(),
      endsAt: new Date(meeting.endsAt).toISOString(),
      headSubject: head.subject.slice(0, EXTERNAL_SUBJECT_MAX),
      headBody: head.body.slice(0, EXTERNAL_BODY_MAX),
      subject: filled.subject.slice(0, EXTERNAL_SUBJECT_MAX),
      body: filled.body.slice(0, EXTERNAL_BODY_MAX),
    };
  }

  /**
   * The next steps of the internal minutes that go to the customer (CD-374), with their owners'
   * display names only: the customer never gets a member's email address. Members of this
   * workspace only: an owner who left since is listed without a name.
   */
  private async externalSteps(tx: Tx, ctx: TenantContext, meetingId: string): Promise<ExternalNextStep[]> {
    const [internal] = await tx.select({ nextSteps: meetingMinutes.nextSteps }).from(meetingMinutes).where(eq(meetingMinutes.meetingId, meetingId));
    const steps = internal?.nextSteps ?? [];
    const ownerIds = [...new Set(steps.flatMap((s) => (s.ownerUserId ? [s.ownerUserId] : [])))];
    const owners = ownerIds.length
      ? await tx
          .select({ id: users.id, name: users.displayName })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(eq(memberships.tenantId, ctx.tenantId), inArray(memberships.userId, ownerIds)))
      : [];
    // A client owner (CD-541) by the contact's name.
    const contactIds = [...new Set(steps.flatMap((s) => (s.ownerContactId ? [s.ownerContactId] : [])))];
    const clients = contactIds.length ? await tx.select({ id: contacts.id, name: contacts.fullName }).from(contacts).where(inArray(contacts.id, contactIds)) : [];
    return externalNextSteps({ nextSteps: steps }, new Map([...owners, ...clients].flatMap((o) => (o.name ? [[o.id, o.name] as const] : []))));
  }

  /** A text nobody changed since the template filled it in follows the meeting when it moved (CD-222). */
  private async refillIfMoved(tx: Tx, ctx: TenantContext, row: typeof meetingMinutes.$inferSelect): Promise<void> {
    const now = await this.template(tx, ctx, row.meetingId);
    const [sent] = await tx.select({ id: meetingMinutesSends.id }).from(meetingMinutesSends).where(eq(meetingMinutesSends.meetingId, row.meetingId)).limit(1);
    const text = { subject: row.externalSubject ?? '', body: row.externalBody ?? '' };
    // Before the basis was kept, a text nobody saved has no writer: the template wrote it.
    const check = prefillCheck(text, row.externalPrefill, now, { sent: !!sent, untouched: !row.externalUpdatedByUserId });
    if (check !== 'refill') return;
    await tx
      .update(meetingMinutes)
      .set({ externalSubject: now.subject, externalBody: now.body, externalPrefill: now, externalUpdatedAt: new Date() })
      .where(eq(meetingMinutes.id, row.id));
  }

  private async lockMinutes(tx: Tx, meetingId: string) {
    const [row] = await tx.select().from(meetingMinutes).where(eq(meetingMinutes.meetingId, meetingId)).for('update');
    return row;
  }

  /** The 409 of a conflicting edit, in the shape the app shows ("… It now says …"). */
  private async conflict(tx: Tx, row: typeof meetingMinutes.$inferSelect, fields: ('externalSubject' | 'externalBody')[]): Promise<never> {
    const [who] = row.externalUpdatedByUserId
      ? await tx
          .select({ name: sql<string>`coalesce(${users.displayName}, ${users.email})` })
          .from(users)
          .where(eq(users.id, row.externalUpdatedByUserId))
      : [];
    const name = who?.name ?? 'Someone';
    const parts = fields.map((f) => (f === 'externalSubject' ? 'the subject' : 'the text'));
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      message: `${name} changed the external minutes while you were editing. Your change to ${parts.join(' and ')} wasn't saved.`,
      conflicts: fields.map((f) => ({ field: f === 'externalSubject' ? 'subject' : 'body', value: row[f] ?? '', label: null, changedBy: name, changedAt: row.externalUpdatedAt })),
    });
  }

  private async present(tx: Tx, ctx: TenantContext, meetingId: string): Promise<ApiExternalMinutes> {
    const [row] = await tx
      .select({
        subject: meetingMinutes.externalSubject,
        body: meetingMinutes.externalBody,
        prefilledAt: meetingMinutes.externalPrefilledAt,
        prefill: meetingMinutes.externalPrefill,
        updatedAt: meetingMinutes.externalUpdatedAt,
        updatedByName: userNameOf(meetingMinutes.externalUpdatedByUserId),
      })
      .from(meetingMinutes)
      .where(eq(meetingMinutes.meetingId, meetingId));
    const [lastSend] = await this.loadSends(tx, meetingId, undefined, 1);
    const subject = row?.subject ?? '';
    const body = row?.body ?? '';
    const nextSteps = await this.externalSteps(tx, ctx, meetingId);
    const language = await this.languageOf(tx, ctx, meetingId);
    let meetingChanged: ApiExternalMinutes['meetingChanged'] = null;
    if (row?.prefill) {
      const now = await this.template(tx, ctx, meetingId);
      if (prefillCheck({ subject, body }, row.prefill, now, { sent: !!lastSend, untouched: false }) === 'stale')
        meetingChanged = row.prefill.startsAt !== now.startsAt || row.prefill.endsAt !== now.endsAt ? 'time' : 'details';
    }
    return {
      subject,
      body,
      prefilled: !!row?.prefilledAt,
      updatedAt: row?.updatedAt ?? null,
      updatedByName: row?.updatedAt ? (row.updatedByName ?? null) : null,
      language,
      lastSend: lastSend ?? null,
      changedSinceLastSend: !!lastSend && (lastSend.subject !== subjectLine(subject) || lastSend.body !== withNextSteps(body, nextSteps, language)),
      meetingChanged,
      nextSteps,
      nextStepsText: nextStepsSection(nextSteps, language),
    };
  }

  /** The meeting's minutes language (CD-541), else the workspace's customer email language. */
  private async languageOf(tx: Tx, ctx: TenantContext, meetingId: string): Promise<CustomerEmailLanguage> {
    const [own] = await tx.select({ language: meetingMinutes.language }).from(meetingMinutes).where(eq(meetingMinutes.meetingId, meetingId));
    if (own?.language) return own.language;
    // tenants is a platform table without RLS, so filter by the caller's tenant explicitly.
    const [workspace] = await tx.select({ language: tenants.customerEmailLanguage }).from(tenants).where(eq(tenants.id, ctx.tenantId));
    return workspace?.language ?? 'en';
  }

  /** Sends of a meeting (or one of them), newest first, with their recipients: people first, then copies. */
  private async loadSends(tx: Tx, meetingId: string, sendId?: string, limit?: number): Promise<ApiMinutesSend[]> {
    let query = tx
      .select()
      .from(meetingMinutesSends)
      .where(and(eq(meetingMinutesSends.meetingId, meetingId), sendId ? eq(meetingMinutesSends.id, sendId) : undefined))
      .orderBy(desc(meetingMinutesSends.createdAt), desc(meetingMinutesSends.id))
      .$dynamic();
    if (limit) query = query.limit(limit);
    const sends = await query;
    if (!sends.length) return [];
    const recipients = await tx
      .select()
      .from(meetingMinutesRecipients)
      .where(inArray(meetingMinutesRecipients.sendId, sends.map((s) => s.id)))
      .orderBy(desc(meetingMinutesRecipients.kind), asc(meetingMinutesRecipients.createdAt), asc(meetingMinutesRecipients.name));
    return sends.map((s) => {
      const mine = recipients
        .filter((r) => r.sendId === s.id)
        .map((r) => ({ id: r.id, kind: r.kind, contactId: r.contactId, userId: r.userId, name: r.name, email: r.email, status: r.status, error: r.error, sentAt: r.sentAt }));
      return {
        id: s.id,
        meetingId: s.meetingId,
        senderUserId: s.senderUserId,
        senderName: s.senderName,
        senderEmail: s.senderEmail,
        subject: s.subject,
        body: s.body,
        language: s.language,
        pdfFileName: s.pdfStorageKey ? s.pdfFileName : null,
        pdfBytes: s.pdfStorageKey ? s.pdfBytes : null,
        status: deliveryOf(mine.map((r) => r.status)),
        recipients: mine,
        createdAt: s.createdAt,
      };
    });
  }
}
