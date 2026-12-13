import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type ApiCompany, type ApiCompanyDetails, type ApiConflict, type ApiDeal, ApiError, type ApiRole, type ApiTenant, type Channel, clearTenantId, CLIENT_ID, type CompanyInput, type ContactInput, crmApi, type CustomFieldEntity, type CustomFieldPatch, type CustomFieldType, type CustomValue, type DealInput, type DealProductsInput, type HistoryEntity, type LostReason, type ProductInput, type ProfileInput, type TaskInput, type VisitPlanInput, type WorkspaceInput, type WorkspaceTerms } from '../lib/api';
import { paths } from '../lib/paths';
import { type DealDoc, docBusy, docsApi, type DocTemplate, type DocType, hasLiveProposal, type PlaceholderReference, type UploadType } from './documents';
import { employeeCardActions } from './employeeCard';
import { connectLive, type LiveEvent } from './live';
import { meetingActions, meetingKey, newMeetingRuntime, upcomingQuery } from './meetings';
import { newPeopleRuntime, PEOPLE_HINTS, peopleActions } from './people';
import { approvalOf, type Changed, loadWorkspace, mapActivity, mapBonusRules, mapCustomField, mapLeadTask, mapLine, mapProduct, mapStageChange, mapTeam, type Part, rememberCompanyRows, rememberDealRows, rememberProfile, rememberWorkspace, type WorkspaceData } from './remote';
import { AUTO_GENERATE_DOCS, CHANNELS, initialState, SYSTEM_CHANNEL } from './seed';
import { movedText } from './pipeline';
import { lineSaveQueue, QUALIFICATION_SAVED, qualifiedToast } from './opportunityTabs';
import { createdToast } from './newDeal';
import {
  allPeople,
  COMPANY_STATUS_LABELS,
  companyIdOfPerson,
  companyRecords,
  curOf,
  customFieldsOf,
  initialsOf,
  leadById,
  linesOf,
  memberName,
  momentLabel,
  money,
  movePlanFor,
  num,
  personById,
  stageOf,
  stagesFor,
  taskKey,
  taskOf,
  todayIso,
  todayLabel,
  todoItemsFor,
} from './selectors';
import { bonusRuleProblems, dealTotals } from './dealMath';
import { sortPlans, type VisitPlan } from './visitPlans';
import { orgApi } from '../lib/orgApi';
import type { ApiInvitedPlacement, ApiOrgLevel, ApiOrgUnit } from '../lib/api';
import { CONTACT_EXTRA_KEYS } from './types';
import type { BillingFrequency, BonusRule, ChannelCode, CompanyStatus, ContactExtra, SaleType, CustomFieldDef, DealDiscount, DealLine, Installment, Lead, LeadTask, LogEntry, NewContactDraft, Person, Profile, SegKey, Stage, State, TaskState, TaxMode, Workspace } from './types';

/** What the product dialog edits (CD-83); numbers as typed. */
export interface ProductDraft {
  name: string;
  description: string;
  unit: string;
  price: string;
  qty: string;
  vat: string;
  frequency: BillingFrequency;
  cycles: number | null;
}
/** What the deal's "Products" dialog saves at once (CD-83). */
export interface DealProductsDraft {
  currency: string;
  taxMode: TaxMode;
  lines: DealLine[];
  discounts: DealDiscount[];
  installments: Installment[];
}

type Updater = Partial<State> | ((s: State) => Partial<State>);

/** Who is signed in and which workspace (tenant) is open. */
export interface Session {
  userId: string;
  userName: string;
  email: string;
  tenant: ApiTenant;
  tenants: ApiTenant[];
  switchTenant: (id: string) => void;
  /** Creates a workspace (you become its owner) and opens it. */
  createTenant: (name: string) => Promise<void>;
  signOut: () => void;
  /** Updates the session after the workspace was renamed (switcher, headings). */
  renameTenant: (name: string) => void;
  /** Updates the session after the user changed their name in the profile. */
  renameUser: (name: string) => void;
}

/**
 * Business records (deals with their lines and to-dos, companies, contacts, products, funnels,
 * activity), the workspace settings and your profile come from the API. Features the backend
 * doesn't have yet (some settings tabs) still live only in this browser tab, seeded
 * from the design.
 */
function loadInitial(data: WorkspaceData): State {
  const s: State = { ...initialState(), ...data };
  // The pipeline opens on your default funnel for this workspace, else the first one.
  s.segment = s.newLeadType = data.funnels[data.profile.defaultFunnelId] ? data.profile.defaultFunnelId : Object.keys(data.funnels)[0]!;
  s.taskLeadId = data.leads[0]?.id ?? '';
  try {
    // The Roadmap page was removed (CD-71); drop what it kept in this browser.
    localStorage.removeItem('cadence.roadmapItems');
  } catch {
    // ignore unavailable storage
  }
  return s;
}

const channelOf = (c: string): Channel => ((CHANNELS as readonly string[]).includes(c) ? (c as Channel) : 'NT');
/** The company fields edited on its page (CD-80, CD-357). */
export type CompanyFieldKey = 'name' | 'industry' | 'hq' | 'size' | 'source' | 'domain' | 'notes' | 'pib' | 'mb' | 'address' | 'city' | 'postalCode' | 'activityCode' | 'ownershipType';
const COMPANY_FIELD_LABELS: Partial<Record<CompanyFieldKey, string>> = { hq: 'HQ', size: 'team size', pib: 'Company ID (PIB)', mb: 'MB', address: 'street address', postalCode: 'postal code', activityCode: 'activity code', ownershipType: 'ownership' };

/** The API's message, plus the first field problem when validation failed. */
const errText = (err: unknown) => {
  if (!(err instanceof Error)) return String(err);
  const issue = err instanceof ApiError ? (err.body as { issues?: { path?: string; message?: string }[] } | null)?.issues?.[0] : undefined;
  return issue?.message ? `${err.message}: ${issue.path ? issue.path + ' ' : ''}${issue.message}` : err.message;
};
/** A typed value as the API takes it: numbers as numbers, '' as null (clears the field). */
function customValueForApi(type: CustomFieldType, v: CustomValue | null): CustomValue | null {
  if (v === null || v === '') return null;
  if (type === 'number' && typeof v === 'string') {
    const n = Number(v.trim().replace(',', '.'));
    return v.trim() === '' ? null : Number.isFinite(n) ? n : v;
  }
  return v;
}
/**
 * A 409 from an edit that someone else's change got to first (CD-20): the API's message ("Ana
 * changed this deal while you were editing. Your change to the title wasn't saved.") and the
 * value the record has now.
 */
const conflictText = (err: unknown): string | null => {
  const body = err instanceof ApiError && err.status === 409 ? (err.body as Partial<ApiConflict> | null) : null;
  if (!body?.conflicts?.length || !body.message) return null;
  const shown = (c: ApiConflict['conflicts'][number]) => {
    // A list (a meeting's next steps) by its size; long text (minutes) shortened.
    if (Array.isArray(c.value)) return c.value.length === 1 ? '1 item' : `${c.value.length} items`;
    const v = c.label ?? (c.value === null || c.value === undefined || c.value === '' ? 'empty' : String(c.value));
    return v === 'empty' ? 'empty' : `“${v.length > 80 ? v.slice(0, 78) + '…' : v}”`;
  };
  const now = body.conflicts.length === 1 ? `It now says ${shown(body.conflicts[0]!)}.` : `It now says ${body.conflicts.map(shown).join(', ')}.`;
  return `${body.message} ${now}`;
};
/** Which lists a live change hint means re-reading (see loadWorkspace). */
const PARTS_OF: Record<string, Part[]> = {
  // The getting-started checklist (CD-68, steps from CD-115) ticks itself from these records.
  deal: ['deals', 'onboarding'],
  deal_contact: ['deals'],
  deal_line: ['lines', 'deals'],
  task: ['tasks'],
  company: ['companies', 'onboarding'],
  contact: ['contacts', 'onboarding'],
  product: ['products', 'onboarding'],
  funnel: ['funnels', 'onboarding'],
  activity: [],
  // Meetings (CD-130) aren't part of the workspace load: the meeting slice re-reads them.
  meeting: [],
  visit_plan: ['visitPlans'],
  // People (milestone 13) aren't part of the workspace load: the people slice re-reads them. Reporting
  // lines and roles also decide whose visit plans a manager sees (CD-142).
  employee: ['visitScope', 'visitPlans'],
  employee_role: ['visitScope'],
  department: [],
  team: [],
  // Projects (milestone 14) aren't part of the workspace load: screens re-read them (store/projects.ts).
  project_type: [],
  project: [],
  // Renamed projects or tasks (CD-143): the workspace settings carry the names.
  workspace: ['workspace'],
  // Time off (CD-163) isn't part of the workspace load: the screens showing it read it again (timeOffRev).
  timeoff: [],
  timeoff_policy: [],
  timeoff_reason: [],
  // Holidays (CD-153) aren't part of the workspace load either: the Timesheet and the request form read them again.
  holiday: [],
};
/**
 * Which rows of each list a change hint names (CD-98), so a live update re-reads just those: by id,
 * or by deal for lines and to-dos. A list the hint affects but doesn't name rows for (funnels,
 * the checklist) or a hint without ids (over 50 rows changed) is read whole.
 */
function rowsOf(e: LiveEvent): Partial<Record<Part, readonly string[] | null>> {
  const ids = e.ids ?? null;
  const deals = e.dealIds ?? null;
  switch (e.type) {
    case 'deal':
      return { deals: ids };
    case 'deal_contact':
      return { deals };
    case 'deal_line':
      return { lines: deals, deals };
    case 'task':
      return { tasks: deals };
    case 'company':
      return { companies: ids };
    case 'contact':
      return { contacts: ids };
    case 'product':
      return { products: ids };
    case 'visit_plan':
      return { visitPlans: ids };
    default:
      return {};
  }
}
/** How long a toast with Undo stays (CD-532): a little longer than a plain one, so there is time to press it. */
const UNDO_TOAST_MS = 4000;
const ALL_PARTS: Part[] = ['funnels', 'companies', 'contacts', 'deals', 'products', 'lines', 'tasks', 'team', 'customFields', 'bonus', 'onboarding', 'visitPlans', 'visitScope'];
/** A contact with none of the CD-361 details filled in. */
const EMPTY_EXTRA: ContactExtra = { orgUnit: '', source: '', influence: '', birthday: '', spouseName: '', children: '', pets: '' };
const EMPTY_CONTACT: NewContactDraft = { name: '', role: '', email: '', phone: '', linkedin: '', buyerRole: '', notes: '' };
const DISCOVERY_FIELDS = ['headline', 'need', 'constraint', 'decisionMaker', 'discoveryDate'] as const satisfies readonly (keyof Lead & keyof DealInput)[];
/** Qualification text (CD-362), saved as you type like the discovery notes. */
const QUALIFICATION_TEXT = ['pain', 'painSolution', 'qualificationOther'] as const satisfies readonly (keyof Lead & keyof DealInput)[];
/** Workspace settings as the API names them. */
const WORKSPACE_FIELDS: Partial<Record<keyof Workspace, keyof WorkspaceInput>> = {
  name: 'name',
  currency: 'currency',
  timezone: 'timezone',
  fiscalMonth: 'fiscalYearStartMonth',
  customerEmailLanguage: 'customerEmailLanguage',
  employeeDefaultWeeklyHours: 'employeeDefaultWeeklyHours',
  employeeNumberRequired: 'employeeNumberRequired',
  employeeSelfEditBank: 'employeeSelfEditBank',
  ceoEmployeeId: 'ceoEmployeeId',
  autoCreateProjects: 'autoCreateProjects',
  hourLimitMode: 'hourLimitMode',
  modules: 'modules',
  timesheet: 'timesheet',
  country: 'country',
};
/** Profile fields as the API names them. */
const PROFILE_FIELDS: Partial<Record<keyof Profile, keyof ProfileInput>> = {
  name: 'displayName',
  title: 'jobTitle',
  phone: 'phone',
  language: 'language',
  dateFormat: 'dateFormat',
  startPage: 'startPage',
  defaultFunnelId: 'defaultFunnelId',
  digest: 'dailyDigest',
  dealAssigned: 'notifyDealAssigned',
  meetingInvites: 'notifyMeetingInvites',
  visitPlans: 'notifyVisitPlans',
  orgChanges: 'notifyOrgChanges',
  taskAssigned: 'notifyTaskAssigned',
  timeOffBalance: 'notifyTimeoffBalance',
  timeOffApprovals: 'notifyTimeoffApprovals',
  sickLeaveNotices: 'notifySickLeave',
  hourLimits: 'notifyHourLimits',
  proposalApprovals: 'notifyProposalApprovals',
};

/** What a profile save is called in its toast ("Your name saved") and its error; the rest are notification switches. */
const PROFILE_WORDS: Partial<Record<keyof Profile, string>> = {
  name: 'your name',
  title: 'your job title',
  phone: 'your phone',
  language: 'your language',
  dateFormat: 'your date format',
  startPage: 'your start page',
  defaultFunnelId: 'your default funnel',
};

