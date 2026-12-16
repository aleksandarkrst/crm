/**
 * The employee card (CD-140, milestone 13): the store's slice for `/people/:id`. Cards are read when
 * the page opens and kept by id in `s.employeeCards`; every action (saving,
 * deactivating) returns the card as the server now has it, which replaces the cached one. The
 * pickers (active employees, org levels and units) are read when a card needs them
 * (`s.peoplePickers`), and again once the org changed since (`s.orgRev`, CD-225).
 *
 * Saving (CD-225: one Save for the whole card) sends the changed fields with the card's version
 * (If-Match): when someone else changed one of them meanwhile, the API answers 409, the card is
 * read again and the card shows the conflict message, keeping what was typed. Fields the caller
 * may not change are never sent: the card's `permissions.editableFields` (the server's own rules)
 * decides what is an input. Moving a unit's lead elsewhere asks first (lib/headMoves.ts). The
 * unit and manager follow the org rules on the server (CD-226).
 *
 * After every change the Org structure page's directory is read again (`refreshPeople`), so the
 * chart, the list and Ctrl/⌘K show it at once (CD-225).
 *
 * Live updates (CD-20): an `employee` hint names employee ids; open cards among them (or all, for a
 * hint without ids) are read again, and the pickers too when they are loaded.
 */
import { askConfirm } from '../components/ConfirmDialog';
import { employeeTimesheetSummary, type EmployeeTimesheetSummary } from '../lib/employeeTimesheetApi';
import {
  type ApiEmployeeCard,
  type ApiEmployeeRow,
  ApiError,
  type ApiOrgLevel,
  type ApiOrgUnit,
  type ApiPeopleHistoryEntry,
  crmApi,
  type DeactivateInput,
  type EmployeePatch,
  type EmploymentType,
  type FunctionalRole,
  type LeavingReason,
  peopleCardApi,
} from '../lib/api';
import { headMoveMessage } from '../lib/headMoves';
import type { LiveEvent } from './live';
import { withCallerAccess } from './timeOffTabs';
import type { State } from './types';

export interface PeoplePickers {
  /** Active (and leaving) employees, by last name. */
  employees: ApiEmployeeRow[];
  levels: ApiOrgLevel[];
  units: ApiOrgUnit[];
}

export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = { permanent: 'Permanent', fixed_term: 'Fixed term', contractor: 'Contractor', student: 'Student or intern' };
export const LEAVING_REASON_LABEL: Record<LeavingReason, string> = { resigned: 'Resigned', contract_ended: 'Contract ended', dismissed: 'Dismissed', retired: 'Retired', other: 'Other' };
export const ROLE_LABEL: Record<FunctionalRole, string> = { employee: 'Employee', manager: 'Manager', admin: 'Admin' };

/** What a save or other card action answers. */
export type CardResult = { card: ApiEmployeeCard } | { error: string; conflict?: boolean };

export type TimesheetSummaryResult = { status: 'loading' | 'hidden' | 'error' } | { status: 'ready'; summary: EmployeeTimesheetSummary };

interface Deps {
  cur: () => State;
  set: (u: Partial<State> | ((s: State) => Partial<State>)) => void;
  flash: (msg: string, ms?: number) => void;
  errText: (err: unknown) => string;
  conflictText: (err: unknown) => string | null;
  /** Settings → Team shows invitations and links; read it again after the card changed them. */
  refreshTeam: () => Promise<void>;
  /** The Org structure directory (chart, list, Ctrl/⌘K): read it again after a change (CD-225). */
  refreshPeople: () => void;
}

const inviteLink = (token: string) => `${window.location.origin}/invite/${token}`;

