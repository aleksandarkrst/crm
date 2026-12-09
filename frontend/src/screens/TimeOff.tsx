import { useEffect } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Screen } from '../components/Layout';
import { todayIso } from '../store/selectors';
import { useStore } from '../store/store';
import { type TimeOffPage, timeOffPageOf, timeOffTarget, timeOffWaits, wantedTimeOffPage } from '../store/timeOffTabs';
import { RequestDialog } from './timeoff/RequestDialog';
import { Balances } from './timeoff/Balances';
import { DecisionsTab } from './timeoff/Decisions';
import { MyTimeOff } from './timeoff/MyTimeOff';
import { RequestsTable } from './timeoff/RequestsTable';
import { CalendarTab } from './timeoff/Timeline';

/** Each page's name in the top bar. */
const TITLE: Record<TimeOffPage, string> = { my: 'My time off', approvals: 'Approvals', timeline: 'Timeline', balances: 'Balances', decisions: 'Decisions' };

/**
 * Time off (milestone 16, Workforce; simplified in CD-350; one route per page in the teal glass shell
 * since CD-576): My time off (`/timeoff`: the tiles and the year's requests), Approvals for managers
 * and Admins, the Timeline (who is away when), Balances (everyone's figures, bulk actions, CSV) and,
 * for Admins in Serbian workspaces, Decisions. Old `?tab=` links land on their page; a page the caller
 * can't open lands on My time off. `?new=request` (the top bar's +) opens New request on any page.
 */
export function TimeOff() {
  const { s, set, session, employeeCard } = useStore();
  const { pathname, search } = useLocation();
  const [params, setParams] = useSearchParams();
  const admin = session.tenant.role === 'owner' || session.tenant.role === 'admin';
  const viewer = { admin, access: s.people.access, country: s.workspace?.country };
  useEffect(() => {
    void employeeCard.loadMyEmployeeId();
  }, [employeeCard]);
  const go = (next: Partial<Record<string, string | null | undefined>>, replace = false) => {
    const merged: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...Object.fromEntries(params.entries()), ...next })) if (v) merged[k] = v;
    setParams(merged, { replace });
  };
  const wanted = wantedTimeOffPage(pathname, search);
  // A link to a managers' page waits for the caller's access before showing anything, so it doesn't flash My time off first (CD-503).
  if (timeOffWaits(wanted, viewer, s.myEmployeeId))
    return (
      <Screen title={TITLE[wanted]}>
        <div className="tog-help">Loading</div>
      </Screen>
    );
  const target = timeOffTarget(pathname, search, viewer);
  if (target) return <Navigate to={target} replace />;
  const page = timeOffPageOf(pathname);
  const month = params.get('month') && /^\d{4}-\d{2}$/.test(params.get('month')!) ? params.get('month')! : todayIso(s.workspace?.timezone).slice(0, 7);
  const requesting = params.get('new') === 'request' && !!s.myEmployeeId;
  return (
    <Screen title={TITLE[page]}>
      {page === 'my' && <MyTimeOff employeeId={s.myEmployeeId} year={params.get('year')} onYear={(y) => go({ year: y })} onNew={() => go({ new: 'request' })} />}
      {page === 'approvals' && <RequestsTable admin={admin} myEmployeeId={s.myEmployeeId ?? null} />}
      {page === 'timeline' && <CalendarTab month={month} onMonth={(m) => go({ month: m })} />}
      {page === 'balances' && <Balances params={params} go={go} />}
      {page === 'decisions' && <DecisionsTab />}
      {requesting && (
        <RequestDialog
          employeeId={s.myEmployeeId!}
          admin={admin}
          onClose={(saved) => {
            go({ new: null }, true);
            // The page shows the new request at once (this tab's own change).
            if (saved) set((x) => ({ timeOffRev: x.timeOffRev + 1 }));
          }}
        />
      )}
    </Screen>
  );
}