function useStoreImpl(data: WorkspaceData, session: Session) {
  const [s, setState] = useState<State>(() => loadInitial(data));
  const ref = useRef(s);
  ref.current = s;
  const navigate = useNavigate();
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Documents being generated that the store follows (CD-13), by id; and deals whose documents were loaded. */
  const docPolls = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const docsRequested = useRef(new Set<string>());
  const placeholderRef = useRef<Promise<PlaceholderReference> | null>(null);
  /** Debounced writes that haven't been sent yet, by field key (see saveLater). */
  const saveTimers = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>());
  /** While Workspace settings is open, every save shows a toast (CD-524); see `settingsToasts()`. */
  const settingsToasts = useRef(false);
  /** Writes sent but not answered yet; `writeSeq` counts every write started. */
  const inFlight = useRef(0);
  /** The Products tab's line edits, saved one after another per opportunity (CD-557). */
  const lineQueue = useRef(lineSaveQueue<DealLine>());
  const writeSeq = useRef(0);
  const logGen = useRef(new Map<string, { gen: number; writing: number }>());
  const idleWaiters = useRef<(() => void)[]>([]);
  const reloading = useRef<Promise<void> | null>(null);
  const logRequested = useRef(new Set<string>());
  const pendingTasks = useRef(new Map<string, TaskInput>());
  /** Live updates (CD-20): lists to re-read and deals whose timeline to re-read, gathered over a short pause. */
  // rows: per list, the rows to re-read (CD-98); null = the whole list.
  /** The meeting slice's bookkeeping (CD-130). */
  const meetingRt = useRef(newMeetingRuntime());
  /** The people slice's bookkeeping (milestone 13). */
  const peopleRt = useRef(newPeopleRuntime());
  const livePending = useRef({ parts: new Set<Part>(), rows: new Map<Part, Set<string> | null>(), logs: new Set<string>(), touched: new Set<string>(), timer: undefined as ReturnType<typeof setTimeout> | undefined, running: false, lastFull: 0 });

  const set = useCallback((u: Updater) => setState((prev) => ({ ...prev, ...(typeof u === 'function' ? u(prev) : u) })), []);

  useEffect(() => {
    const timers = saveTimers.current;
    const polls = docPolls.current;
    return () => {
      clearTimeout(toastTimer.current);
      polls.forEach((t) => clearTimeout(t));
      timers.forEach((t) => clearTimeout(t.timer));
    };
  }, []);

  const flash = useCallback(
    (msg: string, ms = 2600, error = false, action?: State['toastAction']) => {
      clearTimeout(toastTimer.current);
      set({ toast: msg, toastError: error, toastAction: action });
      toastTimer.current = setTimeout(() => set({ toast: '', toastAction: undefined }), ms);
    },
    [set],
  );
  /** Timeline entries of to-dos ticked on Today, waiting until their Undo toast has gone (CD-532). */
  const doneLogTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const actions = useMemo(() => {
    const cur = () => ref.current;
    const mapLead = (id: string, fn: (l: Lead) => Lead) => set((x) => ({ leads: x.leads.map((l) => (l.id === id ? fn(l) : l)) }));
    /** An opportunity write whose answer stays in the last load, so a refresh of other lists keeps it (rememberDealRows). */
    const kept = async (write: Promise<ApiDeal>): Promise<ApiDeal> => {
      const deal = await write;
      rememberDealRows([deal]);
      return deal;
    };
    /** The opportunity writes of this store: every one goes through `kept`. */
    const dealApi = {
      updateDeal: (...a: Parameters<typeof crmApi.updateDeal>) => kept(crmApi.updateDeal(...a)),
      moveDeal: (...a: Parameters<typeof crmApi.moveDeal>) => kept(crmApi.moveDeal(...a)),
      markLost: (...a: Parameters<typeof crmApi.markLost>) => kept(crmApi.markLost(...a)),
      reopenDeal: (...a: Parameters<typeof crmApi.reopenDeal>) => kept(crmApi.reopenDeal(...a)),
    };
    /** Re-reads the getting-started checklist (owners and admins) after a change no live hint covers, e.g. templates. */
    const refreshChecklist = () => {
      if (!cur().onboarding) return;
      crmApi.onboarding().then(
        (onboarding) => set({ onboarding }),
        () => undefined, // the checklist just stays as it was
      );
    };

    // ------------------------------------------------------------ persistence
    /*
     * A failed save must not throw away other unsaved typing (CD-19). Reloading replaces the
     * workspace with what the database has, so it only happens once every other edit is stored:
     * `reload` first sends the debounced writes still waiting (flush), waits until no write is in
     * flight, and discards its result (and tries again) if a new write started while it loaded.
     * The failed change itself is then shown as stored (reverted), and the toast names it, so
     * the screen never silently shows a value the database doesn't have.
     */
    const isIdle = () => inFlight.current === 0 && saveTimers.current.size === 0;
    const whenIdle = () => (isIdle() ? Promise.resolve() : new Promise<void>((resolve) => idleWaiters.current.push(resolve)));
    const notifyIfIdle = () => {
      if (!isIdle()) return;
      const waiters = idleWaiters.current.splice(0);
      waiters.forEach((resolve) => resolve());
    };
    /** Sends every debounced write now instead of after the typing pause. */
    const flushSaves = () => {
      for (const { timer, run } of [...saveTimers.current.values()]) {
        clearTimeout(timer);
        run();
      }
    };
    /** Drops a debounced write that hasn't been sent (its record is being deleted). */
    const dropSave = (key: string) => {
      const pending = saveTimers.current.get(key);
      if (!pending) return;
      clearTimeout(pending.timer);
      saveTimers.current.delete(key);
      notifyIfIdle();
    };
    /** Shows a freshly loaded workspace; a funnel that was deleted can't stay open. */
    const applyData = (data: WorkspaceData, touched: Iterable<string> = []) =>
      set((x) => {
        const first = Object.keys(data.funnels)[0]!;
        const valid = (id: string) => (data.funnels[id] ? id : first);
        // Generated documents only live in this tab so far: keep them on their deal.
        const docs = new Map(x.leads.filter((l) => l.docs?.length).map((l) => [l.id, l.docs]));
        const leads = docs.size ? data.leads.map((l) => (docs.has(l.id) ? { ...l, docs: docs.get(l.id) } : l)) : data.leads;
        const now = Date.now();
        const changedAt = { ...x.changedAt };
        for (const id of touched) changedAt[id] = now;
        return {
          ...data,
          leads,
          changedAt,
          segment: valid(x.segment),
          newLeadType: valid(x.newLeadType),
        };
      });
    /** Re-reads the workspace from the API once all pending edits are saved (see above). */
    const reload = (): Promise<void> => {
      reloading.current ??= (async () => {
        try {
          flushSaves();
          for (let attempt = 0; attempt < 5; attempt++) {
            await whenIdle();
            const seq = writeSeq.current;
            const data = await loadWorkspace(session.tenant.role);
            if (seq === writeSeq.current && isIdle()) {
              applyData(data);
              return;
            }
          }
        } catch (err) {
          flash('Could not refresh: ' + errText(err));
        } finally {
          reloading.current = null;
        }
      })();
      return reloading.current;
    };
    /**
     * Runs an API write, then `then` on success. On failure it names what wasn't saved and why,
     * and reloads (after the other pending edits are saved) so the screen matches the database.
     */
    const save = async (write: () => Promise<unknown>, then?: () => unknown, what = 'your change', saved?: string) => {
      inFlight.current++;
      writeSeq.current++;
      let failed: unknown = null;
      try {
        await write();
      } catch (err) {
        failed = err ?? new Error('Unknown error');
      } finally {
        inFlight.current--;
        notifyIfIdle();
      }
      if (failed) {
        // Workspace settings say it the design's way (CD-524); the reload restores the saved value.
        if (settingsToasts.current) flash('Could not save. Try again.', 4000, true);
        else flash(conflictText(failed) ?? `Not saved: ${what} (${errText(failed)}). It was reset to the saved value.`, conflictText(failed) ? 10_000 : 7000);
        await reload();
        return;
      }
      try {
        await then?.();
      } catch (err) {
        flash('Saved, but could not refresh: ' + errText(err));
        return;
      }
      // In Workspace settings every save says so (CD-524): a specific text, or "Changes saved".
      if (settingsToasts.current) flash(saved ?? 'Changes saved');
    };
    /** Coalesces typing into one write per field (inputs call their action on every keystroke). */
    const saveLater = (key: string, write: () => Promise<unknown>, what?: string, after?: () => unknown, saved?: string) => {
      clearTimeout(saveTimers.current.get(key)?.timer);
      const run = () => {
        saveTimers.current.delete(key);
        void save(write, after, what, saved);
      };
      saveTimers.current.set(key, { timer: setTimeout(run, 600), run });
    };
    /**
     * Per opportunity: a counter that each timeline read and each note write moves, and the note writes
     * still running. A read that another read or a note write overtook, or that comes back while a note
     * write runs, is dropped, so an older answer never wipes a note just added, changed or deleted
     * (Bugbot on #263); the write's own read follows.
     */
    const logState = (leadId: string) => {
      let st = logGen.current.get(leadId);
      if (!st) logGen.current.set(leadId, (st = { gen: 0, writing: 0 }));
      return st;
    };
    const refreshLog = async (leadId: string) => {
      const st = logState(leadId);
      const gen = ++st.gen;
      const rows = await crmApi.activities(leadId);
      if (st.gen !== gen || st.writing) return;
      set((x) => ({ log: { ...x.log, [leadId]: rows.map((a) => mapActivity(a, x.workspace.timezone)) }, logLoaded: { ...x.logLoaded, [leadId]: true } }));
    };
    /** The version this tab shows of a record: its edits say they are based on it (If-Match, CD-20). */
    const ver = (kind: HistoryEntity, id: string): string | undefined => cur().versions[`${kind}:${id}`];

    // ------------------------------------------------------------ live updates (CD-20)
    /*
     * A change hint from another tab or person names what changed. After a short pause (hints come
     * in bursts) the lists it affects are read again and shown. Like `reload`, it never overwrites
     * what this tab is editing: it waits until this tab's own edits are saved (without sending
     * typing early), and throws its result away if an edit started while it loaded. An edit made
     * on top of an older version is caught by the API instead (409, see conflictText). Timelines of
     * deals this tab has loaded are re-read too. Errors stay quiet: the next hint or focus retries.
     */
    const queueRefresh = (parts: Iterable<Part>, logs: Iterable<string> = [], touched: Iterable<string> = [], delay = 300, rows: Partial<Record<Part, readonly string[] | null>> = {}) => {
      const p = livePending.current;
      for (const x of parts) {
        const had = p.parts.has(x);
        p.parts.add(x);
        const ids = rows[x];
        const pending = p.rows.get(x);
        // Whole beats rows: a list already due to be read whole stays whole.
        if (!ids || (had && pending === undefined) || pending === null) p.rows.set(x, null);
        else p.rows.set(x, new Set([...(pending ?? []), ...ids]));
      }
      for (const x of logs) p.logs.add(x);
      for (const x of touched) p.touched.add(x);
      clearTimeout(p.timer);
      p.timer = setTimeout(() => void runRefresh(), delay);
    };
    const runRefresh = async () => {
      const p = livePending.current;
      if (p.running) return; // the running refresh picks the new hints up when it is done
      p.running = true;
      let retryLater = false;
      try {
        while (p.parts.size || p.logs.size) {
          const parts = new Set(p.parts);
          const rows = new Map(p.rows);
          const logs = [...p.logs];
          const touched = [...p.touched];
          p.parts.clear();
          p.rows.clear();
          p.logs.clear();
          p.touched.clear();
          for (const id of logs) if (logRequested.current.has(id)) await refreshLog(id).catch(() => undefined);
          if (parts.size === 0) continue;
          let applied = false;
          for (let attempt = 0; attempt < 5 && !applied; attempt++) {
            await whenIdle();
            if (reloading.current) await reloading.current;
            const seq = writeSeq.current;
            const changed: Changed = {};
            for (const [part, ids] of rows) if (ids) changed[part] = ids;
            const data = await loadWorkspace(session.tenant.role, parts, changed);
            if (seq === writeSeq.current && isIdle()) {
              applyData(data, touched);
              applied = true;
            }
          }
          if (!applied) {
            parts.forEach((x) => p.parts.add(x));
            rows.forEach((ids, x) => {
              const pending = p.rows.get(x);
              p.rows.set(x, ids === null || pending === null ? null : new Set([...ids, ...(pending ?? [])]));
            });
            touched.forEach((x) => p.touched.add(x));
            retryLater = true;
            break;
          }
        }
      } catch {
        retryLater = true;
      } finally {
        p.running = false;
        if (p.parts.size || p.logs.size) queueRefresh([], [], [], retryLater ? 3000 : 300);
      }
    };
    // ------------------------------------------------------------ meetings (CD-130)
    const meetings = meetingActions({
      cur,
      set,
      flash,
      rt: meetingRt.current,
      me: session.userId,
      role: session.tenant.role,
      errText,
      conflictText,
      // A meeting write logged on the deal's timeline (and, marked as held, its last contact): read both again.
      dealChanged: (dealId) => queueRefresh(['deals'], [dealId], [dealId], 300, { deals: [dealId] }),
      tasksChanged: (dealId) => queueRefresh(['tasks'], [dealId], [dealId], 100),
    });

    // ------------------------------------------------------------ people (milestone 13) and the employee card (CD-140)
    const people = peopleActions({ cur, set, flash, rt: peopleRt.current, errText });
    const employeeCard = employeeCardActions({
      cur,
      set,
      flash,
      errText,
      conflictText,
      refreshTeam: async () => {
        try {
          set({ team: mapTeam(await crmApi.team()) });
        } catch {
          // the next reload shows it
        }
      },
      refreshPeople: () => people.refresh(),
    });

    /** Everything this tab shows, after the stream was down (hints may be missing) or on focus. */
    const refreshAll = () => {
      livePending.current.lastFull = Date.now();
      meetings.refreshAll();
      employeeCard.onLive({ type: 'resync' });
      people.refresh();
      queueRefresh(ALL_PARTS, logRequested.current);
    };
    /** The status of these companies from the API, leaving their other fields as they are here (CD-358). */
    const applyStatusRows = (list: readonly ApiCompany[]) => {
      // The last load keeps the rows too: a refresh of other lists must not put back the old status (CD-534 QA).
      rememberCompanyRows(list);
      const rows = new Map(list.map((r) => [r.id, r]));
      set((x) => ({
        extraCompanies: x.extraCompanies.map((c) => {
          const r = c.id ? rows.get(c.id) : undefined;
          return r ? { ...c, status: r.status, statusManual: r.statusSetManually, statusChangedAt: r.statusChangedAt, lastActivity: r.lastActivity ?? c.lastActivity } : c;
        }),
      }));
    };
    /** The status (and last activity) a saved company came back with, nothing else of it. */
    const applyStatus = (row: ApiCompany) => applyStatusRows([row]);
    const refreshCompanyStatus = async (ids: readonly string[]) => {
      try {
        applyStatusRows(await crmApi.companies(ids));
      } catch {
        // the next refresh catches up
      }
    };
    const onLiveEvent = (e: LiveEvent) => {
      // Visit plan progress (CD-135) counts meetings: any meeting or plan change, also this tab's, recounts it.
      if (e.type === 'resync' || e.type === 'meeting' || e.type === 'visit_plan') set((x) => ({ visitRev: x.visitRev + 1 }));
      // The org structure (CD-138) is read again by the screens showing it (store/org.ts).
      if (e.type === 'resync' || PEOPLE_HINTS.has(e.type)) set((x) => ({ orgRev: x.orgRev + 1 }));
      // Project types and projects (CD-272) are read again by the screens showing them.
      // Logged hours show on projects (CD-277): a time entry change reads them again too.
      if (e.type === 'resync' || e.type === 'project_type' || e.type === 'project' || e.type === 'timesheet') set((x) => ({ projectRev: x.projectRev + 1 }));
      // Tasks (CD-146) too, and when their project changes (its name, stage or status shows on them).
      // Time entries (CD-152) change a task's People and hours card and a work order's time too.
      if (e.type === 'resync' || e.type === 'task' || e.type === 'project' || e.type === 'project_type' || e.type === 'timesheet') set((x) => ({ taskRev: x.taskRev + 1 }));
      // Work orders (CD-265), also when their project changes.
      if (e.type === 'resync' || e.type === 'work_order' || e.type === 'project' || e.type === 'timesheet') set((x) => ({ workOrderRev: x.workOrderRev + 1 }));
      // The Timesheet (CD-152): its own entries, days and rows, and the tasks, work orders and projects on its rows.
      // Holidays (CD-153) and the workspace's timesheet settings change everyone's week.
      if (e.type === 'resync' || e.type === 'timesheet' || e.type === 'task' || e.type === 'work_order' || e.type === 'project' || e.type === 'holiday' || e.type === 'workspace')
        set((x) => ({ timesheetRev: x.timesheetRev + 1 }));
      // Time off (CD-163): policies, profiles and entitlements; an employee's start date changes their entitlement too.
      // Reasons and holidays (CD-165) change what a request form shows and counts.
      if (e.type === 'resync' || e.type === 'timeoff' || e.type === 'timeoff_policy' || e.type === 'timeoff_reason' || e.type === 'holiday' || e.type === 'employee' || e.type === 'workspace') set((x) => ({ timeOffRev: x.timeOffRev + 1 }));
      // Today's status (CD-162): approved and pending time off, sick leave and absence lines, hours, holidays, settings and people.
      if (e.type === 'resync' || e.type === 'timeoff' || e.type === 'timesheet' || e.type === 'holiday' || e.type === 'workspace' || PEOPLE_HINTS.has(e.type)) set((x) => ({ statusRev: x.statusRev + 1 }));
      // People lists (Roles & permissions, CD-142) re-read on any employee or role change, this tab's own included.
      if (e.type === 'resync' || e.type === 'employee' || e.type === 'employee_role') set((x) => ({ peopleRev: x.peopleRev + 1 }));
      if (e.type === 'resync') return refreshAll();
      // People (milestone 13): the directory (chart, list, Ctrl/⌘K), open employee cards and their
      // pickers. This tab's own changes too (CD-225): a department added in the panel must show in
      // the card's Department field, a new head on the chart. Both wait a moment (hints come in bursts).
      if (PEOPLE_HINTS.has(e.type)) {
        people.onLive(e);
        employeeCard.onLive(e, e.client === CLIENT_ID);
        if (!PARTS_OF[e.type]?.length) return;
      }
      // A company's status (CD-358) moves on the server after this tab's own saves too (its fields, a
      // contact, a deal): read just the status back, never the fields that may still be being edited.
      if (e.client === CLIENT_ID && e.type === 'company' && e.ids?.length) void refreshCompanyStatus(e.ids);
      if (e.client === CLIENT_ID) return; // this tab's own change: the screen has it already
      if (e.type === 'meeting') return meetings.onLive(e);
      const parts = PARTS_OF[e.type] ?? ALL_PARTS;
      const dealIds = [...(e.dealIds ?? []), ...(e.type === 'deal' ? (e.ids ?? []) : [])];
      const logs = e.dealIds === null ? [...logRequested.current] : dealIds.filter((id) => logRequested.current.has(id));
      queueRefresh(parts, logs, e.type === 'activity' ? [] : [...(e.ids ?? []), ...(e.dealIds ?? [])], 300, rowsOf(e));
    };
    /** Fallback when hints were missed (a sleeping laptop, a proxy that dropped the stream). */
    const onFocus = () => {
      if (Date.now() - livePending.current.lastFull > 10_000) refreshAll();
    };

    /** Loads the activity history of these leads once (screens call it when they open). */
    const ensureLog = (leadIds: string[]) => {
      for (const id of leadIds) {
        if (logRequested.current.has(id)) continue;
        logRequested.current.add(id);
        refreshLog(id).catch(() => logRequested.current.delete(id));
      }
    };

    /**
     * Loads the stage history of every deal (CD-61) for the conversion metrics. Overview calls it
     * each time it opens, so moves made since are included.
     */
    const refreshHistory = async () => {
      try {
        const rows = await crmApi.stageHistory();
        set({ stageHistory: rows.map(mapStageChange) });
      } catch (err) {
        flash('Could not load the stage history: ' + errText(err));
      }
    };

    // ------------------------------------------------------------ documents (CD-13)
    /**
     * Loads the workspace's document templates (Settings, the deal's Documents tab, generation).
     * `afterUndo`: an Undo toast is up (a move that opened generation, CD-535), so a failure is not a
     * toast (it would replace that one) but `templatesError`, which the generation dialog shows with
     * Try again (a retry that never toasts either).
     */
    const loadTemplates = async (afterUndo = false) => {
      // A retry from the dialog shows "Loading templates…" again while it runs.
      if (afterUndo) set({ templatesError: null });
      try {
        set({ templates: await docsApi.templates(), templatesError: null });
      } catch (err) {
        const text = 'Could not load the document templates: ' + errText(err);
        if (afterUndo) set({ templatesError: text });
        else flash(text);
      }
    };
    const putDoc = (doc: DealDoc) =>
      set((x) => {
        const list = x.dealDocs[doc.dealId] || [];
        const next = list.some((d) => d.id === doc.id) ? list.map((d) => (d.id === doc.id ? doc : d)) : [doc, ...list];
        return { dealDocs: { ...x.dealDocs, [doc.dealId]: next } };
      });
    /** Follows a document the worker is generating until it is ready or failed. */
    const pollDoc = (doc: DealDoc) => {
      if (docPolls.current.has(doc.id)) return;
      const started = Date.now();
      const tick = async () => {
        try {
          const latest = await docsApi.document(doc.id);
          putDoc(latest);
          if (!docBusy(latest)) {
            docPolls.current.delete(doc.id);
            if (latest.status === 'ready') flash(`${latest.name} is ready`);
            else flash(`Could not generate ${latest.name}: ${latest.error ?? 'unknown error'}`, 7000);
            void refreshLog(latest.dealId).catch(() => undefined);
            return;
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            docPolls.current.delete(doc.id);
            return;
          }
        }
        // The worker normally takes a second or two; keep asking for a few minutes, slowing down.
        if (Date.now() - started > 5 * 60_000) {
          docPolls.current.delete(doc.id);
          return;
        }
        docPolls.current.set(doc.id, setTimeout(tick, Date.now() - started < 20_000 ? 700 : 3000));
      };
      docPolls.current.set(doc.id, setTimeout(tick, 400));
    };
    /** Loads a deal's documents once per session (and follows any still being generated). */
    const ensureDocs = (leadId: string) => {
      if (docsRequested.current.has(leadId)) return;
      docsRequested.current.add(leadId);
      docsApi
        .documents(leadId)
        .then((docs) => {
          set((x) => ({ dealDocs: { ...x.dealDocs, [leadId]: docs } }));
          docs.filter(docBusy).forEach(pollDoc);
        })
        .catch((err) => {
          docsRequested.current.delete(leadId);
          flash('Could not load the documents: ' + errText(err));
        });
    };
    /** Queues a document for the worker; returns it (queued) or null when that failed. */
    const generateDoc = async (leadId: string, templateId: string): Promise<DealDoc | null> => {
      try {
        const doc = await docsApi.generate(leadId, templateId);
        putDoc(doc);
        pollDoc(doc);
        return doc;
      } catch (err) {
        flash('Could not generate the document: ' + errText(err), 7000);
        return null;
      }
    };
    /** Opens the generation dialog for a deal (on entering a Proposal stage, or from its Documents tab). */
    const startGeneration = (leadId: string, afterUndo = false) => {
      set({ genOpen: true, genLead: leadId, genDocId: null });
      void loadTemplates(afterUndo);
    };

    /**
     * Moves a deal to another stage of its funnel. The advance gate (CD-363, and a pending approval,
     * CD-535) is checked here as the API applies it, so a refused move says why instead of moving and
     * snapping back; the API refuses it anyway (409). The question before Won with no value is the
     * caller's (movePlanFor says when). `undo`: the toast is "Moved to [stage]." with Undo, which moves
     * it back, the closing date the win replaced too (the Pipeline, CD-535). `undoing` is that Undo: no
     * gate here (the API lets the person put the deal back where it just was, isUndo in stage-gate.ts),
     * and `restoreClose` is the closing date to put back after the move; `restoreState` is the card's
     * time in the stage and late tag as they were (the API restores the entry time, and the workspace
     * is read again after an Undo so the card matches it).
     */
    const moveLead = (leadId: string, stageId: string, opts: { undo?: boolean; quiet?: boolean; undoing?: boolean; restoreClose?: string; restoreState?: Pick<Lead, 'stall' | 'lateDays' | 'stageSince'> } = {}) => {
      const lead = leadById(cur(), leadId);
      if (!lead || lead.stage === stageId) return;
      const plan = movePlanFor(cur(), lead, stageId);
      if (plan.kind === 'stay') return;
      if (plan.kind === 'refused' && !opts.undoing) {
        flash(plan.message, 7000, true);
        return;
      }
      const stages = stagesFor(cur(), lead.segment);
      const stage = stages.find((st) => st.id === stageId)!;
      const before = { stage: lead.stage, closeDate: lead.closeDate ?? '', state: { stall: lead.stall, lateDays: lead.lateDays, stageSince: lead.stageSince } };
      // Won today closes it today (CD-477), as the API records it; out of Won it has no closing date again.
      const wasWon = stages.find((st) => st.id === lead.stage)?.won;
      const closeDate = opts.restoreClose !== undefined ? { closeDate: opts.restoreClose } : stage.won ? { closeDate: todayIso(cur().workspace.timezone) } : wasWon ? { closeDate: '' } : {};
      // An Undo puts the time in the stage and the late tag back as they were; a move starts them over.
      const state = opts.restoreState ?? { stall: 0, lateDays: 0, stageSince: new Date().toISOString() };
      mapLead(leadId, (l) => ({ ...l, ...closeDate, ...state, stage: stageId, outcome: stage.won ? 'won' : 'open' }));
      const restore = opts.restoreClose;
      const saved = save(
        async () => {
          const moved = await dealApi.moveDeal(leadId, stageId);
          // Undo out of Won: the closing date it had before the win, based on the version the move left.
          if (restore !== undefined && (moved.closeDate ?? '') !== restore) await dealApi.updateDeal(leadId, { closeDate: restore || null }, moved.updatedAt);
        },
        // After an Undo the workspace is read again: the entry time the API restored, as the card shows it.
        () => (opts.undoing ? Promise.all([refreshLog(leadId), reload()]) : refreshLog(leadId)),
        'the stage move',
      );
      if (opts.quiet) return;
      // Entering a Proposal stage opens the generation dialog, not when it has its proposal already
      // (one per opportunity, CD-120). The Undo toast shows as well, so that move can be undone too.
      const generate = stage.doc === 'Proposal' && AUTO_GENERATE_DOCS && !hasLiveProposal(cur().dealDocs[leadId]);
      if (generate) startGeneration(leadId, !!opts.undo);
      if (opts.undo) {
        // Undo after Won moves it back; the project the win created stays (Aleksandar, 29 Nov).
        // After the move is saved, so the API sees the two in order.
        const undo = () => {
          set({ toast: '', toastAction: undefined });
          if (generate) set({ genOpen: false, genLead: null });
          void saved.then(() => moveLead(leadId, before.stage, { quiet: true, undoing: true, restoreState: before.state, ...(stage.won || wasWon ? { restoreClose: before.closeDate } : {}) }));
        };
        flash(movedText(stage.name), UNDO_TOAST_MS, false, { label: 'Undo', run: undo });
      } else if (!generate) flash('Moved to ' + stage.name + ' · next activity: ' + stage.activity);
    };

    /** A timeline entry made here, by the signed-in person unless `actor` says otherwise (CD-318). */
    const pushLog = (leadId: string, draft: Omit<LogEntry, 'actor'> & { actor?: string | null }) => {
      const entry: LogEntry = { actor: session.userName, ...draft };
      set((x) => ({ log: { ...x.log, [leadId]: [entry, ...(x.log[leadId] || [])] } }));
      void save(() => crmApi.logActivity(leadId, { channel: channelOf(entry.channel), title: entry.title, detail: entry.detail || null }), undefined, 'the timeline entry');
    };

    // ------------------------------------------------------------ deal products (CD-83)
    /**
     * Saves what the deal's "Products" dialog shows, all at once: currency, tax mode, lines,
     * discounts and installments. New lines, discounts and installments have ids starting with
     * "new-" and are sent without one. The API recalculates the deal value.
     */
    const saveDealProducts = async (leadId: string, draft: DealProductsDraft): Promise<boolean> => {
      const keep = (id: string) => (id.startsWith('new-') ? {} : { id });
      const input: DealProductsInput = {
        currency: draft.currency,
        taxMode: draft.taxMode,
        lines: draft.lines.map((l) => ({
          ...keep(l.id),
          productId: l.itemId,
          description: l.description.trim() || null,
          startDate: l.start || null,
          quantity: num(l.qty),
          unitPrice: num(l.price),
          discountKind: l.discountKind,
          discountValue: num(l.discount),
          vatRate: num(l.vat),
          billingFrequency: l.frequency,
          billingCycles: l.frequency === 'one_time' ? null : l.cycles,
        })),
        discounts: draft.discounts.map((d) => ({ ...keep(d.id), label: d.label.trim(), kind: d.kind, value: num(d.value) })),
        installments: draft.installments.map((x) => ({ ...keep(x.id), description: x.description.trim(), date: x.date || null, amount: num(x.amount) })),
      };
      inFlight.current++;
      writeSeq.current++;
      try {
        const res = await crmApi.saveDealProducts(leadId, input);
        const lines = res.lines.map(mapLine);
        lineQueue.current.record(leadId, lines);
        set((y) => ({
          dealLines: { ...y.dealLines, [leadId]: lines },
          leads: y.leads.map((l) => {
            if (l.id !== leadId) return l;
            const next = { ...l, currency: draft.currency, taxMode: draft.taxMode, discounts: draft.discounts, installments: draft.installments };
            return { ...next, value: money(dealTotals(lines, next.taxMode, next.discounts).subtotal, curOf(y, next)) };
          }),
        }));
      } catch (err) {
        flash('Not saved: the opportunity products (' + errText(err) + ')', 7000);
        return false;
      } finally {
        inFlight.current--;
        notifyIfIdle();
      }
      void reload();
      return true;
    };

    /**
     * One line changed (or removed) in the Products tab's table (CD-557). The API only takes the
     * whole set (PUT, as the products dialog sends it), so the set is built from what is saved now,
     * with this change, and the saves go one after another: a second edit waits for the first and
     * starts from the lines that save returned (the store's snapshot only catches up on
     * the next render), never from a stale copy; see `lineSaveQueue`. Resolves whether it was saved.
     */
    const editDealLines = (leadId: string, change: (lines: DealLine[]) => DealLine[]): Promise<boolean> => {
      const run = async () => {
        const lead = leadById(cur(), leadId);
        if (!lead) return false;
        return saveDealProducts(leadId, {
          currency: curOf(cur(), lead).currency,
          taxMode: lead.taxMode,
          lines: change(lineQueue.current.startFrom(leadId, () => linesOf(cur(), lead)).map((l) => ({ ...l }))),
          discounts: lead.discounts.map((d) => ({ ...d })),
          installments: lead.installments.map((i) => ({ ...i })),
        });
      };
      return lineQueue.current.run(leadId, run);
    };
    const setDealLine = (leadId: string, lineId: string, patch: Partial<Pick<DealLine, 'qty' | 'price'>>) => editDealLines(leadId, (lines) => lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)));
    /** Removes a product from the opportunity; Undo puts it back (as a new line: the old one is gone). */
    const removeDealLine = async (leadId: string, lineId: string, name: string) => {
      const before = linesOf(cur(), leadById(cur(), leadId)).find((l) => l.id === lineId);
      if (!before || !(await editDealLines(leadId, (lines) => lines.filter((l) => l.id !== lineId)))) return;
      flash(name + ' removed.', UNDO_TOAST_MS, false, { label: 'Undo', run: () => void editDealLines(leadId, (lines) => [...lines, { ...before, id: 'new-undo-' + lineId }]) });
    };

    // ------------------------------------------------------------ notes (CD-558)
    /**
     * The Notes tab's writes. Each shows its result at once (the API's answer has the note's id),
     * then reads the timeline again; a failed write says so and changes nothing here (the tab keeps
     * what was typed). Each resolves whether it was saved.
     */
    const noteWrite = async (leadId: string, write: () => Promise<void>, failed: string): Promise<boolean> => {
      const st = logState(leadId);
      st.gen++;
      st.writing++;
      inFlight.current++;
      writeSeq.current++;
      try {
        await write();
      } catch (err) {
        flash(`${failed} (${errText(err)}).`, 7000);
        return false;
      } finally {
        st.writing--;
        inFlight.current--;
        notifyIfIdle();
        // Read the timeline again whether or not the write went through: a read it dropped (even the
        // first load) is replaced by this one (Bugbot on #263).
        void refreshLog(leadId).catch(() => undefined);
      }
      return true;
    };
    const addNote = async (leadId: string, text: string): Promise<boolean> => {
      const ok = await noteWrite(
        leadId,
        async () => {
          const row = await crmApi.logActivity(leadId, { channel: 'NT', title: 'Note', detail: text.trim() });
          const entry = mapActivity({ ...row, actor: row.actor ?? { userId: session.userId, name: session.userName } }, cur().workspace.timezone);
          set((x) => ({ log: { ...x.log, [leadId]: [entry, ...(x.log[leadId] || [])] } }));
        },
        'Note not saved',
      );
      if (ok) flash('Note saved.');
      return ok;
    };
    const editNote = async (leadId: string, id: string, text: string): Promise<boolean> => {
      const ok = await noteWrite(
        leadId,
        async () => {
          await crmApi.updateNote(leadId, id, text.trim());
          set((x) => ({ log: { ...x.log, [leadId]: (x.log[leadId] || []).map((e) => (e.id === id ? { ...e, detail: text.trim() } : e)) } }));
        },
        'Note not changed',
      );
      if (ok) flash('Note changed.');
      return ok;
    };
    const deleteNote = async (leadId: string, id: string): Promise<boolean> => {
      const ok = await noteWrite(
        leadId,
        async () => {
          await crmApi.deleteNote(leadId, id);
          set((x) => ({ log: { ...x.log, [leadId]: (x.log[leadId] || []).filter((e) => e.id !== id) } }));
        },
        'Note not deleted',
      );
      if (ok) flash('Note deleted.');
      return ok;
    };

    // ------------------------------------------------------------ people
    const linkPerson = (leadId: string, personId: string) => {
      const p = personById(cur(), personId);
      const contactId = p?.contactId;
      if (!p || !contactId) return;
      // An opportunity without a primary contact takes the linked one as its primary (the API does the
      // same, CD-477): the Pipeline card shows it too. The reload turns the link into the primary contact.
      const becomesPrimary = !leadById(cur(), leadId)?.contactId;
      set((x) => ({ links: { ...x.links, [leadId]: [...(x.links[leadId] || []), personId] } }));
      if (!becomesPrimary) flash(p.name + ' linked to this opportunity');
      void save(
        () => crmApi.linkContact(leadId, contactId),
        becomesPrimary
          ? async () => {
              await reload();
              // Said once the server has it: another tab may have set a primary contact meanwhile.
              flash(leadById(cur(), leadId)?.contactId === contactId ? p.name + ' is now the primary contact' : p.name + ' linked to this opportunity');
            }
          : undefined,
        'linking ' + p.name,
      );
    };
    const unlinkPerson = (leadId: string, personId: string) => {
      const p = personById(cur(), personId);
      const contactId = p?.contactId;
      if (!p || !contactId) return;
      if (p.primary && p.leadId === leadId) {
        flash(p.name + ' is the primary contact of this opportunity');
        return;
      }
      set((x) => ({ links: { ...x.links, [leadId]: (x.links[leadId] || []).filter((i) => i !== personId) } }));
      void save(() => crmApi.unlinkContact(leadId, contactId), undefined, 'unlinking ' + p.name);
    };

    const CONTACT_FIELDS: Partial<Record<keyof Person, keyof ContactInput>> = {
      name: 'fullName',
      role: 'jobTitle',
      email: 'email',
      phone: 'phone',
      linkedin: 'linkedin',
      buyerRole: 'buyerRole',
      notes: 'notes',
      // Details and personal details (CD-361)
      orgUnit: 'orgUnit',
      source: 'source',
      influence: 'influence',
      birthday: 'birthday',
      spouseName: 'spouseName',
      children: 'children',
      pets: 'pets',
    };
    const FIELD_WORDS: Partial<Record<keyof Person, string>> = { role: 'job title', buyerRole: 'role in the decision', orgUnit: 'org unit', influence: 'influence on the opportunity', spouseName: 'spouse' };
    const patchPerson = (id: string, patch: Partial<Person>) => {
      const p = personById(cur(), id);
      const contactId = p?.contactId;
      if (!p || !contactId) return;
      if (patch.ownerId) {
        const ownerUserId = patch.ownerId;
        void save(() => crmApi.updateContact(contactId, { ownerUserId }, ver('contact', contactId)), reload, `${p.name}'s owner`);
      }
      for (const [k, v] of Object.entries(patch)) {
        const field = CONTACT_FIELDS[k as keyof Person];
        const text = String(v ?? '');
        // An empty role in the decision or birthday is "none" (null), not an empty string (CD-361).
        const value = (field === 'buyerRole' || field === 'birthday') && !text ? null : text;
        if (field && !(field === 'fullName' && !text.trim())) saveLater(`contact:${contactId}:${field}`, () => crmApi.updateContact(contactId, { [field]: value }, ver('contact', contactId)), `${p.name}'s ${FIELD_WORDS[k as keyof Person] ?? k}`);
      }
      const withInitials = patch.name !== undefined ? { ...patch, initials: initialsOf(patch.name) } : patch;
      if (p.primary) {
        const map: Record<string, string> = { name: 'contact', role: 'role', email: 'email', phone: 'phone', buyerRole: 'buyerRole', notes: 'contactNotes', linkedin: 'contactLinkedin', initials: 'initials', ownerId: 'contactOwnerId' };
        const lp: Record<string, unknown> = {};
        const extra: Partial<ContactExtra> = {};
        Object.entries(withInitials).forEach(([k, v]) => {
          if ((CONTACT_EXTRA_KEYS as readonly string[]).includes(k)) extra[k as keyof ContactExtra] = String(v ?? '');
          else lp[map[k] || k] = v;
        });
        set((x) => ({ leads: x.leads.map((l) => (l.contactId === contactId ? { ...l, ...lp, contactExtra: { ...(l.contactExtra ?? EMPTY_EXTRA), ...extra } } : l)) }));
      } else {
        set((x) => ({ extraPeople: x.extraPeople.map((y) => (y.id === id ? { ...y, ...withInitials } : y)) }));
      }
    };

    /**
     * The writes that move a contact to another company (CD-464, CD-533): the contact row, then the
     * deals of their old company where they are the primary contact get another contact of that
     * company, or none. Both the contact page and the New company dialog move a contact this way.
     */
    const moveContact = async (contactId: string, companyId: string) => {
      const x = cur();
      const p = allPeople(x).find((y) => y.contactId === contactId);
      const oldCompanyId = p ? companyIdOfPerson(x, p) : null;
      const affected = x.leads.filter((l) => l.contactId === contactId);
      // Only a contact of the same company replaces them; a contact without a company has no colleagues.
      const promoted = affected.length && oldCompanyId ? allPeople(x).find((y) => y.contactId && y.contactId !== contactId && companyIdOfPerson(x, y) === oldCompanyId) : undefined;
      await crmApi.updateContact(contactId, { companyId }, ver('contact', contactId));
      for (const l of affected) await dealApi.updateDeal(l.id, { primaryContactId: promoted?.contactId ?? null });
    };

    /**
     * Moves a contact to another company (CD-464), with no deal: any company, deals or not. A moved
     * primary contact is replaced on their old company's deals by another contact of that company, if
     * there is one.
     */
    const setPersonCompany = (id: string, companyId: string) => {
      const x = cur();
      const p = personById(x, id);
      const target = companyRecords(x).find((c) => c.id === companyId);
      const contactId = p?.contactId;
      if (!p || !target || !contactId || companyId === companyIdOfPerson(x, p)) return;
      void save(
        () => moveContact(contactId, companyId),
        async () => {
          await reload();
          navigate(paths.contact(contactId), { replace: true });
          flash('Contact moved to ' + target.name);
        },
        'the company of ' + p.name,
      );
    };

    // ------------------------------------------------------------ stage to-dos
    /**
     * Saves a to-do's state. Playbook to-dos are upserted by deal + stage + checklist item; off-playbook
     * to-dos by id. Changes made within the pause (done, then a note) are merged into one write.
     */
    const persistTask = (leadId: string, stageId: string, idx: number, fields: TaskInput) => {
      const x = cur();
      const lead = leadById(x, leadId);
      const item = lead ? todoItemsFor(x, lead, stageId)[idx] : undefined;
      if (!item) return;
      const key = taskKey(leadId, stageId, idx);
      pendingTasks.current.set(key, { ...pendingTasks.current.get(key), ...fields });
      const extraId = item.offPlaybook ? x.extraTodoIds[leadId + '::' + stageId]?.[item.extraIdx!] : undefined;
      const itemId = item.offPlaybook ? undefined : stagesFor(x, lead!.segment).find((st) => st.id === stageId)?.checklistIds[idx];
      saveLater('task:' + key, async () => {
        const body = pendingTasks.current.get(key) ?? {};
        pendingTasks.current.delete(key);
        if (itemId) await crmApi.upsertPlaybookTask(leadId, { stageId, checklistItemId: itemId, ...body });
        else if (extraId) await crmApi.updateTask(extraId, body);
      }, `the to-do "${item.label || 'New to-do'}"`);
    };

    const patchTask = (leadId: string, stageId: string, idx: number, patch: TaskState) => {
      const full = patch.done && !patch.by ? { at: todayLabel(cur().workspace.timezone), by: session.userName.split(' ')[0], ...patch } : patch;
      set((x) => {
        const key = taskKey(leadId, stageId, idx);
        return { tasks: { ...x.tasks, [key]: { ...x.tasks[key], ...full } } };
      });
      const fields: TaskInput = {};
      if (patch.done !== undefined) fields.done = patch.done;
      if (patch.outcome !== undefined) fields.outcome = patch.outcome;
      if (patch.note !== undefined) fields.note = patch.note;
      if (Object.keys(fields).length) persistTask(leadId, stageId, idx, fields);
    };

    const completeTask = (lead: Lead, stageId: string, idx: number, label: string) => {
      const existing = taskOf(cur(), lead.id, stageId, idx);
      if (existing.done) {
        patchTask(lead.id, stageId, idx, { done: false });
        return;
      }
      const date = todayLabel(cur().workspace.timezone);
      patchTask(lead.id, stageId, idx, { done: true, at: date, by: session.userName.split(' ')[0] });
      const stage = stagesFor(cur(), lead.segment).find((x) => x.id === stageId);
      pushLog(lead.id, {
        date,
        channel: stage ? stage.channel : 'RS',
        title: label,
        detail: (existing.note || 'Completed against the ' + (stage ? stage.name : '') + ' playbook.') + (existing.outcome ? ' · ' + existing.outcome : ''),
      });
      flash('Marked done · added to the activity timeline');
    };

    /**
     * An off-playbook to-do on a stage: blank to be named in place, or with its name (the Opportunity
     * page's add row, CD-536). Resolves whether it was saved; a refusal is already said by `save`.
     */
    const addTodo = async (leadId: string, stageId: string, label = ''): Promise<boolean> => {
      const key = leadId + '::' + stageId;
      const position = (cur().extraTodos[key] || []).length;
      const name = label.trim();
      let saved = false;
      await save(
        async () => {
          const row = await crmApi.createTask(leadId, { stageId, label: name, position });
          saved = true;
          set((x) => ({
            extraTodos: { ...x.extraTodos, [key]: [...(x.extraTodos[key] || []), name] },
            extraTodoIds: { ...x.extraTodoIds, [key]: [...(x.extraTodoIds[key] || []), row.id] },
          }));
        },
        // A named one logged "To-do added" (CD-477).
        name ? () => refreshLog(leadId) : undefined,
        'the to-do',
      );
      return saved;
    };
    const renameExtra = (leadId: string, stageId: string, extraIdx: number, val: string) => {
      const key = leadId + '::' + stageId;
      const id = cur().extraTodoIds[key]?.[extraIdx];
      set((x) => {
        const list = [...(x.extraTodos[key] || [])];
        list[extraIdx] = val;
        return { extraTodos: { ...x.extraTodos, [key]: list } };
      });
      if (!id) return;
      // A blank name isn't saved (CD-477): a draft left blank is removed, a cleared name comes back on blur.
      if (!val.trim()) return dropSave('todo-label:' + id);
      // Its first name logs "To-do added" (CD-477): reread the timeline after the save.
      saveLater('todo-label:' + id, () => crmApi.updateTask(id, { label: val.trim() }), 'the to-do name', () => refreshLog(leadId));
    };
    const removeExtra = (leadId: string, stageId: string, extraIdx: number, taskIdx: number) => {
      const key = leadId + '::' + stageId;
      const id = cur().extraTodoIds[key]?.[extraIdx];
      set((x) => {
        const list = [...(x.extraTodos[key] || [])];
        const ids = [...(x.extraTodoIds[key] || [])];
        const count = list.length;
        list.splice(extraIdx, 1);
        ids.splice(extraIdx, 1);
        // The to-dos after the removed one move up by one position.
        const tasks = { ...x.tasks };
        const first = taskIdx - extraIdx;
        for (let i = taskIdx; i < first + count; i++) {
          const nextState = tasks[taskKey(leadId, stageId, i + 1)];
          if (nextState) tasks[taskKey(leadId, stageId, i)] = nextState;
          else delete tasks[taskKey(leadId, stageId, i)];
        }
        return { extraTodos: { ...x.extraTodos, [key]: list }, extraTodoIds: { ...x.extraTodoIds, [key]: ids }, tasks };
      });
      if (id) {
        dropSave('todo-label:' + id);
        // Removing a named to-do adds "To-do removed" to the timeline (CD-477).
        void save(() => crmApi.deleteTask(id), () => refreshLog(leadId), 'removing the to-do');
      }
    };

    // ------------------------------------------------------------ tasks from the "New task" dialog
    /** Saves a new task on a lead; resolves false (after showing why) when it wasn't saved. */
    const addLeadTask = async (draft: { leadId: string; stageId: string; title: string; channel: ChannelCode; due: string; ownerId: string; note: string }): Promise<boolean> => {
      try {
        const row = await crmApi.createTask(draft.leadId, {
          stageId: draft.stageId,
          label: draft.title.trim(),
          blocksAdvance: false,
          channel: draft.channel,
          dueDate: draft.due || null,
          assigneeUserId: draft.ownerId || null,
          note: draft.note.trim() || null,
        });
        set((x) => ({ leadTasks: [...x.leadTasks, mapLeadTask(row, x.workspace.timezone)] }));
        // The backend logged "Task added" on the timeline; refresh it if it is loaded.
        if (logRequested.current.has(draft.leadId)) void refreshLog(draft.leadId).catch(() => undefined);
        return true;
      } catch (err) {
        flash('Not saved: ' + errText(err));
        return false;
      }
    };
    /**
     * Changes a task's title, owner, due date, channel or note (CD-27). The screen updates at once;
     * a failed save says why and puts the saved values back (see save).
     */
    const updateLeadTask = (id: string, patch: Partial<Pick<LeadTask, 'title' | 'ownerId' | 'due' | 'channel' | 'note'>>) => {
      const t = cur().leadTasks.find((x) => x.id === id);
      if (!t) return;
      const title = patch.title?.trim() || t.title;
      const note = patch.note?.trim() ?? t.note;
      const body: TaskInput = {};
      if (title !== t.title) body.label = title;
      if (note !== t.note) body.note = note || null;
      if (patch.due !== undefined && patch.due !== t.due) body.dueDate = patch.due || null;
      if (patch.ownerId !== undefined && patch.ownerId !== t.ownerId) body.assigneeUserId = patch.ownerId || null;
      if (patch.channel !== undefined && patch.channel !== t.channel) body.channel = patch.channel;
      if (!Object.keys(body).length) return;
      const ownerId = patch.ownerId ?? t.ownerId;
      const ownerName = cur().team.find((m) => m.status === 'Active' && m.id === ownerId)?.name ?? t.ownerName;
      set((x) => ({ leadTasks: x.leadTasks.map((y) => (y.id === id ? { ...y, title, note, due: patch.due ?? t.due, channel: patch.channel ?? t.channel, ownerId, ownerName } : y)) }));
      void save(() => crmApi.updateTask(id, body), undefined, `the task "${t.title}"`);
    };
    /**
     * Ticks or unticks a task; ticking also logs it on the lead's timeline. With `undo` (Today,
     * CD-532) the toast offers Undo, and the timeline entry waits until the toast has gone, so an
     * undone tick leaves nothing behind. `quiet` is the Undo itself: no new toast.
     */
    const toggleLeadTask = (id: string, opts: { undo?: boolean; quiet?: boolean } = {}) => {
      const t = cur().leadTasks.find((x) => x.id === id);
      if (!t) return;
      const done = !t.done;
      const date = todayLabel(cur().workspace.timezone);
      const doneAt = done ? new Date().toISOString() : undefined;
      set((x) => ({ leadTasks: x.leadTasks.map((y) => (y.id === id ? { ...y, done, at: done ? date : undefined, by: done ? session.userName.split(' ')[0] : undefined, doneAt } : y)) }));
      void save(() => crmApi.updateTask(id, { done }), undefined, `the task "${t.title}"`);
      const pending = doneLogTimers.current.get(id);
      if (pending) {
        // Unticked before its entry was written: there is nothing to log.
        clearTimeout(pending);
        doneLogTimers.current.delete(id);
      }
      const log = () => pushLog(t.leadId, { date, channel: t.channel, title: t.title, detail: t.note || 'Task completed.' });
      if (!opts.undo) {
        if (done) {
          log();
          flash('Marked done · added to the activity timeline');
        }
        return;
      }
      if (done)
        doneLogTimers.current.set(
          id,
          setTimeout(() => {
            doneLogTimers.current.delete(id);
            log();
          }, UNDO_TOAST_MS),
        );
      if (opts.quiet) set({ toast: '', toastAction: undefined });
      else flash(done ? 'To-do done' : 'To-do reopened', UNDO_TOAST_MS, false, { label: 'Undo', run: () => toggleLeadTask(id, { undo: true, quiet: true }) });
    };
    /** Deletes a task; the backend logs "Task removed" on the timeline, so refresh it if loaded. */
    const removeLeadTask = (id: string) => {
      const t = cur().leadTasks.find((x) => x.id === id);
      set((x) => ({ leadTasks: x.leadTasks.filter((y) => y.id !== id) }));
      void save(
        () => crmApi.deleteTask(id),
        () => {
          if (t && logRequested.current.has(t.leadId)) return refreshLog(t.leadId).catch(() => undefined);
        },
      );
    };

    const advanceStage = (leadId: string) => {
      const lead = leadById(cur(), leadId);
      if (!lead) return;
      const stages = stagesFor(cur(), lead.segment);
      const stage = stageOf(cur(), lead);
      const i = stages.indexOf(stage);
      if (i >= stages.length - 1) {
        flash('Already at the final stage.');
        return;
      }
      moveLead(lead.id, stages[i + 1]!.id);
    };

    /** "Documentation complete, ready to send" on a stage of a deal (CD-363): who and when come from the API. */
    const setDocsComplete = (leadId: string, stageId: string, complete: boolean) => {
      mapLead(leadId, (l) => {
        const next = { ...l.docsComplete };
        if (complete) next[stageId] = { at: new Date().toISOString(), by: session.userId };
        else delete next[stageId];
        return { ...l, docsComplete: next };
      });
      void save(
        () => crmApi.setDocsComplete(leadId, stageId, complete),
        async () => {
          await reload();
          await refreshLog(leadId);
        },
        'the documentation',
      );
    };

    /** "Remind the owner" (CD-363): an email to whoever answers for the deal's stage. */
    const remindStageOwner = async (leadId: string) => {
      try {
        const { recipientUserId } = await crmApi.remindStageOwner(leadId);
        flash(`Reminder sent to ${memberName(cur(), recipientUserId)}`);
        await refreshLog(leadId);
      } catch (err) {
        flash('Not sent: ' + errText(err));
      }
    };

    // ------------------------------------------------------------ proposal approval (CD-120)
    /** Request, approve, decline or revoke a proposal's approval (decline is a revoke of a pending request); the API answers with where it now stands. */
    const proposalApproval = async (leadId: string, step: 'request' | 'approve' | 'decline' | 'revoke') => {
      try {
        const state = await crmApi.approval(leadId, step === 'decline' ? 'revoke' : step);
        mapLead(leadId, (l) => ({ ...l, approval: approvalOf(state) }));
        const lead = leadById(cur(), leadId);
        const approver = memberName(cur(), cur().funnels[lead?.segment ?? '']?.approverId ?? null);
        flash(step === 'request' ? `Approval requested · ${approver} got an email and a task` : step === 'approve' ? 'Proposal approved · it can be sent now' : step === 'decline' ? 'Approval request declined · the proposal needs a new request' : 'Approval revoked · the proposal needs approval again before it is sent');
        // The approver's task is added, ticked or removed with it; the deal row is read again too, or the
        // refresh would rebuild the deal from its previous load and drop the new approval.
        queueRefresh(['deals', 'tasks'], [], [leadId], 0, { deals: [leadId], tasks: [leadId] });
        await refreshLog(leadId);
      } catch (err) {
        flash((step === 'request' ? 'Not requested: ' : step === 'approve' ? 'Not approved: ' : step === 'decline' ? 'Not declined: ' : 'Not revoked: ') + errText(err), 7000);
      }
    };
    /** "Send proposal" (CD-120): the API refuses it until the funnel's approval is in. Resolves whether it was saved. */
    const markProposalSent = async (leadId: string): Promise<boolean> => {
      try {
        const state = await crmApi.markProposalSent(leadId);
        mapLead(leadId, (l) => ({ ...l, approval: approvalOf(state) }));
        // Nothing is emailed and no follow-up task is created yet: say so instead of pretending.
        flash('Proposal marked as sent · emailing it from Pultly is coming soon, nothing was emailed');
        await refreshLog(leadId);
        return true;
      } catch (err) {
        flash('Not marked as sent: ' + errText(err), 7000);
        return false;
      }
    };
    /** "Import my own" (CD-120): uploads the files with their types. Resolves whether they were saved. */
    const uploadDocs = async (leadId: string, files: { file: File; type: UploadType }[]): Promise<boolean> => {
      try {
        const docs = await docsApi.uploadDocuments(leadId, files);
        docs.forEach(putDoc);
        flash(files.length === 1 ? `${files[0]!.file.name} saved` : `${files.length} documents saved`);
        await refreshLog(leadId);
        return true;
      } catch (err) {
        flash('Not saved: ' + errText(err), 7000);
        return false;
      }
    };

    // ------------------------------------------------------------ lost deals
    /** The lost state of a deal as the API returned it. */
    const outcomeOf = (d: ApiDeal): Partial<Lead> => ({ outcome: d.outcome, lostReason: d.lostReason ?? undefined, lostNote: d.lostNote ?? undefined, lostAt: d.lostAt ?? undefined });
    /** Marks a deal lost with a reason (and an optional note); resolves false (after saying why) when it wasn't saved. */
    const markLost = async (leadId: string, reason: LostReason, note: string): Promise<boolean> => {
      try {
        const deal = await dealApi.markLost(leadId, reason, note.trim() || null);
        mapLead(leadId, (l) => ({ ...l, ...outcomeOf(deal) }));
        // The backend logged "Marked as lost: <reason>" on the timeline.
        void refreshLog(leadId).catch(() => undefined);
        return true;
      } catch (err) {
        flash('Not saved: ' + errText(err));
        return false;
      }
    };
    /** Reopens a lost deal in the stage it was lost in. */
    const reopenLead = (leadId: string) => {
      mapLead(leadId, (l) => ({ ...l, outcome: 'open', lostReason: undefined, lostNote: undefined, lostAt: undefined }));
      void save(
        async () => {
          const deal = await dealApi.reopenDeal(leadId);
          mapLead(leadId, (l) => ({ ...l, ...outcomeOf(deal) }));
        },
        () => refreshLog(leadId),
        'reopening the opportunity',
      );
      flash('Opportunity reopened');
    };

    // ------------------------------------------------------------ funnel builder
    /**
     * Edits one stage of the open funnel and saves it (editing funnels is an admin action).
     * `structural` changes (adding or removing a to-do) shift the to-dos after it, so they are
     * saved at once and the workspace is reloaded; renames keep their item id and just save.
     */
    const editStage = (idx: number, fn: (stage: Stage) => void, structural = false) => {
      if (!canEditFunnels) return; // members see the playbook read-only; the API refuses them (403)
      const x = cur();
      const funnels = JSON.parse(JSON.stringify(x.funnels)) as State['funnels'];
      const funnel = funnels[x.segment];
      const st = funnel.stages[idx];
      if (!st) return;
      fn(st);
      set({ funnels });
      const funnelId = funnel.id;
      if (!funnelId) return;
      const write = () =>
        crmApi.updateStage(funnelId, st.id, {
          name: st.name.trim() || 'Stage',
          activity: st.activity,
          channel: channelOf(st.channel),
          documentOnEntry: st.doc === 'None' ? null : st.doc,
          winProbability: st.prob === '' ? 0 : st.prob,
          // Items keep their id, so renaming one keeps the deals' ticks on it (CD-32).
          checklistItems: st.checklist.map((label, i) => ({ id: st.checklistIds[i]!, label: label.trim() })),
          // Owner, target and advance gates (CD-363).
          ownerUserId: st.ownerId,
          targetDays: st.targetDays,
          gateDocsComplete: st.gateDocs,
          gateTodos: st.gateTodos,
        });
      // A to-do whose name is cleared while typing isn't saved (that would remove the item and
      // its ticks); the stage saves again once it has a name, or when it is removed.
      if (st.checklist.some((c) => !c.trim())) return;
      if (!structural) return saveLater('stage:' + st.id, write, 'the stage ' + (st.name.trim() || 'Stage'));
      dropSave('stage:' + st.id);
      void save(write, reload, 'the to-dos of ' + (st.name.trim() || 'Stage'));
    };

    // ------------------------------------------------------------ funnels and stages (CD-9, CD-10)
    /** Owners and admins edit the playbook: funnels, stages and to-dos. */
    const canEditFunnels = session.tenant.role === 'owner' || session.tenant.role === 'admin';
    /** Saves the pending edits of the open funnel first, then runs a change that reshapes it, then reloads. */
    const reshape = (write: () => Promise<unknown>, what: string, then?: () => unknown) => {
      flushSaves();
      void save(
        async () => {
          await whenIdleExcept();
          await write();
        },
        async () => {
          await reload();
          await then?.();
        },
        what,
      );
    };
    /** Waits for the writes already sent (this one isn't counted yet when it starts). */
    const whenIdleExcept = () => new Promise<void>((resolve) => {
      const check = () => (inFlight.current <= 1 && saveTimers.current.size === 0 ? resolve() : setTimeout(check, 50));
      check();
    });
    const openFunnel = () => cur().funnels[cur().segment];
    /** Adds a stage to the open funnel, just before its won stage. */
    const addStage = () => {
      const funnel = openFunnel();
      if (!funnel) return;
      let name = 'New stage';
      for (let i = 2; funnel.stages.some((st) => st.name === name); i++) name = 'New stage ' + i;
      reshape(() => crmApi.createStage(funnel.id, { name }), 'the new stage', () => flash(name + ' added · rename it and set its activity'));
    };
    /** Moves a stage of the open funnel one place up (-1) or down (+1). */
    const moveStage = (idx: number, dir: -1 | 1) => {
      const funnel = openFunnel();
      const to = idx + dir;
      if (!funnel || to < 0 || to >= funnel.stages.length) return;
      const stages = [...funnel.stages];
      [stages[idx], stages[to]] = [stages[to]!, stages[idx]!];
      set((x) => ({ funnels: { ...x.funnels, [funnel.id]: { ...funnel, stages } } }));
      reshape(() => crmApi.reorderStages(funnel.id, stages.map((st) => st.id)), 'the stage order');
    };
    /** Deletes a stage of the open funnel; its deals (if any) move to `moveTo`. */
    const removeStage = (idx: number, moveTo?: string) => {
      const funnel = openFunnel();
      const st = funnel?.stages[idx];
      if (!funnel || !st) return;
      dropSave('stage:' + st.id);
      const moved = cur().leads.filter((l) => l.stage === st.id).length;
      const target = funnel.stages.find((x) => x.id === moveTo);
      reshape(() => crmApi.deleteStage(funnel.id, st.id, moveTo), 'removing ' + st.name, () =>
        flash(st.name + ' removed' + (moved && target ? ` · ${moved} ${moved === 1 ? 'opportunity' : 'opportunities'} moved to ${target.name}` : '')),
      );
    };
    /**
     * New funnel from a copy of another one's stages (or a small default set); opens it. With
     * `stages` (the New funnel drawer, CD-524 review), the stages it starts with are then shaped to
     * that list: `from` is the index of the stage it came from in the copied set (null: a new one).
     * Kept stages keep their activity and to-dos; renames, additions, removals and the order follow.
     */
    const createFunnel = async (input: { label: string; note: string; copyFrom: string; stages?: { from: number | null; name: string }[] }, created = (label: string) => label + ' created · edit its stages below'): Promise<string | null> => {
      try {
        const f = await crmApi.createFunnel({ label: input.label.trim(), note: input.note.trim() || null, ...(input.copyFrom !== 'blank' ? { copyFromFunnelId: input.copyFrom } : {}) });
        if (input.stages) {
          const made = [...f.stages].sort((a, b) => a.position - b.position);
          const ids: string[] = [];
          for (const st of input.stages) {
            const name = st.name.trim();
            const base = st.from === null ? undefined : made[st.from];
            if (base) {
              if (base.name !== name) await crmApi.updateStage(f.id, base.id, { name });
              ids.push(base.id);
            } else {
              const after = await crmApi.createStage(f.id, { name });
              const added = after.stages.find((x) => !made.some((m) => m.id === x.id) && !ids.includes(x.id));
              if (added) ids.push(added.id);
            }
          }
          // New stages are in before any are removed, so the funnel never runs out of stages.
          for (const st of made) if (!ids.includes(st.id)) await crmApi.deleteStage(f.id, st.id);
          await crmApi.reorderStages(f.id, ids);
        }
        await reload();
        set({ segment: f.id, personaOpen: false });
        flash(created(f.label));
        return f.id;
      } catch (err) {
        flash('Not saved: ' + errText(err), 4000, true);
        // The funnel may exist already with part of the stage changes: show it as it is.
        void reload();
        return null;
      }
    };
    /** Renames the open funnel or changes its note (one write per field after a pause). */
    const patchFunnel = (id: string, patch: { label?: string; note?: string; targetDays?: number | null; proposalApproval?: boolean; approverId?: string | null }) => {
      const funnel = cur().funnels[id];
      if (!funnel) return;
      set((x) => ({ funnels: { ...x.funnels, [id]: { ...funnel, ...patch } } }));
      if (patch.targetDays !== undefined) saveLater('funnel-target:' + id, () => crmApi.updateFunnel(id, { targetDays: patch.targetDays ?? null }), 'the default target days');
      if (patch.label !== undefined && patch.label.trim()) saveLater('funnel-label:' + id, () => crmApi.updateFunnel(id, { label: patch.label!.trim() }), 'the funnel name');
      if (patch.note !== undefined) saveLater('funnel-note:' + id, () => crmApi.updateFunnel(id, { note: patch.note!.trim() || null }), 'the funnel description');
      // Proposal approval (CD-120): the switch and the approver go together (the API needs an approver to switch it on).
      if (patch.proposalApproval !== undefined || patch.approverId !== undefined) {
        const next = { ...funnel, ...patch };
        if (next.proposalApproval && !next.approverId) return;
        void save(() => crmApi.updateFunnel(id, { proposalApproval: next.proposalApproval, approverUserId: next.approverId }), undefined, 'the proposal approval');
      }
    };
    /** Deletes a funnel that never had deals (the API refuses others with a reason). */
    const deleteFunnel = async (id: string) => {
      const funnel = cur().funnels[id];
      if (!funnel) return;
      cancelSaves(id, ...funnel.stages.map((st) => st.id));
      try {
        await crmApi.deleteFunnel(id);
      } catch (err) {
        flash('Not deleted: ' + errText(err), 7000);
        return;
      }
      await reload();
      flash(funnel.label + ' deleted');
    };

    // ------------------------------------------------------------ companies
    /**
     * Companies are identified by id (names aren't unique), so renaming one keeps its route. Domain
     * and notes (CD-209) live on the company only; the other fields are also copied onto its deals.
     */
    const setCompanyField = (companyId: string, key: CompanyFieldKey, v: string) => {
      const field = key === 'size' ? 'teamSize' : key;
      // An empty name or PIB is never sent (the API refuses both); no ownership is null.
      const value = key === 'ownershipType' ? v || null : v;
      // The saved row carries the status the API computed from the change (CD-534): a lead whose
      // last missing field was filled in is an opportunity at once, and "New opportunity" opens.
      if (!((key === 'name' || key === 'pib') && !v.trim())) saveLater(`company:${companyId}:${field}`, () => crmApi.updateCompany(companyId, { [field]: value }, ver('company', companyId)).then(applyStatus), `the company ${COMPANY_FIELD_LABELS[key] ?? key}`);
      // Industry, HQ and team size are shown on its opportunities too; the identity stays on the company.
      const onDeals = key === 'name' || key === 'industry' || key === 'hq' || key === 'size' || key === 'source';
      set((x) => ({
        leads: onDeals ? x.leads.map((l) => (l.companyId === companyId ? { ...l, ...(key === 'name' ? { company: v } : { [key]: v }) } : l)) : x.leads,
        extraCompanies: x.extraCompanies.map((c) => (c.id === companyId ? { ...c, [key]: v } : c)),
        extraPeople: key === 'name' ? x.extraPeople.map((p) => (p.companyId === companyId ? { ...p, company: v } : p)) : x.extraPeople,
      }));
    };

    /** Hands a company to another workspace member (CD-80). */
    const setCompanyOwner = (companyId: string, ownerId: string) => {
      set((x) => ({ extraCompanies: x.extraCompanies.map((c) => (c.id === companyId ? { ...c, ownerId } : c)) }));
      void save(() => crmApi.updateCompany(companyId, { ownerUserId: ownerId }, ver('company', companyId)), reload, 'the company owner');
    };

    /**
     * Deal fields save to the deal; industry, HQ and team size belong to the company. `companyId`
     * moves the deal to another company, `ownerId` hands it to another workspace member.
     */
    const patchLead = (id: string, patch: Partial<Lead>, opts?: { quiet?: boolean }) => {
      const lead = leadById(cur(), id);
      if (!lead) return;
      const { industry, hq, size, ...dealPatch } = patch;
      const companyId = lead.companyId;
      if ((industry ?? hq ?? size) !== undefined && !companyId) {
        flash('Pick a company first');
        return;
      }
      if (industry !== undefined && companyId) setCompanyField(companyId, 'industry', industry);
      if (hq !== undefined && companyId) setCompanyField(companyId, 'hq', hq);
      if (size !== undefined && companyId) setCompanyField(companyId, 'size', size);
      const { title, closeDate, source, ownerId } = dealPatch;
      if (title !== undefined && title.trim()) saveLater('title:' + id, () => dealApi.updateDeal(id, { title: title.trim() }, ver('deal', id)), 'the opportunity title');
      if (closeDate !== undefined) saveLater('close:' + id, () => dealApi.updateDeal(id, { closeDate: closeDate || null }, ver('deal', id)), 'the closing date');
      if (source !== undefined) saveLater('source:' + id, () => dealApi.updateDeal(id, { source }, ver('deal', id)), 'the opportunity source');
      if (dealPatch.saleType !== undefined) void save(() => dealApi.updateDeal(id, { saleType: dealPatch.saleType || null }, ver('deal', id)), undefined, 'the sale type');
      // Discovery notes (merged into the proposal). Empty text clears the field.
      for (const key of DISCOVERY_FIELDS) {
        const v = dealPatch[key];
        if (v !== undefined) saveLater(`${key}:${id}`, () => dealApi.updateDeal(id, { [key]: key === 'discoveryDate' ? v || null : v }, ver('deal', id)), 'the discovery notes');
      }
      // Qualification (CD-362): text as you type; sponsors and the steps to be qualified at once.
      for (const key of QUALIFICATION_TEXT) {
        const v = dealPatch[key];
        // Each field says so once saved (CD-557, "fields save as you type, with their toasts").
        if (v !== undefined) saveLater(`${key}:${id}`, () => dealApi.updateDeal(id, { [key]: v }, ver('deal', id)), 'the qualification', () => flash(QUALIFICATION_SAVED[key]));
      }
      for (const key of ['sponsorContactId', 'powerSponsorContactId'] as const) {
        const v = dealPatch[key];
        if (v !== undefined && v !== lead[key]) void save(() => dealApi.updateDeal(id, { [key]: v || null }, ver('deal', id)), opts?.quiet ? undefined : () => flash(QUALIFICATION_SAVED[key]), key === 'sponsorContactId' ? 'the sponsor' : 'the power sponsor');
      }
      const steps = dealPatch.qualificationSteps;
      if (steps !== undefined) void save(() => dealApi.updateDeal(id, { qualificationSteps: steps }, ver('deal', id)), () => flash(QUALIFICATION_SAVED.qualificationSteps), 'the steps to be qualified');
      if (dealPatch.companyId !== undefined && dealPatch.companyId !== companyId) {
        const target = dealPatch.companyId;
        const rec = target ? companyRecords(cur()).find((c) => c.id === target) : undefined;
        if (target && !rec) return;
        dealPatch.company = rec?.name ?? 'No company';
        void save(() => dealApi.updateDeal(id, { companyId: target }, ver('deal', id)), reload, 'the company of this opportunity');
      }
      if (ownerId !== undefined && ownerId !== lead.ownerId) {
        dealPatch.owner = cur().team.find((m) => m.status === 'Active' && m.id === ownerId)?.name;
        const name = memberName(cur(), ownerId);
        // Said once it is saved, and the Activity reread for the server's "Owner: …" entry (CD-477).
        void save(
          () => dealApi.updateDeal(id, { ownerUserId: ownerId }, ver('deal', id)),
          () => {
            flash(`Owner: ${name}`);
            return refreshLog(id);
          },
          'the opportunity owner',
        );
      }
      mapLead(id, (l) => ({ ...l, ...dealPatch }));
    };

    /** The Qualified switch (CD-362): the server records who and when, and logs it; reloading the deal and its timeline shows both. */
    /** Settles after the save and its refresh, or after the rollback when it failed. */
    const setQualified = (id: string, on: boolean): Promise<void> => {
      mapLead(id, (l) => ({ ...l, qualifiedAt: on ? new Date().toISOString() : undefined, qualifiedBy: on ? session.userId : undefined }));
      return save(() => dealApi.updateDeal(id, { qualified: on }, ver('deal', id)), () => Promise.all([reload(), refreshLog(id)]).then(() => flash(qualifiedToast(on))), 'Qualified');
    };

    // ------------------------------------------------------------ deleting (owners and admins)
    const canDelete = canEditFunnels;
    const canEditWorkspace = canDelete;
    /** Drops pending debounced writes for a record that is about to be deleted. */
    const cancelSaves = (...ids: string[]) => {
      for (const key of [...saveTimers.current.keys()]) if (ids.some((id) => key.includes(id))) dropSave(key);
    };
    /** Deletes a record, then opens the list screen and reloads the workspace. */
    const remove = async (write: () => Promise<unknown>, list: string, done: string) => {
      try {
        await write();
      } catch (err) {
        flash('Not deleted: ' + errText(err));
        return;
      }
      navigate(list, { replace: true });
      await reload();
      flash(done);
    };
    const deleteDeal = async (id: string) => {
      const lead = leadById(cur(), id);
      if (!lead) return;
      cancelSaves(id);
      await remove(() => crmApi.deleteDeal(id), paths.pipeline, (lead.title || lead.company) + ' deleted');
    };
    const deleteCompany = async (id: string) => {
      const rec = companyRecords(cur()).find((c) => c.id === id);
      if (!rec) return;
      cancelSaves(id);
      await remove(() => crmApi.deleteCompany(id), paths.companies, rec.name + ' deleted');
    };
    /**
     * Fills in what a lead misses, from the New opportunity dialog (CD-360): its identity fields and
     * one contact (an existing one, or a new one). The API recomputes the status; the reload brings it.
     */
    const completeCompany = async (companyId: string, company: CompanyInput, contact: { id: string; patch: ContactInput } | { create: ContactInput & { fullName: string } } | null) => {
      try {
        if (Object.keys(company).length) await crmApi.updateCompany(companyId, company);
        if (contact && 'id' in contact && Object.keys(contact.patch).length) await crmApi.updateContact(contact.id, contact.patch);
        if (contact && 'create' in contact) await crmApi.createContact({ ...contact.create, companyId });
        await reload();
      } catch (err) {
        flash('Not saved: ' + errText(err), 7000);
      }
    };
    /**
     * "Set status back…" (CD-358); the API refuses a move forward and says why. With `close`, those
     * open opportunities are marked lost first (CD-478), so the status is held against them as lost.
     */
    const setCompanyStatus = async (companyId: string, status: CompanyStatus | null, close?: { leadIds: string[]; reason: LostReason }) => {
      const closed = close ? ` · ${close.leadIds.length === 1 ? '1 opportunity' : close.leadIds.length + ' opportunities'} closed as lost` : '';
      try {
        // The API closes them in the same step, so the status is set by hand, not by the automation (CD-478).
        const row = await crmApi.setCompanyStatus(companyId, status, close ? { reason: close.reason } : undefined);
        applyStatus(row);
        const lostAt = new Date().toISOString();
        for (const id of close?.leadIds ?? []) {
          mapLead(id, (l) => ({ ...l, outcome: 'lost', lostReason: close!.reason, lostNote: 'Closed when the company was set to Not interested', lostAt }));
          void refreshLog(id).catch(() => undefined);
        }
        flash((status ? `Status set back to ${COMPANY_STATUS_LABELS[row.status]}` : `The status is automatic again: ${COMPANY_STATUS_LABELS[row.status]}`) + closed);
      } catch (err) {
        flash('Status not changed: ' + errText(err), 7000);
      }
    };
    /** A company's status changes as Activity entries, newest first (CD-358). */
    const companyStatusHistory = async (companyId: string): Promise<LogEntry[]> => {
      const tz = cur().workspace.timezone;
      return (await crmApi.companyStatusHistory(companyId)).map((r) => ({
        date: momentLabel(r.at, tz),
        at: r.at,
        channel: SYSTEM_CHANNEL,
        title: `Status: ${COMPANY_STATUS_LABELS[r.to]} · ${r.reason === 'manual' ? 'set by hand' : 'automatic'}`,
        detail: `Was ${COMPANY_STATUS_LABELS[r.from]}.`,
        actor: r.actorName,
      }));
    };
    const deleteContact = async (personId: string) => {
      const p = personById(cur(), personId);
      const contactId = p?.contactId;
      if (!p || !contactId) return;
      cancelSaves(contactId);
      await remove(() => crmApi.deleteContact(contactId), paths.contacts, p.name + ' deleted');
    };
    /**
     * "Remove from [company]" on the company page (CD-534): the contact stays in Contacts with their
     * history, no longer at this company nor on its opportunities (primary contact cleared, links dropped).
     */
    const removeContactFromCompany = async (personId: string, companyId: string) => {
      const x = cur();
      const p = personById(x, personId);
      const contactId = p?.contactId;
      const company = companyRecords(x).find((c) => c.id === companyId);
      if (!p || !contactId || !company) return;
      cancelSaves(contactId);
      try {
        for (const l of company.leads) {
          if (l.contactId === contactId) await dealApi.updateDeal(l.id, { primaryContactId: null }, ver('deal', l.id));
          else if ((x.links[l.id] ?? []).includes(p.id)) await crmApi.unlinkContact(l.id, contactId);
        }
        if (companyIdOfPerson(x, p) === companyId) await crmApi.updateContact(contactId, { companyId: null }, ver('contact', contactId));
        await reload();
        flash(`${p.name} removed from ${company.name}`);
      } catch (err) {
        flash('Not removed: ' + errText(err), 7000);
        await reload();
      }
    };
    /** "Edit contact" on the company page (CD-534): one save of the dialog's fields, then "Contact saved". */
    const saveContactDetails = async (personId: string, details: { name: string; role: string; email: string; phone: string; buyerRole: string }) => {
      const p = personById(cur(), personId);
      const contactId = p?.contactId;
      if (!p || !contactId || !details.name.trim()) return false;
      cancelSaves(contactId);
      try {
        await crmApi.updateContact(contactId, { fullName: details.name.trim(), jobTitle: details.role.trim() || null, email: details.email.trim() || null, phone: details.phone.trim() || null, buyerRole: details.buyerRole || null }, ver('contact', contactId));
        await reload();
        flash('Contact saved');
        return true;
      } catch (err) {
        flash('Not saved: ' + errText(err), 7000);
        return false;
      }
    };

    // ------------------------------------------------------------ visit plans (CD-134; owners and admins edit)
    const mapPlan = (id: string, fn: (p: VisitPlan) => VisitPlan) => set((x) => ({ visitPlans: x.visitPlans.map((p) => (p.id === id ? fn(p) : p)) }));
    /** After a save, the plan's new version (If-Match for the next one). The screen already shows the change. */
    const planSaved = (plan: VisitPlan) => set((x) => ({ versions: { ...x.versions, ['visit_plan:' + plan.id]: plan.updatedAt } }));
    const planWrite = (id: string, input: Partial<VisitPlanInput>) => crmApi.updateVisitPlan(id, input, ver('visit_plan', id)).then(planSaved);
    /** Creates a plan; on failure (e.g. a plan for that person and period exists) returns the reason instead. */
    const createVisitPlan = async (input: VisitPlanInput): Promise<{ plan: VisitPlan } | { error: string }> => {
      try {
        const plan = await crmApi.createVisitPlan(input);
        set((x) => ({ visitPlans: sortPlans([plan, ...x.visitPlans.filter((p) => p.id !== plan.id)]), versions: { ...x.versions, ['visit_plan:' + plan.id]: plan.updatedAt } }));
        return { plan };
      } catch (err) {
        return { error: errText(err) };
      }
    };
    /** Replaces a plan's lines (add a customer, change a number, remove one); typing is saved after a pause. */
    const setPlanLines = (id: string, lines: { companyId: string; plannedVisits: number }[]) => {
      const names = new Map(companyRecords(cur()).map((c) => [c.id, c.name]));
      const plan = cur().visitPlans.find((p) => p.id === id);
      if (!plan) return;
      const old = new Map(plan.lines.map((l) => [l.companyId, l]));
      const next = lines.map((l) => ({ id: old.get(l.companyId)?.id ?? '', companyId: l.companyId, companyName: old.get(l.companyId)?.companyName ?? names.get(l.companyId) ?? 'Company', plannedVisits: l.plannedVisits }));
      mapPlan(id, (p) => ({ ...p, lines: next, totalPlanned: next.reduce((sum, l) => sum + l.plannedVisits, 0) }));
      saveLater(`visit_plan:${id}:lines`, () => {
        const now = cur().visitPlans.find((p) => p.id === id);
        return now ? planWrite(id, { lines: now.lines.map((l) => ({ companyId: l.companyId, plannedVisits: l.plannedVisits })) }) : Promise.resolve();
      }, 'the customers of this plan');
    };
    const setPlanNote = (id: string, note: string) => {
      mapPlan(id, (p) => ({ ...p, note }));
      saveLater(`visit_plan:${id}:note`, () => planWrite(id, { note: note.trim() || null }), 'the note of this plan');
    };
    const deleteVisitPlan = async (id: string) => {
      const plan = cur().visitPlans.find((p) => p.id === id);
      if (!plan) return;
      cancelSaves(id);
      await remove(() => crmApi.deleteVisitPlan(id), paths.visitPlans, `Visit plan for ${plan.periodLabel} deleted`);
    };

    return {
      set,
      flash,
      navigate,
      reload,
      /** Live updates (CD-20), wired up below. */
      live: { onEvent: onLiveEvent, refreshAll, onFocus },
      /** Meetings (CD-130): queries, saving and the meeting dialog (store/meetings.ts). */
      meetings,
      /** The employee card (CD-140): reading, saving, invitations, linking, leaving (store/employeeCard.ts). */
      employeeCard,
      /** Employees, org levels and units (milestone 13; store/people.ts). */
      people,
      /** A page of the change history of a deal, company or contact (CD-69), newest first. */
      loadChanges: (entity: HistoryEntity, id: string, offset = 0) => crmApi.history(entity, id, offset),
      ensureLog,
      refreshHistory,
      moveLead,
      startGeneration,
      pushLog,
      patchLead,
      setQualified,
      patchLeadSegment: (id: string, seg: SegKey) => {
        const funnelId = cur().funnels[seg]?.id;
        if (!funnelId) return;
        if (leadById(cur(), id)?.outcome === 'lost') {
          flash('This opportunity is lost. Reopen it before changing its funnel.');
          return;
        }
        mapLead(id, (l) => ({ ...l, segment: seg, stage: stagesFor(cur(), seg)[0]!.id }));
        void save(() => dealApi.updateDeal(id, { funnelId }, ver('deal', id)), () => refreshLog(id), 'the funnel');
        flash('Funnel reassigned · lead moved to the first stage');
      },
      openLead: (id: string) => navigate(paths.lead(id)),
      /** By the backend contact id when there is one (CD-224): a clean URL, not the person id "<deal>:p". */
      openContact: (id: string) => navigate(paths.contact(personById(cur(), id)?.contactId ?? id)),
      openCompany: (id: string) => navigate(paths.company(id)),
      loadTemplates,
      ensureDocs,
      generateDoc,
      /** Generates from the dialog and keeps the dialog on that document. */
      generateInDialog: async (templateId: string) => {
        const leadId = cur().genLead;
        if (!leadId) return;
        const doc = await generateDoc(leadId, templateId);
        if (doc) set({ genDocId: doc.id });
      },
      downloadDoc: (doc: DealDoc) => docsApi.downloadDocument(doc).catch((err) => flash('Could not download: ' + errText(err), 7000)),
      deleteDoc: async (doc: DealDoc) => {
        try {
          await docsApi.deleteDocument(doc.id);
          set((x) => ({ dealDocs: { ...x.dealDocs, [doc.dealId]: (x.dealDocs[doc.dealId] || []).filter((d) => d.id !== doc.id) } }));
          flash(doc.name + ' deleted');
          void refreshLog(doc.dealId).catch(() => undefined);
          // Without its proposal, its approval, task and sent date are cleared (CD-120): read that deal back.
          if (doc.docType === 'Proposal') queueRefresh(['deals', 'tasks'], [], [doc.dealId], 0, { deals: [doc.dealId], tasks: [doc.dealId] });
        } catch (err) {
          flash('Could not delete the document: ' + errText(err), 7000);
        }
      },
      scanTemplate: (file: File) => docsApi.scan(file),
      /** The merge field reference (fetched once per session). */
      loadPlaceholders: () =>
        (placeholderRef.current ??= docsApi.placeholders().catch((err) => {
          placeholderRef.current = null;
          throw err;
        })),
      downloadTemplate: (t: DocTemplate) => docsApi.downloadTemplate(t).catch((err) => flash('Could not download: ' + errText(err), 7000)),
      downloadStarter: () => docsApi.downloadStarter().catch((err) => flash('Could not download: ' + errText(err), 7000)),
      /** Uploads a template (owners and admins); returns it, or throws with the API's reason. */
      uploadTemplate: async (file: File, name: string, docType: DocType) => {
        const t = await docsApi.createTemplate(file, name, docType);
        set((x) => ({ templates: [t, ...(x.templates || []).filter((y) => y.id !== t.id)] }));
        flash(`${t.name} saved`);
        refreshChecklist();
        return t;
      },
      /** Replaces an existing template's .docx and metadata (CD-487). */
      replaceTemplate: async (id: string, file: File, name: string, docType: DocType) => {
        const t = await docsApi.replaceTemplate(id, file, name, docType);
        set((x) => ({ templates: (x.templates || []).map((y) => (y.id === id ? t : y)) }));
        flash(`${t.name} updated`);
        refreshChecklist();
        return t;
      },
      deleteTemplate: async (t: DocTemplate) => {
        try {
          await docsApi.deleteTemplate(t.id);
          set((x) => ({ templates: (x.templates || []).filter((y) => y.id !== t.id) }));
          flash(`${t.name} deleted · documents made from it are kept`);
          refreshChecklist();
        } catch (err) {
          flash('Could not delete the template: ' + errText(err), 7000);
        }
      },
      markProposalSent,
      proposalApproval,
      uploadDocs,
      saveDealProducts,
      setDealLine,
      addNote,
      editNote,
      deleteNote,
      removeDealLine,
      openDealProducts: (leadId: string) => set({ dealProductsId: leadId }),
      linkPerson,
      unlinkPerson,
      patchPerson,
      setPersonCompany,
      patchTask,
      completeTask,
      addTodo,
      renameExtra,
      removeExtra,
      advanceStage,
      setDocsComplete,
      remindStageOwner,
      markLost,
      reopenLead,
      addLeadTask,
      updateLeadTask,
      toggleLeadTask,
      removeLeadTask,
      canEditFunnels,
      addStage,
      moveStage,
      createFunnel,
      patchFunnel,
      deleteFunnel,
      editStage: (idx: number, key: 'name' | 'activity' | 'channel' | 'doc', val: string) => editStage(idx, (st) => void ((st as unknown as Record<string, string>)[key] = val)),
      /** Stage owner, target days and advance gates (CD-363). */
      setStageRule: (idx: number, patch: Partial<Pick<Stage, 'ownerId' | 'targetDays' | 'gateDocs' | 'gateTodos'>>) => editStage(idx, (st) => void Object.assign(st, patch)),
      editProb: (idx: number, raw: string) => editStage(idx, (st) => void (st.prob = raw === '' ? '' : Math.max(0, Math.min(100, Math.round(Number(raw) || 0))))),
      removeStage,
      addGate: (idx: number) =>
        editStage(
          idx,
          (st) => {
            let label = 'New to-do';
            for (let i = 2; st.checklist.includes(label); i++) label = 'New to-do ' + i;
            st.checklist.push(label);
            st.checklistIds.push(crypto.randomUUID());
          },
          true,
        ),
      renameGate: (idx: number, gi: number, val: string) => editStage(idx, (st) => void (st.checklist[gi] = val)),
      removeGate: (idx: number, gi: number) =>
        editStage(
          idx,
          (st) => {
            st.checklist.splice(gi, 1);
            st.checklistIds.splice(gi, 1);
          },
          true,
        ),
      setCompanyField,
      setCompanyOwner,
      /** Opens the New company dialog (CD-357): a company needs its name and PIB to exist. */
      addCompany: () => set({ newCompanyOpen: true }),
      /**
       * Creates a company from the New company dialog and opens it. A PIB already in the workspace
       * comes back as the existing company's id, so the dialog can offer to open that one instead.
       * A contact picked in the dialog moves to the new company (moveContact: their old company's deals
       * lose them as primary contact, CD-533); one added with "+ New contact" is created there, owned by
       * you. The company stays created if that second step fails.
       */
      createCompany: async (
        input: CompanyInput & { name: string; pib: string },
        contact?: { id: string; buyerRole?: string } | { name: string; jobTitle: string; email: string; phone: string; buyerRole: string },
      ): Promise<{ ok: true } | { ok: false; error: string; existingId?: string }> => {
        try {
          const created = await crmApi.createCompany(input);
          let contactFailed = false;
          if (contact) {
            try {
              if ('id' in contact) {
                await moveContact(contact.id, created.id);
                // From New opportunity a moved contact without a role gets the one picked there (CD-556).
                if (contact.buyerRole) await crmApi.updateContact(contact.id, { buyerRole: contact.buyerRole });
              }
              else await crmApi.createContact({ fullName: contact.name, jobTitle: contact.jobTitle || null, email: contact.email || null, phone: contact.phone || null, buyerRole: contact.buyerRole || null, companyId: created.id, ownerUserId: session.userId });
            } catch {
              contactFailed = true;
            }
          }
          await reload();
          // Opened from New opportunity (CD-556), it goes back there with the new company selected.
          if (cur().newLeadOpen) set({ newCompanyOpen: false, newLeadCompanyId: created.id, newLeadContactId: null });
          else {
            set({ newCompanyOpen: false });
            navigate(paths.company(created.id));
          }
          // From New opportunity the dialog asks for all seven checks (CD-556), so with its contact added it is an opportunity.
          const asOpportunity = cur().newLeadOpen && !!contact && !contactFailed;
          flash(input.name + (asOpportunity ? ' created as an opportunity' : ' created as a lead') + (contactFailed ? ', but the contact could not be added' : ''));
          return { ok: true };
        } catch (err) {
          const existingId = err instanceof ApiError && err.status === 409 ? (err.body as { existingCompanyId?: string } | null)?.existingCompanyId : undefined;
          return { ok: false, error: errText(err), existingId };
        }
      },
      canDelete,
      createVisitPlan,
      setPlanLines,
      setPlanNote,
      deleteVisitPlan,
      deleteDeal,
      deleteCompany,
      setCompanyStatus,
      completeCompany,
      companyStatusHistory,
      deleteContact,
      removeContactFromCompany,
      saveContactDetails,

      // ---------------------------------------------------------- creating records
      /**
       * New deal; creates the company and the primary contact first when they are new. Opened from
       * the meeting form (CD-213), it stays there and the form picks the new deal.
       */
      createDeal: async (input: { company: { id: string; name: string }; contact: { contactId?: string; name: string } | null; segment: SegKey; saleType: SaleType; title?: string; customFields?: CustomFieldPatch }) => {
        const funnelId = cur().funnels[input.segment]?.id;
        if (!funnelId) return;
        try {
          // Only an opportunity or a client (CD-360): the dialog offers no other, and the API checks it (409).
          const companyId = input.company.id;
          let primaryContactId = input.contact?.contactId;
          if (input.contact && !primaryContactId) primaryContactId = (await crmApi.createContact({ fullName: input.contact.name, companyId, buyerRole: 'Decision maker' })).id;
          const deal = await crmApi.createDeal({ title: input.title || input.company.name, funnelId, companyId, saleType: input.saleType, primaryContactId: primaryContactId ?? null, ...(input.customFields ? { customFields: input.customFields } : {}) });
          await reload();
          if (cur().newLeadForMeeting) {
            set({ newLeadOpen: false, newLeadCompanyId: null, newLeadContactId: null, newLeadForMeeting: false, newLeadMade: { companyId, dealId: deal.id }, segment: input.segment });
            flash(input.company.name + ' added · picked for the meeting');
            return;
          }
          set({ newLeadOpen: false, newLeadCompanyId: null, newLeadContactId: null, segment: input.segment });
          navigate(paths.lead(deal.id));
          // The design's toast (CD-556): the funnel and the stage the opportunity starts in.
          const funnel = cur().funnels[input.segment];
          flash(createdToast(funnel?.label ?? 'the funnel', funnel?.stages[0]?.name));
        } catch (err) {
          flash('Not saved: ' + errText(err));
        }
      },
      /**
       * New contact at the company of the chosen lead, linked to that lead; or at `companyId` with no
       * deal. Returns its id (the meeting dialog adds it as a participant, CD-131), or null if not saved.
       * `toast` replaces the "… added" toast (New contact says whether the contact is complete, CD-537).
       */
      createContact: async (draft: NewContactDraft, leadId: string | undefined, customFields?: CustomFieldPatch, companyId?: string, toast?: string): Promise<string | null> => {
        const lead = companyId ? undefined : leadById(cur(), leadId);
        try {
          const c = await crmApi.createContact({
            fullName: draft.name,
            jobTitle: draft.role,
            email: draft.email,
            phone: draft.phone,
            linkedin: draft.linkedin,
            buyerRole: draft.buyerRole || null,
            notes: draft.notes,
            // The dialog's owner; without one the API gives it its company's owner, else whoever creates it (CD-537).
            ...(draft.ownerId ? { ownerUserId: draft.ownerId } : {}),
            companyId: companyId ?? lead?.companyId ?? null,
            ...(customFields ? { customFields } : {}),
          });
          if (lead) await crmApi.linkContact(lead.id, c.id);
          // Named after the company it was added to (the company page, CD-534), else the opportunity.
          const company = companyId ? companyRecords(cur()).find((x) => x.id === companyId)?.name : undefined;
          await reload();
          set({ contactOpen: false, contactCompanyId: null, contactDealId: '', contactSponsor: undefined, newContact: EMPTY_CONTACT });
          flash(toast ?? draft.name + ' added' + (company ? ' to ' + company : lead ? ' to ' + lead.company : ''));
          return c.id;
        } catch (err) {
          flash('Not saved: ' + errText(err));
          return null;
        }
      },

      // ---------------------------------------------------------- getting started (CD-68)
      /** Hides the checklist for you (or shows it again); other admins decide for themselves. */
      setOnboardingDismissed: async (dismissed: boolean) => {
        try {
          const onboarding = await crmApi.setOnboardingDismissed(dismissed);
          set({ onboarding });
        } catch (err) {
          flash('Not saved: ' + errText(err));
        }
      },
      loadSampleData: async () => {
        try {
          await crmApi.loadSampleData();
          await reload();
          flash('Sample data loaded · remove it in one click when you are done');
        } catch (err) {
          flash('Sample data not loaded: ' + errText(err), 7000);
        }
      },
      removeSampleData: async () => {
        try {
          const { removed, kept } = await crmApi.removeSampleData();
          await reload();
          const n = removed.company + removed.contact + removed.product + removed.deal;
          const k = kept.company + kept.contact + kept.product + kept.deal;
          flash(`Sample data removed (${n} record${n === 1 ? '' : 's'})` + (k ? ` · ${k} kept because your own records use ${k === 1 ? 'it' : 'them'}` : ''), 7000);
        } catch (err) {
          flash('Sample data not removed: ' + errText(err), 7000);
        }
      },

      // ---------------------------------------------------------- team
      /** Creates an invitation, which the worker emails (CD-7), and returns its link to copy as a fallback. */
      inviteMember: async (email: string, role: 'admin' | 'member', names?: { firstName: string; lastName: string }, unitId?: string): Promise<{ link: string; placed: ApiInvitedPlacement } | null> => {
        try {
          const made = await crmApi.invite(email, role, names, unitId);
          const placed: ApiInvitedPlacement = made.placement === 'kept' ? { placement: 'kept', unitName: made.unitName } : { placement: made.placement };
          await reload();
          // The new record's team shows in the Team table, which reads the people directory (CD-590).
          set((x) => ({ orgRev: x.orgRev + 1 }));
          return { link: `${window.location.origin}/invite/${made.token}`, placed };
        } catch (err) {
          flash('Not invited: ' + errText(err));
          return null;
        }
      },
      /**
       * Adds a team at the Org chart's lowest level ("Team", made if there are no levels), at the top:
       * Invite people's picker when the workspace has no teams yet (CD-590). Throws, for the picker to say why.
       */
      addTeam: async (name: string, levels: readonly ApiOrgLevel[]): Promise<ApiOrgUnit> => {
        let lowest = [...levels].sort((a, b) => a.position - b.position).at(-1);
        if (!lowest) lowest = (await orgApi.createLevel('Team')).at(-1);
        if (!lowest) throw new Error('The Org chart has no levels');
        const { unit } = await orgApi.createUnit({ levelId: lowest.id, name, parentId: null });
        set((x) => ({ orgRev: x.orgRev + 1 }));
        return unit;
      },
      /** Reloads only the team (the Team tab polls this while invitation emails are on their way). */
      refreshTeam: async () => {
        try {
          set({ team: mapTeam(await crmApi.team()) });
        } catch {
          // the next poll or reload tries again
        }
      },
      /** Emails a pending invitation again (same link, 7 more days). */
      resendInvitation: async (id: string) => {
        try {
          const row = await crmApi.resendInvitation(id);
          set((x) => ({ team: x.team.map((m) => (m.id === id ? { ...m, invite: { emailStatus: row.emailStatus, emailSentAt: row.emailSentAt, emailError: row.emailError, hasLink: row.hasLink } } : m)) }));
          flash('Sending the invitation to ' + row.email + ' again');
        } catch (err) {
          flash('Not resent: ' + errText(err), 7000);
        }
      },
      /** Fetches a pending invitation's link without copying (CD-487: Show link). */
      fetchInvitationLink: async (id: string): Promise<string | null> => {
        try {
          const { token } = await crmApi.invitationLink(id);
          return `${window.location.origin}/invite/${token}`;
        } catch (err) {
          flash('No link: ' + errText(err), 7000);
          return null;
        }
      },
      /** Copies a pending invitation's link to the clipboard, for when the email doesn't arrive. */
      copyInvitationLink: async (id: string): Promise<string | null> => {
        try {
          const { token } = await crmApi.invitationLink(id);
          const link = `${window.location.origin}/invite/${token}`;
          await navigator.clipboard.writeText(link).then(
            () => flash('Invite link copied. It works once, for the invited email address.'),
            () => flash('Invite link: ' + link, 12000),
          );
          return link;
        } catch (err) {
          flash('No link: ' + errText(err), 7000);
          return null;
        }
      },
      revokeInvitation: (id: string) => {
        set((x) => ({ team: x.team.filter((m) => m.id !== id) }));
        // The invited record leaves the Org chart: the Team table's directory is read again once it has (CD-590).
        void save(() => crmApi.revokeInvitation(id), () => set((x) => ({ orgRev: x.orgRev + 1 })), 'withdrawing the invitation');
      },
      setMemberRole: (userId: string, role: ApiRole) => {
        void save(() => crmApi.updateMember(userId, role), reload, 'the role');
      },
      /** Changes Admin/Member on a pending invitation before they join (CD-487). */
      setInvitationRole: (id: string, role: 'admin' | 'member') => {
        void save(() => crmApi.updateInvitation(id, role), reload, 'the invitation role');
      },
      /** Removes a member; removing yourself leaves the workspace. */
      removeMember: (userId: string) => {
        const leaving = userId === session.userId;
        void save(
          () => crmApi.removeMember(userId),
          () => {
            if (!leaving) return reload();
            clearTenantId();
            window.location.assign('/');
          },
        );
      },

      // ---------------------------------------------------------- product catalog
      /** Creates a product (id null) or saves one from the product dialog (CD-83). */
      saveProduct: async (id: string | null, draft: ProductDraft): Promise<boolean> => {
        const input: ProductInput = {
          name: draft.name.trim(),
          description: draft.description.trim() || null,
          unit: draft.unit.trim() || null,
          unitPrice: num(draft.price),
          // The dialog refuses 0 with a message (CD-502); never silently saved as 1.
          quantity: num(draft.qty),
          vatRate: num(draft.vat),
          billingFrequency: draft.frequency,
          billingCycles: draft.frequency === 'one_time' ? null : draft.cycles,
        };
        try {
          const p = mapProduct(id ? await crmApi.updateProduct(id, input) : await crmApi.createProduct({ ...input, name: input.name! }));
          set((x) => ({ catalog: id ? x.catalog.map((c) => (c.id === id ? p : c)) : [...x.catalog, p] }));
          return true;
        } catch (err) {
          flash('Not saved: ' + errText(err), 7000, true);
          return false;
        }
      },
      /**
       * Archives a product, or brings it back (CD-539, owners and admins). An archived one stays in the
       * store, marked, so the opportunities that have it still show its name; the pickers leave it out.
       */
      setProductArchived: async (id: string, archived: boolean): Promise<boolean> => {
        try {
          const p = mapProduct(await crmApi.updateProduct(id, { archived }));
          set((x) => ({ catalog: x.catalog.map((c) => (c.id === id ? p : c)) }));
          return true;
        } catch (err) {
          flash((archived ? 'Not archived: ' : 'Not brought back: ') + errText(err), 7000, true);
          return false;
        }
      },
      /** Deletes an archived product no opportunity has (CD-539); the API says why when it can't. */
      deleteProduct: async (id: string): Promise<boolean> => {
        try {
          await crmApi.deleteProduct(id);
          set((x) => ({ catalog: x.catalog.filter((c) => c.id !== id) }));
          return true;
        } catch (err) {
          flash('Not deleted: ' + errText(err), 7000, true);
          return false;
        }
      },
      openProduct: (id: string | null) => set({ productOpen: true, productEditId: id }),

      // ---------------------------------------------------------- custom fields (CD-15)
      /** Owners and admins define custom fields; everyone fills them in. */
      canEditFields: canEditFunnels,
      /** Sets a custom field value on a deal, company or contact; saved after a pause (one write per field). */
      setCustomValue: (entity: CustomFieldEntity, recordId: string, field: CustomFieldDef, value: CustomValue | null) => {
        set((x) => {
          const values = { ...(x.customValues[entity][recordId] || {}) };
          if (value === null || value === '') delete values[field.id];
          else values[field.id] = value;
          return { customValues: { ...x.customValues, [entity]: { ...x.customValues[entity], [recordId]: values } } };
        });
        const body = { customFields: { [field.id]: customValueForApi(field.type, value) } };
        const write = entity === 'deal' ? () => dealApi.updateDeal(recordId, body) : entity === 'company' ? () => crmApi.updateCompany(recordId, body) : () => crmApi.updateContact(recordId, body);
        saveLater(`custom:${recordId}:${field.id}`, write, field.label);
      },
      createCustomField: async (draft: { entity: CustomFieldEntity; label: string; type: CustomFieldType; required: boolean; options: string[] }): Promise<boolean> => {
        try {
          const f = await crmApi.createCustomField({ entity: draft.entity, label: draft.label.trim(), type: draft.type, required: draft.required, ...(draft.type === 'select' ? { options: draft.options.map((label) => ({ label })) } : {}) });
          set((x) => ({ customFields: [...x.customFields, mapCustomField(f)] }));
          return true;
        } catch (err) {
          flash('Not saved: ' + errText(err));
          return false;
        }
      },
      /** Renames a field (after a pause), or changes its options or whether it is required. */
      updateCustomField: (id: string, patch: { label?: string; required?: boolean; options?: { id?: string; label: string }[] }) => {
        const f = cur().customFields.find((x) => x.id === id);
        if (!f) return;
        set((x) => ({ customFields: x.customFields.map((y) => (y.id === id ? { ...y, ...(patch.label !== undefined ? { label: patch.label } : {}), ...(patch.required !== undefined ? { required: patch.required } : {}) } : y)) }));
        if (patch.label !== undefined) {
          if (patch.label.trim()) saveLater('field-label:' + id, () => crmApi.updateCustomField(id, { label: patch.label!.trim() }), 'the field name');
          return;
        }
        void save(
          async () => {
            const row = await crmApi.updateCustomField(id, { ...(patch.required !== undefined ? { required: patch.required } : {}), ...(patch.options ? { options: patch.options } : {}) });
            set((x) => ({ customFields: x.customFields.map((y) => (y.id === id ? { ...mapCustomField(row), label: y.label } : y)) }));
          },
          undefined,
          patch.options ? 'the options of ' + f.label : f.label,
        );
      },
      /** Moves a field one place up (-1) or down (+1) among the fields of its record type. */
      moveCustomField: (id: string, dir: -1 | 1) => {
        const f = cur().customFields.find((x) => x.id === id);
        if (!f) return;
        const list = customFieldsOf(cur(), f.entity);
        const i = list.findIndex((x) => x.id === id);
        const j = i + dir;
        if (j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j]!, list[i]!];
        set((x) => ({ customFields: [...x.customFields.filter((y) => y.entity !== f.entity), ...list] }));
        void save(() => crmApi.reorderCustomFields(f.entity, list.map((x) => x.id)), undefined, 'the field order');
      },
      /** Hides a field everywhere (its values are kept in the records, unseen). */
      deleteCustomField: (id: string) => {
        const f = cur().customFields.find((x) => x.id === id);
        if (!f) return;
        cancelSaves(id);
        set((x) => ({ customFields: x.customFields.filter((y) => y.id !== id) }));
        void save(() => crmApi.deleteCustomField(id), undefined, 'deleting ' + f.label);
        flash(f.label + ' deleted');
      },

      // ---------------------------------------------------------- sales bonuses (CD-17)
      /** Only owners and admins see and set the bonus rules; the API returns 403 to members. */
      canSeeBonuses: canEditFunnels,
      setBonusTrigger: (trigger: string) => {
        set({ bonusTrigger: trigger });
        void save(() => crmApi.updateBonusSettings(trigger), undefined, 'when bonuses are earned');
      },
      /**
       * Edits one number of a salesperson's rule; the whole rule is saved after a pause. A refused
       * number (negative, too large, letters) is shown under its field and not sent (CD-479 QA): the
       * save waits until the rule is valid again.
       */
      setBonusRule: (userId: string, key: keyof BonusRule, v: string) => {
        const empty: BonusRule = { rate: '', floor: '', fixed: '' };
        set((x) => ({ bonusRules: { ...(x.bonusRules ?? {}), [userId]: { ...(x.bonusRules?.[userId] ?? empty), [key]: v } } }));
        const valid = (r: BonusRule | undefined): r is BonusRule => !!r && !Object.values(bonusRuleProblems(r)).some(Boolean);
        if (!valid({ ...(cur().bonusRules?.[userId] ?? empty), [key]: v })) return cancelSaves('bonus:' + userId);
        saveLater(
          'bonus:' + userId,
          async () => {
            const r = cur().bonusRules?.[userId];
            if (!valid(r)) return;
            const saved = await crmApi.putBonusRule(userId, { rate: num(r.rate), floor: num(r.floor), fixed: num(r.fixed) });
            // Keep what is still being typed for this person; take the stored rules for everyone else.
            const stored = mapBonusRules(saved);
            set((x) => ({ bonusRules: { ...stored, [userId]: x.bonusRules?.[userId] ?? stored[userId]! } }));
          },
          'the bonus rule',
        );
      },

      // ---------------------------------------------------------- settings
      /** Owners and admins change the workspace settings; members see them read-only. */
      canEditWorkspace,
      /**
       * Edits workspace settings and saves them (one write per field after a pause). In Workspace
       * settings each save says so in a toast, `saved` or "Changes saved" (CD-524); a refusal says
       * "Could not save. Try again." there and the value goes back. The bonus trigger is browser-only.
       */
      setWorkspace: (patch: Partial<Workspace>, saved?: string) => {
        set((x) => ({ workspace: { ...x.workspace, ...patch } }));
        for (const [k, v] of Object.entries(patch)) {
          const field = WORKSPACE_FIELDS[k as keyof Workspace];
          if (!field || !canEditWorkspace) continue;
          const value = typeof v === 'string' ? v.trim() : v;
          if (field === 'name' && !value) continue;
          saveLater(
            'workspace:' + field,
            async () => {
              const ws = rememberWorkspace(await crmApi.updateWorkspace({ [field]: value }));
              if (field === 'name') session.renameTenant(ws.name);
            },
            undefined,
            () => {
              // A new CEO (CD-519) changes the directory on the server: the CEO's "No manager" issue goes
              // and reporting lines may move. When no manager changes there is no live hint, so read it here.
              if (field === 'ceoEmployeeId') people.refresh(0);
              // Outside Settings (the org chart's Set CEO, …) a save still says so; Settings shows its own toast.
              if (!settingsToasts.current) flash('Saved');
            },
            saved,
          );
        }
      },
      /** Workspace settings turns its save toasts on while it is open (CD-524). */
      settingsToasts: (on: boolean) => {
        settingsToasts.current = on;
      },
      /**
       * Renames projects and tasks (CD-143, owners and admins): all four names at once. Returns the
       * API's field errors ({ task: '…' }) when it refuses them, else null.
       */
      saveTerms: async (terms: WorkspaceTerms): Promise<Partial<Record<keyof WorkspaceTerms, string>> | null> => {
        try {
          const ws = rememberWorkspace(await crmApi.updateWorkspace({ terms }));
          set((x) => ({ workspace: { ...x.workspace, terms: ws.terms } }));
          return null;
        } catch (err) {
          const issues = err instanceof ApiError ? ((err.body as { issues?: { path: string; message: string }[] } | undefined)?.issues ?? []) : [];
          const out: Partial<Record<keyof WorkspaceTerms, string>> = {};
          for (const i of issues) {
            const key = i.path.split('.').pop() as keyof WorkspaceTerms;
            if (key in terms) out[key] = i.message;
          }
          return Object.keys(out).length ? out : { project: errText(err) };
        }
      },
      /** The workspace logo (CD-378) as an image, or null without one; throws when it can't be read. */
      loadLogo: () => crmApi.workspaceLogo(),
      /** Sets or replaces the logo (owners and admins); returns the API's reason when it refuses the file, else null. */
      setLogo: async (file: File): Promise<string | null> => {
        try {
          const ws = rememberWorkspace(await crmApi.setWorkspaceLogo(file));
          set((x) => ({ workspace: { ...x.workspace, logoUpdatedAt: ws.logoUpdatedAt ?? null } }));
          return null;
        } catch (err) {
          return errText(err);
        }
      },
      /** Removes the logo; returns the API's reason when that fails, else null. */
      removeLogo: async (): Promise<string | null> => {
        try {
          rememberWorkspace(await crmApi.removeWorkspaceLogo());
          set((x) => ({ workspace: { ...x.workspace, logoUpdatedAt: null } }));
          return null;
        } catch (err) {
          return errText(err);
        }
      },
      /**
       * Saves the company details (CD-167, owners and admins); null when saved. When the API refuses
       * them, its per-field messages keyed by field (CD-487: "pib", not "company.pib"), or a message.
       */
      saveCompany: async (company: Partial<ApiCompanyDetails>): Promise<{ fields: Partial<Record<keyof ApiCompanyDetails, string>>; message: string | null } | null> => {
        try {
          const ws = rememberWorkspace(await crmApi.updateWorkspace({ company }));
          set((x) => ({ workspace: { ...x.workspace, company: ws.company } }));
          return null;
        } catch (err) {
          const issues = err instanceof ApiError ? ((err.body as { issues?: { path?: string; message?: string }[] } | null)?.issues ?? []) : [];
          const fields: Partial<Record<keyof ApiCompanyDetails, string>> = {};
          for (const i of issues) {
            const key = i.path?.replace(/^company\./, '') as keyof ApiCompanyDetails | undefined;
            if (key && key in company && i.message && !fields[key]) fields[key] = i.message.endsWith('.') ? i.message : i.message + '.';
          }
          return { fields, message: Object.keys(fields).length ? null : errText(err) };
        }
      },
      /** Edits your own profile and saves it (one write per field after a pause). */
      patchProfile: (patch: Partial<Profile>) => {
        set((x) => ({
          profile: { ...x.profile, ...patch },
          team: patch.name?.trim() ? x.team.map((m) => (m.status === 'Active' && m.id === session.userId ? { ...m, name: patch.name!.trim() } : m)) : x.team,
        }));
        for (const [k, v] of Object.entries(patch)) {
          const field = PROFILE_FIELDS[k as keyof Profile];
          if (!field) continue;
          const value = field === 'defaultFunnelId' ? v || null : typeof v === 'string' ? v.trim() : v;
          // An empty name is never saved (Profile settings says so under the field, CD-525).
          if (field === 'displayName' && !value) {
            dropSave('profile:displayName');
            continue;
          }
          const what = PROFILE_WORDS[k as keyof Profile] ?? 'your notification settings';
          // "Your name saved", "Default funnel saved", "Your notification settings saved" (CD-525 spec 5).
          const saved = field === 'defaultFunnelId' ? 'Default funnel saved' : what.charAt(0).toUpperCase() + what.slice(1) + ' saved';
          saveLater(
            'profile:' + field,
            async () => {
              const p = await crmApi.updateProfile({ [field]: value });
              rememberProfile(p);
              if (field === 'displayName' && p.displayName) session.renameUser(p.displayName);
            },
            what,
            // Profile settings shows `saved` in its own toast; elsewhere (the Pipeline's funnel) the plain one.
            () => !settingsToasts.current && flash(saved),
            saved,
          );
        }
      },
    };
  }, [set, flash, navigate, session]);

  // Live updates (CD-20): the workspace's change stream, and a refresh when the window gets focus.
  // Connected once per workspace: `actions` is rebuilt on navigation (useNavigate changes), so the
  // handlers are reached through a ref instead of reconnecting (and dropping queued refreshes).
  const liveRef = useRef(actions.live);
  liveRef.current = actions.live;
  useEffect(() => {
    const live = {
      onEvent: (e: LiveEvent) => liveRef.current.onEvent(e),
      refreshAll: () => liveRef.current.refreshAll(),
      onFocus: () => liveRef.current.onFocus(),
    };
    const pending = livePending.current;
    const mounted = Date.now();
    const stop = connectLive({
      onEvent: live.onEvent,
      // After a drop, hints may be missing: read everything. The first connect only needs that if
      // the workspace was loaded a while before the stream was up.
      onOpen: (first) => {
        // Says the stream is up (the e2e tests wait for it; handy when debugging).
        document.documentElement.dataset.live = 'on';
        if (!first || Date.now() - mounted > 3000) live.refreshAll();
      },
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') live.onFocus();
    };
    window.addEventListener('focus', live.onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop();
      delete document.documentElement.dataset.live;
      clearTimeout(pending.timer);
      window.removeEventListener('focus', live.onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // The planned meetings of the coming year stay loaded: a deal with one has a next step (CD-130).
  const watchMeetings = useRef(actions.meetings.watch);
  watchMeetings.current = actions.meetings.watch;
  useEffect(() => {
    const q = upcomingQuery();
    return watchMeetings.current(meetingKey(q), q);
  }, []);

  return { s, ...actions };
}

export type Store = ReturnType<typeof useStoreImpl> & { session: Session };
const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ data, session, children }: { data: WorkspaceData; session: Session; children: ReactNode }) {
  const store = useStoreImpl(data, session);
  return <StoreContext.Provider value={{ ...store, session }}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside <StoreProvider>');
  return store;
}
