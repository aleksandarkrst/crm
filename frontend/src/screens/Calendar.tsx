import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { closedASheet } from '../components/AnchoredSheet';
import { DateRangePicker } from '../components/DateRangePicker';
import { FilterRow } from '../components/FilterRow';
import { Screen } from '../components/Layout';
import { XIcon } from '../components/ui';
import type { ApiMeeting, MeetingQuery, MeetingStatus } from '../lib/api';
import { paths } from '../lib/paths';
import { type MeetingDraft, NewMeetingDialog } from '../modals/NewMeetingDialog';
import type { MeetingDialogSeed } from '../store/meetings';
import { filterPeople, meetingFields } from '../store/filterFields';
import { applyFilters, type FieldFilter, type FilterValue } from '../store/filters';
import { DEFAULT_STATUSES, isMeetingStatus, isMeetingType, MEETING_STATUSES, MEETING_TYPES } from '../store/meetings';
import { allPeople } from '../store/selectors';
import { useStore } from '../store/store';
import { usePageFilters } from '../store/usePageFilters';
import { addDays, dateLabel, datesBetween, datesRange, daysBetween, instantToZoned, isIsoDate, monthRange, todayIn, weekRange, weekStart } from '../store/time';
import { useMeetingList } from '../store/useMeetings';
import { workDays } from '../store/meetingWeek';
import { MAX_LINK_IDS } from '../store/visitPlans';
import { DayList } from './calendar/DayList';
import { MeetingTable } from './calendar/MeetingTable';
import { TimeGrid } from './calendar/TimeGrid';

type View = 'week' | 'table';
/** Rows per page of the Table view ("Load more" fetches the next). */
const TABLE_PAGE = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A prefilled New meeting dialog from the URL (`?new=1&companyId=…`), read once and removed. */
const NEW_PARAMS = ['new', 'companyId', 'dealId', 'contactId', 'type', 'organizer', 'start'];
/** The filter row's chips a link can set (a report, a record's "Show all"): read into the row, then removed. */
const LINK_FILTERS = ['user', 'type', 'status', 'company'];
/** A link with filters; a New meeting link (?new=1) uses `type` for the meeting, not as a filter. */
const isLinkFilter = (p: URLSearchParams) => p.get('new') !== '1' && LINK_FILTERS.some((k) => p.has(k));
const COMPANY = 'company.company';
/** Board C-Meetings: People and Type (with a client or internal) are the pinned chips. */
const DEFAULTS: FilterValue = { order: ['owner', 'kind'], f: { owner: { op: 'is', vals: [] }, kind: { op: 'is', vals: [] } } };

/** A link's filters as the row: People and Type, then the meeting type, status and company it names. */
function linkFilters(params: URLSearchParams, me: string): FilterValue {
  const user = params.get('user') ?? 'all';
  const company = params.get('company');
  const types = (params.get('type') ?? '').split(',').filter(isMeetingType);
  const v: FilterValue = {
    order: [...DEFAULTS.order, ...(types.length ? ['type'] : []), ...(params.has('status') ? ['status'] : []), ...(company ? [COMPANY] : [])],
    f: {
      owner: { op: 'is', vals: user === 'all' ? [] : [user === 'me' ? me : user] },
      kind: { op: 'is', vals: [] },
    },
  };
  if (types.length) v.f.type = { op: 'is', vals: types };
  if (params.has('status')) v.f.status = { op: 'is', vals: (params.get('status') ?? '').split(',').filter(isMeetingStatus) };
  if (company) v.f[COMPANY] = { op: 'is', vals: [company] };
  return v;
}

/** What a list chip lets through of `all`: null when it doesn't filter (Any). */
function picked<T extends string>(all: readonly T[], v: FieldFilter | undefined): T[] | null {
  if (!v?.vals?.length) return null;
  return v.op === 'isnot' ? all.filter((x) => !v.vals!.includes(x)) : all.filter((x) => v.vals!.includes(x));
}

