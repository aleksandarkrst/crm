import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, getTableColumns, gt, ilike, inArray, or, type SQL } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { AuditService } from '../../../shared/audit/audit.service';
import type { TenantContext } from '../../../shared/authorization';
import { DatabaseService, type Tx } from '../../../shared/database/database.service';
import { mapDbError } from '../../../shared/database/errors';
import { BUYER_ROLES, companies, contacts, deals, meetingParticipants, meetings, memberships } from '../../../shared/database/schema';
import { ListQuery, nonEmptyPatch, optionalText } from '../../../shared/validation/common';
import { PHONE_MESSAGE, phoneValid } from '../../../shared/validation/phone';
import { CustomFieldsService, CustomFieldValuesInput } from '../custom-fields/custom-fields.service';
import { RecordHistoryService } from '../history/record-history.service';
import { CompanyStatusService } from '../companies/company-status.service';
import { assertOwnerIsMember, userNameOf } from '../owner';

export const CreateContact = z.object({
  companyId: z.uuid().nullish(),
  fullName: z.string().trim().min(1).max(200),
  jobTitle: optionalText(120),
  email: z.email().nullish().or(z.literal('').transform(() => null)),
  phone: optionalText(50).refine((v) => v == null || phoneValid(v), PHONE_MESSAGE),
  linkedin: optionalText(300),
  /** Null clears it: the contact then has no role in the decision (CD-361). */
  buyerRole: z.enum(BUYER_ROLES).nullish(),
  ownerUserId: z.uuid().nullish(),
  /** Custom field values by field id (CD-15); null or '' clears one. */
  customFields: CustomFieldValuesInput,
  notes: optionalText(2000),
  // Details and personal details (CD-361); empty text clears a field.
  orgUnit: optionalText(120),
  source: optionalText(80),
  influence: optionalText(2000),
  birthday: z.iso.date().nullish().or(z.literal('').transform(() => null)),
  spouseName: optionalText(200),
  children: optionalText(500),
  pets: optionalText(500),
});
export const UpdateContact = nonEmptyPatch(CreateContact.partial());
export const ContactsQuery = ListQuery.extend({
  companyId: z.uuid().optional(),
  buyerRole: z.enum(BUYER_ROLES).optional(),
});
export type CreateContact = z.infer<typeof CreateContact>;
export type UpdateContact = z.infer<typeof UpdateContact>;
export type ContactsQuery = z.infer<typeof ContactsQuery>;