export function employeeCardActions({ cur, set, flash, errText, conflictText, refreshTeam, refreshPeople }: Deps) {
  const put = (card: ApiEmployeeCard) => set((x) => ({ employeeCards: { ...x.employeeCards, [card.id]: card } }));
  const drop = (id: string) =>
    set((x) => {
      const employeeCards = { ...x.employeeCards };
      delete employeeCards[id];
      return { employeeCards };
    });

  /** Reads a card; null when there is no such employee (or the caller may not see it). */
  const load = async (id: string): Promise<ApiEmployeeCard | null> => {
    try {
      const card = await peopleCardApi.card(id);
      put(card);
      return card;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) {
        drop(id);
        return null;
      }
      throw err;
    }
  };

  /** Runs a card action; the answer replaces the cached card, and the directory and pickers are read again. */
  const act = async (id: string, run: () => Promise<ApiEmployeeCard>, what: string): Promise<CardResult> => {
    try {
      const card = await run();
      put(card);
      refreshPeople();
      void loadPickers();
      return { card };
    } catch (err) {
      const conflict = conflictText(err);
      if (conflict) {
        await load(id).catch(() => null);
        return { error: conflict, conflict: true };
      }
      return { error: `${what}: ${errText(err)}` };
    }
  };

  let pickersLoading: Promise<void> | null = null;
  /** The org revision the pickers were read at: a newer one (a unit added anywhere) reads them again. */
  let pickersRev = -1;
  const loadPickers = () => {
    pickersRev = cur().orgRev;
    pickersLoading ??= Promise.all([peopleCardApi.directory(), peopleCardApi.levels(), peopleCardApi.units()])
      .then(([directory, levels, units]) => set({ peoplePickers: { employees: directory.employees, levels, units } }))
      .catch(() => undefined)
      .finally(() => (pickersLoading = null));
    return pickersLoading;
  };

  const liveIds = new Set<string>();
  let liveTimer: ReturnType<typeof setTimeout> | undefined;
  const summaryRequests = new Map<string, number>();
  /**
   * The card's Timesheet block (CD-161). "loading" is only the state before the first answer: a
   * re-read (timesheet and people live hints) keeps what is on screen, so the figures stay while
   * they refresh and a hidden block stays hidden. A refused re-read hides the block; any other
   * failure keeps the figures already shown.
   */
  const loadTimesheetSummary = async (id: string) => {
    const request = (summaryRequests.get(id) ?? 0) + 1;
    summaryRequests.set(id, request);
    const putSummary = (result: TimesheetSummaryResult) => {
      if (summaryRequests.get(id) === request) set((x) => ({ employeeTimesheets: { ...x.employeeTimesheets, [id]: result } }));
    };
    const before = cur().employeeTimesheets[id];
    if (!before || before.status === 'error') putSummary({ status: 'loading' });
    try {
      putSummary({ status: 'ready', summary: await employeeTimesheetSummary(id) });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) putSummary({ status: 'hidden' });
      else if (before?.status !== 'ready') putSummary({ status: 'error' });
    }
  };

  return {
    load,
    timesheetSummary: loadTimesheetSummary,
    /** Loads the pickers (the card's Work and Reporting fields, the deactivate dialog), again when the org changed since. */
    ensurePickers: () => (cur().peoplePickers && pickersRev === cur().orgRev ? Promise.resolve() : loadPickers()),

    /**
     * Saves the card's changes (only the fields that changed). Moving a unit's lead elsewhere asks
     * first ("… removes them as lead of Sales. Continue?"); `cancelled` when they said
     * no. A pending invitation went to the old work email: the server withdrew it, and the toast
     * says to invite the new address in Settings → Team. `confirm` asks instead of the app's confirm
     * (the Person page's glass one, CD-589).
     */
    save: async (id: string, patch: EmployeePatch, confirm?: (message: string) => Promise<boolean>): Promise<CardResult | { cancelled: true }> => {
      const before = cur().employeeCards[id];
      if (!Object.keys(patch).length) return before ? { card: before } : { error: 'Nothing to save' };
      const send = (clear: boolean) => peopleCardApi.update(id, patch, before?.version, clear);
      let ask: string | null = null;
      let result = await act(
        id,
        () =>
          send(false).catch((err: unknown) => {
            ask = headMoveMessage(err);
            throw err;
          }),
        'Not saved',
      );
      if (ask) {
        const go = confirm ? await confirm(ask) : await askConfirm({ title: 'Change the lead?', message: ask, confirmLabel: 'Continue' });
        if (!go) return { cancelled: true };
        result = await act(id, () => send(true), 'Not saved');
      }
      if ('card' in result && before?.account === 'invited' && result.card.account === 'none') flash('The invitation was withdrawn because the work email changed. Invite the new address in Settings → Team.', 7000);
      return result;
    },

    /** The full IBAN ("Show" and "Copy"); the server writes "IBAN viewed" to the audit log each time. */
    reveal: async (id: string, account: 'iban' | 'fxIban') => {
      try {
        return await peopleCardApi.reveal(id, account);
      } catch (err) {
        flash('Bank account not shown: ' + errText(err), 6000);
        return null;
      }
    },

    history: (id: string, offset = 0): Promise<{ entries: ApiPeopleHistoryEntry[]; more: boolean }> => peopleCardApi.history(id, offset),
    approvers: (id: string, date?: string) => peopleCardApi.approvers(id, date),

    resendInvitation: async (employeeId: string, invitationId: string) => {
      try {
        const row = await crmApi.resendInvitation(invitationId);
        flash('Sending the invitation to ' + row.email + ' again');
        await load(employeeId);
      } catch (err) {
        flash('Not resent: ' + errText(err), 7000);
      }
    },
    copyInvitationLink: async (invitationId: string) => {
      try {
        const { token } = await crmApi.invitationLink(invitationId);
        const link = inviteLink(token);
        await navigator.clipboard.writeText(link).then(
          () => flash('Invite link copied. It works once, for the invited email address.'),
          () => flash('Invite link: ' + link, 12000),
        );
      } catch (err) {
        flash('No link: ' + errText(err), 7000);
      }
    },
    /**
     * Withdraws the pending invitation; true when it went. The person leaves the Org structure with
     * it (CD-226: a record made by the invitation is deleted, others are no longer shown), so the
     * card goes from the cache and the directory is read again.
     */
    withdrawInvitation: async (employeeId: string, invitationId: string): Promise<boolean> => {
      try {
        await crmApi.revokeInvitation(invitationId);
        flash('Invitation withdrawn');
        drop(employeeId);
        refreshPeople();
        void refreshTeam();
        return true;
      } catch (err) {
        flash('Not withdrawn: ' + errText(err), 7000);
        return false;
      }
    },

    /** Deactivate (spec 4.8): now, or "Leaving on <date>" until the daily job applies it. */
    deactivate: async (id: string, input: DeactivateInput) => {
      const result = await act(id, () => peopleCardApi.deactivate(id, input), 'Not deactivated');
      if ('card' in result) {
        void refreshTeam();
        flash(result.card.status === 'inactive' ? `${result.card.fullName} is deactivated` : `${result.card.fullName} is leaving on ${result.card.employment?.endDate ?? 'the chosen day'}`, 5000);
      }
      return result;
    },
    reactivate: async (id: string, employmentStartDate?: string) => {
      return act(id, () => peopleCardApi.reactivate(id, employmentStartDate), 'Not reactivated');
    },
    /** Delete (Admin; only once deactivated, CD-225). */
    remove: async (id: string): Promise<boolean> => {
      try {
        await peopleCardApi.remove(id);
        drop(id);
        void loadPickers();
        refreshPeople();
        return true;
      } catch (err) {
        flash('Not deleted: ' + errText(err), 7000);
        return false;
      }
    },

    /**
     * Your own employee record, for Profile → "My employee card", and your access (roles, reports)
     * in `s.people.access`: Time off shows Approvals to managers from it without the directory having
     * been read (CD-503). The directory's own read stores the same `/people/access` answer.
     */
    loadMyEmployeeId: async () => {
      try {
        const access = await peopleCardApi.access();
        set((x) => ({ myEmployeeId: access.employeeId, people: withCallerAccess(x.people, access) }));
      } catch {
        set({ myEmployeeId: null });
      }
    },

    /**
     * Live updates: re-read the open cards a hint names (all of them without ids), and the pickers.
     * `own`: this tab made the change (CD-225): the saved card is current already, so only the
     * pickers (a new unit, a new lead) are read again. Hints come in bursts: one read after
     * a short pause.
     */
    onLive: (e: LiveEvent, own = false) => {
      const cards = cur().employeeCards;
      if (!own) for (const id of e.type === 'employee' && e.ids ? e.ids.filter((x) => cards[x]) : Object.keys(cards)) liveIds.add(id);
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => {
        for (const id of liveIds) void load(id).catch(() => undefined);
        liveIds.clear();
        if (cur().peoplePickers) void loadPickers();
      }, 300);
    },
  };
}

export type EmployeeCardActions = ReturnType<typeof employeeCardActions>;