/** True on phones (≤700px, as the CSS): the week becomes a list of days. */
function usePhone(): boolean {
  const query = '(max-width: 700px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/** "7 to 11 Dec 2026", or across months "28 Dec to 1 Jan 2027". */
function weekLabel(first: string, last: string): string {
  const a = dateLabel(first, { weekday: false });
  const b = dateLabel(last, { weekday: false, year: true });
  return first.slice(0, 7) === last.slice(0, 7) ? `${Number(first.slice(8))} to ${b}` : `${a} to ${b}`;
}

/**
 * Meetings (CD-540, board C-Meetings): the week's meetings on a calendar, with clients and internal
 * meetings told apart. One toolbar row: the week switcher (previous, This week, next), the filters
 * (People and Type pinned, + Filter for the rest), the legend, and New meeting on the far right.
 * The week and the filters live together: moving between weeks keeps the filters, which are
 * remembered per person as on the other pages. Times are in the workspace time zone. On phones the
 * week is a list of days.
 *
 * A click or drag on an empty slot of the week draws a draft block there and opens the New meeting
 * sheet next to it (as Google Calendar, and the calendar before the redesign, CD-212): the block can
 * be moved and resized, and the sheet's times follow. New meeting in the toolbar, and a slot on a
 * phone, open the dialog over the page.
 *
 * The Table view (CD-130/211) stays for links: a record's "Show all", a report's or a visit plan's
 * numbers (`view=table`, `ids=`). It has a date range and "Back to the week".
 */
export function Calendar() {
  const store = useStore();
  const { s, session, meetings: actions } = store;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const phone = usePhone();
  const tz = s.workspace.timezone;
  const today = todayIn(tz);
  const me = session.userId;

  // ------------------------------------------------------------ state from the URL
  // `ids=…`: exactly these meetings (a report's or plan's number, CD-211), in the table, whatever the filters.
  const idsParam = params.get('ids') ?? '';
  const idList = useMemo(() => {
    const list = idsParam.split(',').filter((id) => UUID.test(id));
    return list.length ? [...new Set(list)].slice(0, MAX_LINK_IDS) : null;
  }, [idsParam]);
  const reportCount = Number(params.get('report')) || 0;
  const view: View = idList || params.get('view') === 'table' ? 'table' : 'week';
  const date = isIsoDate(params.get('date')) ? params.get('date')! : today;
  const fromParam = params.get('from');
  const toParam = params.get('to');
  const tableFrom = isIsoDate(fromParam) ? fromParam : monthRange(date, tz).first;
  const tableTo = isIsoDate(toParam) && toParam >= tableFrom ? toParam : isIsoDate(fromParam) ? addDays(tableFrom, 30) : monthRange(date, tz).last;
  const fromLink = isLinkFilter(params);
  const [filters, setFilters] = usePageFilters('meetings-week', DEFAULTS, fromLink ? linkFilters(params, me) : undefined);
  const fields = useMemo(() => meetingFields(s), [s]);
  // What the API filters on: one person, the meeting types and statuses let through, one company.
  const owners = filters.f.owner?.vals ?? [];
  const user = owners.length === 1 && filters.f.owner?.op !== 'isnot' ? owners[0]! : null;
  const types = filters.order.includes('type') ? picked(MEETING_TYPES.map((t) => t.value), filters.f.type) : null;
  // Cancelled meetings stay off the calendar unless the Status filter asks for them.
  const statuses = filters.order.includes('status') ? picked<MeetingStatus>(MEETING_STATUSES, filters.f.status) : DEFAULT_STATUSES;
  const companyFilter = filters.f[COMPANY];
  const company = filters.order.includes(COMPANY) && companyFilter?.op !== 'isnot' && companyFilter?.vals?.length === 1 ? companyFilter.vals[0]! : '';
  const deal = params.get('deal') ?? '';
  const contact = params.get('contact') ?? '';
  const notClosed = params.get('notClosed') === '1';
  const missingMinutes = params.get('missingMinutes') === '1';
  const sort = params.get('sort') === 'desc' ? 'desc' : 'asc';

  /** Changes some URL parameters (null removes one), keeping the others. */
  const update = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  // ?new=1&companyId=…: open the prefilled New meeting dialog (from links), once.
  const openDialog = actions.openDialog;
  useEffect(() => {
    if (params.get('new') !== '1') return;
    const type = params.get('type');
    openDialog({
      companyId: params.get('companyId'),
      dealId: params.get('dealId'),
      contactId: params.get('contactId'),
      type: type && isMeetingType(type) ? type : undefined,
      organizerUserId: params.get('organizer'),
      start: params.get('start'),
    });
    update(Object.fromEntries(NEW_PARAMS.map((k) => [k, null])));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the URL asks for it
  }, [params]);

  // A link's filters: into the row for this visit (not remembered), and out of the URL.
  useEffect(() => {
    // Not together with ?new=1: both effects rewrite the URL from the same params.
    if (!isLinkFilter(params)) return;
    setFilters(linkFilters(params, me), false);
    update(Object.fromEntries(LINK_FILTERS.map((k) => [k, null])));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the URL asks for it
  }, [params]);

  // ------------------------------------------------------------ the period on screen
  const range = useMemo(() => (view === 'week' ? weekRange(date, tz) : datesRange(tableFrom, tableTo, tz)), [view, date, tableFrom, tableTo, tz]);
  const week = useMemo(() => (view === 'week' ? datesBetween(range.first, range.last) : []), [view, range]);

  const filtered: MeetingQuery = {
    from: new Date(range.from).toISOString(),
    to: new Date(range.to).toISOString(),
    userId: user ?? undefined,
    companyId: company || undefined,
    dealId: deal || undefined,
    contactId: contact || undefined,
    type: types ?? undefined,
    status: statuses ?? undefined,
    notClosed: view === 'table' && notClosed ? true : undefined,
    missingMinutes: view === 'table' && missingMinutes ? true : undefined,
    sort: view === 'table' ? sort : 'asc',
    // The table pages through long ranges ("Load more"); the week loads at once.
    limit: view === 'table' ? TABLE_PAGE : 1000,
  };
  const query: MeetingQuery = idList ? { ids: idList, sort, limit: 1000 } : filtered;
  // A chip that lets nothing through (every status "is not"): nothing to ask the API for.
  const noStatus = !idList && (statuses?.length === 0 || types?.length === 0);
  const { meetings: rows, loading, more, error, loadMore } = useMeetingList(noStatus ? null : query);
  // The rest of the row (several people, Type, is not, the other fields) filters what came back.
  const fiscalMonth = s.workspace.fiscalMonth;
  const shown = useMemo(() => (noStatus ? [] : idList ? rows : applyFilters(rows, fields, filters, { today, fiscalMonth })), [noStatus, idList, rows, fields, filters, today, fiscalMonth]);
  // The meeting being made on the week (its block and the sheet next to it), and its seed.
  const [draft, setDraft] = useState<(MeetingDraft & { key: number; seed: MeetingDialogSeed }) | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // A weekend day shows while the draft is on it.
  const days = useMemo(
    () => (view === 'week' ? workDays(week, draft ? [...shown, { startsAt: new Date(draft.start).toISOString(), endsAt: new Date(draft.end).toISOString() }] : shown, tz) : []),
    [view, week, shown, tz, draft],
  );

  // ------------------------------------------------------------ navigation
  const thisWeek = weekStart(date) === weekStart(today);
  const step = (dir: -1 | 1) => {
    if (view === 'week') return update({ date: addDays(date, 7 * dir) });
    const len = daysBetween(tableFrom, tableTo) + 1;
    update({ from: addDays(tableFrom, dir * len), to: addDays(tableTo, dir * len) });
  };
  const toWeek = () => update({ view: null, ids: null, report: null, from: null, to: null, notClosed: null, missingMinutes: null, sort: null, date: view === 'table' ? tableFrom : null });

  // ------------------------------------------------------------ filters outside the row
  const dealLabel = deal ? (s.leads.find((l) => l.id === deal)?.title || s.leads.find((l) => l.id === deal)?.company || rows.find((m) => m.dealId === deal)?.dealTitle || 'Opportunity') : '';
  const contactLabel = contact ? (allPeople(s).find((p) => p.contactId === contact)?.name ?? 'Contact') : '';
  const typeOne = types?.length === 1 ? types[0] : undefined;

  // ------------------------------------------------------------ meetings
  const open = useCallback((id: string) => navigate(paths.meeting(id)), [navigate]);
  // What a new meeting starts with: the filters (company, deal, contact, a single type, a person).
  const seed = useMemo(
    () => ({ companyId: company || null, dealId: deal || null, contactId: contact || null, type: typeOne, organizerUserId: user && user !== me ? user : null }),
    [company, deal, contact, typeOne, user, me],
  );
  const create = useCallback((start: string, end?: string) => openDialog({ ...seed, start, end: end ?? null }), [openDialog, seed]);
  const startDraft = useCallback(
    (start: string, end: string) => setDraft({ key: Date.now(), seed: { ...seed, start, end }, start: Date.parse(start), end: Date.parse(end), title: '', kind: 'client' }),
    [seed],
  );
  const moveDraft = useCallback((start: number, end: number) => setDraft((x) => (x && (x.start !== start || x.end !== end) ? { ...x, start, end } : x)), []);
  // The sheet's changes: its times (the draft owns them), and the title and kind the block shows.
  const syncDraft = useCallback((p: Partial<MeetingDraft>) => setDraft((x) => (x && (Object.keys(p) as (keyof MeetingDraft)[]).some((k) => x[k] !== p[k]) ? { ...x, ...p } : x)), []);
  const closeDraft = useCallback(() => setDraft(null), []);
  // A press on the grid while the sheet is open (it closed the sheet, or asks first) only does that.
  const draftBusy = useCallback((e: Event) => !!draftRef.current || closedASheet(e), []);
  // A date picked in the sheet outside this week: the week follows it.
  const draftDate = draft ? instantToZoned(draft.start, tz).date : null;
  useEffect(() => {
    if (draftDate && view === 'week' && weekStart(draftDate) !== weekStart(date)) update({ date: draftDate === today ? null : draftDate });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the draft's date changes
  }, [draftDate]);
  const canEdit = actions.canEdit;
  const canDrag = useCallback((m: ApiMeeting) => !phone && m.status === 'planned' && canEdit(m), [phone, canEdit]);
  const reschedule = actions.reschedule;
  const onReschedule = useCallback((m: ApiMeeting, startsAt: string, endsAt: string) => void reschedule(m.id, startsAt, endsAt), [reschedule]);

  const outside = !!deal || !!contact || reportCount > 0;
  return (
    <Screen title="Meetings">
      <div className="cal" data-testid="calendar" data-view={view}>
        <div className="ov-fbar top cal-bar" data-testid="cal-filters">
          {idList ? (
            <span className="cal-nav">
              <button type="button" className="gs-btn" data-testid="cal-back" onClick={toWeek}>
                Back to the week
              </button>
              <span className="gs-chip-filter" data-testid="chip-ids">
                {idList.length} meeting{idList.length === 1 ? '' : 's'} from report
                <button type="button" aria-label="Show the whole period instead" onClick={() => update({ ids: null, report: null })}>
                  <XIcon size={10} />
                </button>
              </span>
            </span>
          ) : (
            <span className="cal-nav">
              {view === 'table' && (
                <button type="button" className="gs-btn" data-testid="cal-back" onClick={toWeek}>
                  Back to the week
                </button>
              )}
              <button type="button" className="gs-iconb" aria-label={view === 'week' ? 'Previous week' : 'Earlier'} data-testid="cal-prev" onClick={() => step(-1)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 6l-6 6 6 6" />
                </svg>
              </button>
              {view === 'week' ? (
                <button type="button" className={'gs-btn' + (thisWeek ? ' on' : '')} aria-pressed={thisWeek} data-testid="cal-today" title={weekLabel(days[0] ?? range.first, days[days.length - 1] ?? range.last)} onClick={() => update({ date: null })}>
                  This week
                </button>
              ) : (
                <DateRangePicker
                  glass
                  label="Period"
                  testId="cal-range"
                  month={tableFrom.slice(0, 7)}
                  value={{ from: tableFrom, to: tableTo }}
                  onChange={(r) => update({ from: r.from, to: r.to })}
                />
              )}
              <button type="button" className="gs-iconb" aria-label={view === 'week' ? 'Next week' : 'Later'} data-testid="cal-next" onClick={() => step(1)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
              {view === 'week' && !thisWeek && (
                <span className="cal-range" data-testid="cal-title">
                  {weekLabel(days[0] ?? range.first, days[days.length - 1] ?? range.last)}
                </span>
              )}
            </span>
          )}
          {!idList && (
            <FilterRow
              fields={fields}
              value={filters}
              onChange={setFilters}
              people={filterPeople(s, me)}
              me={me}
              onClearAll={() => update({ deal: null, contact: null, notClosed: null, missingMinutes: null, report: null })}
              forceClear={outside || notClosed || missingMinutes}
            />
          )}
          {!idList && view === 'table' && (
            <>
              <button type="button" className={'gs-chip-toggle' + (notClosed ? ' on' : '')} aria-pressed={notClosed} data-testid="filter-not-closed" onClick={() => update({ notClosed: notClosed ? null : '1' })}>
                Not closed
              </button>
              <button type="button" className={'gs-chip-toggle' + (missingMinutes ? ' on' : '')} aria-pressed={missingMinutes} data-testid="filter-missing-minutes" onClick={() => update({ missingMinutes: missingMinutes ? null : '1' })}>
                Held, minutes missing
              </button>
            </>
          )}
          {deal && (
            <span className="gs-chip-filter" data-testid="chip-deal">
              Opportunity: {dealLabel}
              <button type="button" aria-label="Remove the opportunity filter" onClick={() => update({ deal: null })}>
                <XIcon size={10} />
              </button>
            </span>
          )}
          {contact && (
            <span className="gs-chip-filter" data-testid="chip-contact">
              Contact: {contactLabel}
              <button type="button" aria-label="Remove the contact filter" onClick={() => update({ contact: null })}>
                <XIcon size={10} />
              </button>
            </span>
          )}
          {reportCount > 0 && (
            <span className="gs-chip-filter" data-testid="chip-report" title="Too many meetings to list one by one: the closest filters are shown. A shared visit can show for each salesperson at it.">
              {reportCount} meetings from report, showing the matching filters
              <button type="button" aria-label="Remove the report note" onClick={() => update({ report: null })}>
                <XIcon size={10} />
              </button>
            </span>
          )}
          <span className="cal-legend" aria-label="Legend">
            <span>
              <i className="mk-client" aria-hidden />
              With a client
            </span>
            <span>
              <i className="mk-internal" aria-hidden />
              Internal
            </span>
          </span>
          <button type="button" className="gs-btn primary cal-new" data-testid="cal-new" onClick={() => openDialog(seed)}>
            New meeting
          </button>
        </div>
        {error && (
          <p className="cal-meta" role="alert">
            Could not load the meetings: {error}
          </p>
        )}

        {view === 'table' ? (
          <MeetingTable meetings={shown} sort={sort} onSort={() => update({ sort: sort === 'asc' ? 'desc' : 'asc' })} onOpen={open} more={more} onMore={loadMore} />
        ) : phone ? (
          <DayList days={days} meetings={shown} tz={tz} onOpen={open} onCreate={create} empty={!loading && !shown.length ? 'No meetings this week.' : null} />
        ) : (
          <TimeGrid
            days={days}
            meetings={shown}
            tz={tz}
            onOpen={open}
            onCreate={startDraft}
            canDrag={canDrag}
            onReschedule={onReschedule}
            empty={!loading && !error && !shown.length && !draft ? 'No meetings this week.' : null}
            draft={draft}
            onDraftMove={moveDraft}
            busy={draftBusy}
          />
        )}
        {draft && !phone && view === 'week' && <NewMeetingDialog key={draft.key} seed={draft.seed} draft={draft} onDraft={syncDraft} onClose={closeDraft} />}
      </div>
    </Screen>
  );
}