@Injectable()
export class ContactsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly customFields: CustomFieldsService,
    private readonly changes: RecordHistoryService,
    private readonly status: CompanyStatusService,
  ) {}

  list(ctx: TenantContext, query: ContactsQuery) {
    const filters: (SQL | undefined)[] = [];
    if (query.companyId) filters.push(eq(contacts.companyId, query.companyId));
    if (query.buyerRole) filters.push(eq(contacts.buyerRole, query.buyerRole));
    if (query.ids) filters.push(inArray(contacts.id, query.ids));
    if (query.q) {
      const like = `%${query.q}%`;
      filters.push(or(ilike(contacts.fullName, like), ilike(contacts.email, like), ilike(contacts.jobTitle, like)));
    }
    // Like deals and companies, the list names the owner (also after they left the workspace).
    return this.database.withTenant(ctx.tenantId, (tx) =>
      tx
        .select({ ...getTableColumns(contacts), ownerName: userNameOf(contacts.ownerUserId) })
        .from(contacts)
        .where(and(...filters))
        // id last (CD-502): equal names otherwise come back in a different order per page, so paging repeats and skips rows.
        .orderBy(asc(contacts.fullName), asc(contacts.id))
        .limit(query.limit)
        .offset(query.offset),
    );
  }

  get(ctx: TenantContext, id: string) {
    return this.database.withTenant(ctx.tenantId, async (tx) => {
      const [row] = await tx.select().from(contacts).where(eq(contacts.id, id));
      if (!row) throw new NotFoundException('Contact not found');
      return row;
    });
  }

  create(ctx: TenantContext, input: CreateContact) {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        await assertOwnerIsMember(tx, ctx, input.ownerUserId);
        // A create that sends custom field values (a create form) must fill the required ones.
        const { customFields: cfInput, ...fields } = input;
        const cf = await this.customFields.validate(tx, 'contact', cfInput, { requireAll: cfInput !== undefined });
        const [row] = await tx
          .insert(contacts)
          .values({ ownerUserId: await this.defaultOwner(tx, ctx, input.companyId), ...fields, customFields: cf.set, tenantId: ctx.tenantId })
          .returning();
        await this.audit.record(tx, ctx, { action: 'contact.created', entityType: 'contact', entityId: row!.id });
        // A qualified contact counts towards the company's Opportunity status (CD-358).
        await this.status.recompute(tx, ctx, [row!.companyId]);
        return row!;
      })
      .catch(mapDbError);
  }

  /**
   * The owner of a contact created without one (CD-537, Aleksandar 29 Nov): its company's owner while
   * they are still a member, else whoever creates it. It stays editable on the contact.
   */
  private async defaultOwner(tx: Tx, ctx: TenantContext, companyId: string | null | undefined): Promise<string> {
    if (!companyId) return ctx.userId;
    const [row] = await tx
      .select({ ownerUserId: companies.ownerUserId })
      .from(companies)
      .innerJoin(memberships, and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, companies.ownerUserId)))
      .where(eq(companies.id, companyId));
    return row?.ownerUserId ?? ctx.userId;
  }

  /** With a `version` (If-Match), a field someone else changed since then is a 409 conflict (CD-20). */
  update(ctx: TenantContext, id: string, input: UpdateContact, version?: Date) {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        if (version) {
          const [locked] = await tx.select().from(contacts).where(eq(contacts.id, id)).for('update');
          if (!locked) throw new NotFoundException('Contact not found');
          await this.changes.assertNoConflict(tx, ctx, 'contact', locked, input, version);
        }
        await assertOwnerIsMember(tx, ctx, input.ownerUserId);
        const { customFields: cfInput, ...fields } = input;
        const patch: PgUpdateSetSource<typeof contacts> = { ...fields };
        if (cfInput !== undefined) patch.customFields = this.customFields.merged(contacts.customFields, await this.customFields.validate(tx, 'contact', cfInput));
        const [before] = await tx.select({ companyId: contacts.companyId }).from(contacts).where(eq(contacts.id, id));
        const [row] = await tx.update(contacts).set(patch).where(eq(contacts.id, id)).returning();
        if (!row) throw new NotFoundException('Contact not found');
        await this.audit.record(tx, ctx, { action: 'contact.updated', entityType: 'contact', entityId: id, data: input });
        // Its company (and the one it left) may gain or lose a qualified contact (CD-358).
        await this.status.recompute(tx, ctx, [before?.companyId, row.companyId]);
        return row;
      })
      .catch(mapDbError);
  }

  /**
   * Deals where this contact is the primary contact are kept and lose their primary contact;
   * links to other deals are removed (FK cascade). A deal that named them as (power) sponsor
   * (CD-362) loses that too (FK set null).
   */
  remove(ctx: TenantContext, id: string) {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const cleared = await tx.update(deals).set({ primaryContactId: null }).where(eq(deals.primaryContactId, id)).returning({ id: deals.id });
        // Off the meetings still to come (CD-131); held and past meetings keep them as "<name> (deleted)".
        const upcoming = tx
          .select({ id: meetings.id })
          .from(meetings)
          .where(and(eq(meetings.status, 'planned'), gt(meetings.startsAt, new Date())));
        const leftMeetings = await tx
          .delete(meetingParticipants)
          .where(and(eq(meetingParticipants.contactId, id), inArray(meetingParticipants.meetingId, upcoming)))
          .returning({ meetingId: meetingParticipants.meetingId });
        const [row] = await tx.delete(contacts).where(eq(contacts.id, id)).returning({ id: contacts.id, companyId: contacts.companyId });
        if (!row) throw new NotFoundException('Contact not found');
        await this.status.recompute(tx, ctx, [row.companyId]);
        await this.audit.record(tx, ctx, {
          action: 'contact.deleted',
          entityType: 'contact',
          entityId: id,
          data: { clearedPrimaryOnDeals: cleared.map((d) => d.id), removedFromMeetings: leftMeetings.map((m) => m.meetingId) },
        });
      })
      .catch(mapDbError);
  }
}
