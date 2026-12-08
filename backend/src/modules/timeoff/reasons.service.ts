import { ConflictException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { AuditService } from '../../shared/audit/audit.service';
import type { TenantContext } from '../../shared/authorization';
import { DatabaseService, type Tx } from '../../shared/database/database.service';
import { mapDbError } from '../../shared/database/errors';
import { type ReasonKind, tenants, timeoffReasons, timeoffRequests } from '../../shared/database/schema';
import { TenantProvisioning, type TenantProvisioner } from '../../shared/events/tenant-provisioning';
import { DEFAULT_TIMEOFF_NAMES } from './timeoff-names';
import type { CreateReason, UpdateReason, UpdateTimeoffSettings } from './timeoff.schemas';
import { TimesheetSyncService } from './timesheet-sync';
import { workspaceToday } from './today';

/** A reason as the API answers it (spec 7.2, 7.3). */
export interface ReasonView {
  id: string;
  kind: ReasonKind;
  name: string;
  maxDays: number | null;
  countsTowardLimit: boolean;
  paidByEmployer: boolean;
  active: boolean;
  position: number;
  /** Requests that use it (a used reason can't be deleted, only deactivated). */
  used: number;
}

/** The workspace's time off settings (spec 15.3) that aren't policies or reasons. */
export interface TimeoffSettingsView {
  /** Paid leave: working days per calendar year for the reasons that count toward it (A10). */
  paidLeaveYearlyLimit: number;
  /** Vacation decision recipients besides the employee (CD-167, spec 12). */
  decisionCopyAdmins: boolean;
  decisionCopyEmails: string[];
  /** The workspace's names for the built-in Vacation and Unpaid leave types (CD-584, CD-582), defaults filled in. */
  vacationName: string;
  unpaidLeaveName: string;
}

/** The defaults of a new workspace (spec 7.2, 7.3; the migration gave them to existing ones). */
export const DEFAULT_REASONS: { kind: ReasonKind; name: string; maxDays: number | null; countsTowardLimit: boolean; paidByEmployer: boolean }[] = [
  { kind: 'paid_leave', name: 'Marriage', maxDays: 5, countsTowardLimit: true, paidByEmployer: true },
  { kind: 'paid_leave', name: 'Birth of a child', maxDays: 5, countsTowardLimit: true, paidByEmployer: true },
  { kind: 'paid_leave', name: 'Serious illness of a close family member', maxDays: 5, countsTowardLimit: true, paidByEmployer: true },
  { kind: 'paid_leave', name: 'Death of a close family member', maxDays: 5, countsTowardLimit: false, paidByEmployer: true },
  { kind: 'paid_leave', name: 'Blood donation', maxDays: 2, countsTowardLimit: false, paidByEmployer: true },
  { kind: 'paid_leave', name: 'Religious holiday', maxDays: 1, countsTowardLimit: false, paidByEmployer: true },
  { kind: 'paid_leave', name: 'Other, by company rules', maxDays: 5, countsTowardLimit: false, paidByEmployer: true },
  { kind: 'other_absence', name: 'Maternity leave', maxDays: null, countsTowardLimit: false, paidByEmployer: false },
  { kind: 'other_absence', name: 'Child care leave', maxDays: null, countsTowardLimit: false, paidByEmployer: false },
  { kind: 'other_absence', name: 'Special child care leave', maxDays: null, countsTowardLimit: false, paidByEmployer: false },
  { kind: 'other_absence', name: 'Military service', maxDays: null, countsTowardLimit: false, paidByEmployer: false },
  // "Other unpaid absence" (Aleksandar, 8 Dec, CD-584), not "Other": it isn't mixed up with the paid "Other, by company rules". 0138 renamed it in existing workspaces.
  { kind: 'other_absence', name: 'Other unpaid absence', maxDays: null, countsTowardLimit: false, paidByEmployer: false },
];

/**
 * Paid leave and other absence reasons (CD-165, spec 7.2, 7.3) and the paid leave yearly limit:
 * any member reads them (the request form); Admins add, rename, change the limits, deactivate and
 * delete (only an unused one). Each change is in the audit log and the reason's history (0100).
 */
@Injectable()
export class ReasonsService implements TenantProvisioner, OnModuleInit {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly provisioning: TenantProvisioning,
    private readonly timesheet: TimesheetSyncService,
  ) {}

  onModuleInit(): void {
    this.provisioning.register(this);
  }

  async provision(tx: Tx, tenantId: string): Promise<void> {
    await tx
      .insert(timeoffReasons)
      .values(DEFAULT_REASONS.map((r, i) => ({ tenantId, ...r, position: i + 1 })))
      .onConflictDoNothing();
  }

  list(ctx: TenantContext, kind?: ReasonKind): Promise<ReasonView[]> {
    return this.database.withTenant(ctx.tenantId, (tx) => this.listIn(tx, kind));
  }

  private async listIn(tx: Tx, kind?: ReasonKind, id?: string): Promise<ReasonView[]> {
    const rows = await tx
      .select()
      .from(timeoffReasons)
      .where(and(kind ? eq(timeoffReasons.kind, kind) : undefined, id ? eq(timeoffReasons.id, id) : undefined))
      .orderBy(asc(timeoffReasons.kind), asc(timeoffReasons.position), asc(timeoffReasons.name));
    const counts = await tx
      .select({ reasonId: timeoffRequests.reasonId, n: sql<number>`count(*)::int` })
      .from(timeoffRequests)
      .where(isNotNull(timeoffRequests.reasonId))
      .groupBy(timeoffRequests.reasonId);
    const used = new Map(counts.map((c) => [c.reasonId!, c.n]));
    return rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, maxDays: r.maxDays, countsTowardLimit: r.countsTowardLimit, paidByEmployer: r.paidByEmployer, active: r.active, position: r.position, used: used.get(r.id) ?? 0 }));
  }

  create(ctx: TenantContext, input: CreateReason): Promise<ReasonView> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const last = await tx.select({ position: timeoffReasons.position }).from(timeoffReasons).where(eq(timeoffReasons.kind, input.kind)).orderBy(asc(timeoffReasons.position));
        const [row] = await tx
          .insert(timeoffReasons)
          .values({ tenantId: ctx.tenantId, ...input, maxDays: input.kind === 'paid_leave' ? input.maxDays : null, countsTowardLimit: input.kind === 'paid_leave' && input.countsTowardLimit, position: (last[last.length - 1]?.position ?? 0) + 1 })
          .returning({ id: timeoffReasons.id });
        await this.audit.record(tx, ctx, { action: 'timeoff.reason_created', entityType: 'timeoff_reason', entityId: row!.id, data: { ...input } });
        return (await this.listIn(tx, undefined, row!.id))[0]!;
      })
      .catch(mapDbError);
  }

  update(ctx: TenantContext, id: string, input: UpdateReason): Promise<ReasonView> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
        const [row] = await tx.update(timeoffReasons).set(patch).where(eq(timeoffReasons.id, id)).returning({ id: timeoffReasons.id });
        if (!row) throw new NotFoundException('Reason not found');
        await this.audit.record(tx, ctx, { action: 'timeoff.reason_updated', entityType: 'timeoff_reason', entityId: id, data: { ...input } });
        return (await this.listIn(tx, undefined, id))[0]!;
      })
      .catch(mapDbError);
  }

  /** Only a reason no request uses (spec 7.2); deactivate a used one instead. */
  remove(ctx: TenantContext, id: string): Promise<void> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const [reason] = await this.listIn(tx, undefined, id);
        if (!reason) throw new NotFoundException('Reason not found');
        if (reason.used) throw new ConflictException(`${reason.used} ${reason.used === 1 ? 'request uses' : 'requests use'} this reason. Deactivate it instead.`);
        await tx.delete(timeoffReasons).where(eq(timeoffReasons.id, id));
        await this.audit.record(tx, ctx, { action: 'timeoff.reason_deleted', entityType: 'timeoff_reason', entityId: id, data: { name: reason.name } });
      })
      .catch(mapDbError);
  }

  settings(ctx: TenantContext): Promise<TimeoffSettingsView> {
    return this.database.withTenant(ctx.tenantId, (tx) => this.settingsIn(tx, ctx.tenantId));
  }

  async settingsIn(tx: Tx, tenantId: string): Promise<TimeoffSettingsView> {
    const [t] = await tx
      .select({ limit: tenants.timeoffPaidLeaveYearlyLimit, copyAdmins: tenants.decisionCopyAdmins, copyEmails: tenants.decisionCopyEmails, vacationName: tenants.timeoffVacationName, unpaidLeaveName: tenants.timeoffUnpaidLeaveName })
      .from(tenants)
      .where(eq(tenants.id, tenantId));
    return {
      paidLeaveYearlyLimit: t?.limit ?? 5,
      decisionCopyAdmins: t?.copyAdmins ?? false,
      decisionCopyEmails: t?.copyEmails ?? [],
      vacationName: t?.vacationName ?? DEFAULT_TIMEOFF_NAMES.vacation,
      unpaidLeaveName: t?.unpaidLeaveName ?? DEFAULT_TIMEOFF_NAMES.unpaidLeave,
    };
  }

  /**
   * Admins. Renaming Vacation or Unpaid leave (CD-584, CD-582) re-syncs the timesheet's time off
   * rows from today on, so current and future weeks carry the new name; past weeks keep theirs.
   */
  updateSettings(ctx: TenantContext, input: UpdateTimeoffSettings): Promise<TimeoffSettingsView> {
    return this.database
      .withTenant(ctx.tenantId, async (tx) => {
        const before = await this.settingsIn(tx, ctx.tenantId);
        await tx
          .update(tenants)
          .set({ timeoffPaidLeaveYearlyLimit: input.paidLeaveYearlyLimit, decisionCopyAdmins: input.decisionCopyAdmins, decisionCopyEmails: input.decisionCopyEmails, timeoffVacationName: input.vacationName, timeoffUnpaidLeaveName: input.unpaidLeaveName })
          .where(eq(tenants.id, ctx.tenantId));
        await this.audit.record(tx, ctx, { action: 'timeoff.settings_updated', entityType: 'workspace', entityId: ctx.tenantId, data: { ...input } });
        const after = await this.settingsIn(tx, ctx.tenantId);
        if (after.vacationName !== before.vacationName || after.unpaidLeaveName !== before.unpaidLeaveName) await this.resyncNames(tx, ctx.tenantId);
        return after;
      })
      .catch(mapDbError);
  }

  /** A built-in type's name changed (CD-584): everyone's timesheet lines from today to the end of next year follow. */
  async resyncNames(tx: Tx, tenantId: string): Promise<void> {
    const today = await workspaceToday(tx, tenantId);
    await this.timesheet.queueAll(tx, tenantId, today, `${Number(today.slice(0, 4)) + 1}-12-31`);
  }
}
