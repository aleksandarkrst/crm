import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChangeHistory } from '../components/ChangeHistory';
import { RecordCrumb, RecordTabs } from '../components/GlassRecord';
import { Screen } from '../components/Layout';
import type { ApiMeeting } from '../lib/api';
import { paths } from '../lib/paths';
import { Confirm, Modal, RowMenu } from './settings/parts';
import { meetingHead, MEETING_TABS, type MeetingTab, meetingTagOf } from '../store/meetingPage';
import { curOf } from '../store/selectors';
import { useStore } from '../store/store';
import { timeLabel } from '../store/time';
import { useMeeting } from '../store/useMeetings';
import { ExternalMinutes } from './meeting/ExternalMinutes';
import { InternalMinutes } from './meeting/InternalMinutes';
import { MeetingAside } from './meeting/MeetingAside';
import { MeetingDetailsCard } from './meeting/MeetingDetailsCard';
import { SendHistory } from './meeting/SendHistory';

/**
 * One meeting (CD-130; glass in CD-541, boards C-Meeting and C-Meeting-Sent): the breadcrumb, the
 * title with its Held or Planned tag, a meta line (when, where, the company and the opportunity as
 * links) and the status actions; tabs Details, Internal minutes, External minutes, Send history and
 * History (an internal meeting has no External minutes, and Send history only when minutes went out before it became internal); on the right of every tab the participants and the reminders. A tab once opened stays
 * mounted (hidden), so switching never loses what was typed. A cancelled meeting is read-only
 * until restored.
 */
export function Meeting() {
  const { id = '' } = useParams();
  const m = useMeeting(id);
  return (
    <Screen title="Meetings" parent={{ label: 'Meetings', to: paths.calendar() }}>
      {m === undefined ? (
        <p className="cp-sub mp-wait">Loading the meeting</p>
      ) : m === 'error' ? (
        <p className="cp-sub mp-wait">Couldn't load the meeting. It will load when the connection is back.</p>
      ) : m === null ? (
        <section className="gs-glass cp-card mp-missing" data-testid="meeting-missing">
          <p>This meeting doesn't exist. It may have been deleted.</p>
          <Link className="gs-btn" to={paths.calendar()}>
            Open the calendar
          </Link>
        </section>
      ) : (
        <MeetingPage key={m.id} m={m} />
      )}
    </Screen>
  );
}

function MeetingPage({ m }: { m: ApiMeeting }) {
  const { s, meetings } = useStore();
  const navigate = useNavigate();
  const tz = s.workspace.timezone;
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  // An internal meeting (no company, CD-540) has no client to send minutes to: no External minutes, and no
  // Send history unless minutes went out before it was made internal (they stay visible, review on #267).
  const hasSends = m.externalDelivery !== 'not_sent';
  const showExternal = !!m.companyId;
  const showSends = !!m.companyId || hasSends;
  const tabs = MEETING_TABS.filter((t) => (t.key === 'external' ? showExternal : t.key === 'sends' ? showSends : true));
  const tab: MeetingTab = tabs.some((t) => t.key === asked) ? (asked as MeetingTab) : 'details';
  // Tabs opened once stay mounted, hidden: switching never drops an edit not saved yet.
  const [seen, setSeen] = useState<Set<MeetingTab>>(() => new Set([tab]));
  const openTab = (next: MeetingTab) => {
    setSeen((x) => (x.has(next) ? x : new Set([...x, next])));
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'details') p.delete('tab');
        else p.set('tab', next);
        return p;
      },
      { replace: true },
    );
  };
  useEffect(() => setSeen((x) => (x.has(tab) ? x : new Set([...x, tab]))), [tab]);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const canEdit = meetings.canEdit(m);
  const editable = canEdit && m.status !== 'cancelled';
  // Minutes went to the customer (CD-133): the meeting stays held; owners and admins can still delete it (CD-518).
  const sent = m.externalDelivery !== 'not_sent';
  const startMs = Date.parse(m.startsAt);
  const [tick, setTick] = useState(0);
  // "Mark as held" enables itself when the start passes while the page is open.
  useEffect(() => {
    const wait = startMs - Date.now();
    if (!(wait > 0)) return;
    // setTimeout holds at most ~24.8 days; a later start re-arms after the first wake-up.
    const timer = setTimeout(() => setTick((n) => n + 1), Math.min(wait + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [startMs, tick]);
  const started = startMs <= Date.now();
  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  const onDelete = async () => {
    setDeleting(false);
    if (await meetings.remove(m.id)) navigate(paths.calendar(), { replace: true });
  };

  const tag = meetingTagOf(m);
  const head = meetingHead(m, tz);
  const counts: Partial<Record<MeetingTab, string>> = {};
  return (
    <div className="cp mp" data-testid="meeting-page" data-status={m.status}>
      <RecordCrumb parent={{ label: 'Meetings', to: paths.calendar() }} name={m.title} />
      <header className="cp-head">
        <div className="cp-title">
          <h1 className="cp-name" data-testid="record-name">
            {m.title}
          </h1>
          <span className="cp-meta mp-meta">
            <span className={'gs-badge ' + tag.tone} data-testid="meeting-status">
              {tag.label}
            </span>
            <span className="cp-sub mp-when" data-testid="meeting-when">
              {head}
            </span>
            {m.companyId && m.companyName && (
              <Link className="cp-link" to={paths.company(m.companyId)} data-testid="meeting-company-link">
                {m.companyName}
              </Link>
            )}
            {m.dealId && m.dealTitle && (
              <Link className="cp-link" to={paths.lead(m.dealId)} data-testid="meeting-deal-link">
                {m.dealTitle}
              </Link>
            )}
            {!m.companyId && <span className="cp-sub">Internal</span>}
          </span>
        </div>
        <span className="cp-actions">
          {canEdit && m.status === 'planned' && (
            <>
              <button type="button" className="gs-btn" data-testid="meeting-cancel" disabled={busy} onClick={() => setCancelOpen(true)}>
                Cancel meeting
              </button>
              <button
                type="button"
                className="gs-btn primary"
                data-testid="meeting-held"
                disabled={!started || busy}
                title={started ? 'The meeting took place' : `You can mark it as held once it has started (${timeLabel(m.startsAt, tz)})`}
                onClick={() => void run(() => meetings.markHeld(m.id))}
              >
                Mark as held
              </button>
            </>
          )}
          {canEdit && m.status === 'held' && !sent && (
            <button type="button" className="gs-btn" data-testid="meeting-undo-held" disabled={busy} onClick={() => void run(() => meetings.undoHeld(m.id))}>
              Undo held
            </button>
          )}
          {canEdit && m.status === 'cancelled' && (
            <button type="button" className="gs-btn primary" data-testid="meeting-restore" disabled={busy} onClick={() => void run(() => meetings.restore(m.id))}>
              Restore
            </button>
          )}
          {meetings.canDelete && <RowMenu label="More actions" testId="meeting-menu" buttonClass="cp-iconb" items={[{ label: 'Delete meeting', danger: true, onClick: () => setDeleting(true), testId: 'meeting-delete' }]} />}
        </span>
      </header>
      {m.status === 'cancelled' && (
        <p className="cp-banner mp-banner" data-testid="meeting-cancelled">
          Cancelled{m.cancelReason ? `: ${m.cancelReason}` : ''}. Restore it to change it.
        </p>
      )}

      <RecordTabs label="Meeting" tabs={tabs} tab={tab} counts={counts} onTab={openTab} />

      <div className="mp-grid">
        <div className="cp-dcol mp-main">
          {seen.has('details') && (
            <div role="tabpanel" hidden={tab !== 'details'} data-testid="panel-details">
              <MeetingDetailsCard m={m} editable={editable} />
            </div>
          )}
          {seen.has('internal') && (
            <div role="tabpanel" hidden={tab !== 'internal'} data-testid="panel-internal">
              <InternalMinutes meeting={m} />
            </div>
          )}
          {showExternal && seen.has('external') && (
            <div role="tabpanel" hidden={tab !== 'external'} data-testid="panel-external">
              <ExternalMinutes meeting={m} onSent={() => openTab('sends')} />
            </div>
          )}
          {showSends && seen.has('sends') && (
            <div role="tabpanel" hidden={tab !== 'sends'} data-testid="panel-sends">
              <SendHistory meeting={m} />
            </div>
          )}
          {seen.has('history') && (
            <div role="tabpanel" hidden={tab !== 'history'} data-testid="panel-history">
              <section className="gs-glass cp-card mp-history">
                <div className="cp-card-head">
                  <h2>History</h2>
                </div>
                <ChangeHistory entity="meeting" id={m.id} cur={curOf(s)} rev={`${m.updatedAt}|${m.minutesUpdatedAt ?? ''}`} />
              </section>
            </div>
          )}
        </div>
        <MeetingAside m={m} editable={editable} />
      </div>

      {cancelOpen && <CancelDialog m={m} onClose={() => setCancelOpen(false)} />}
      {deleting && (
        <Confirm
          title={`Delete "${m.title}"?`}
          // Minutes already went to the customer (CD-518): the email stays sent, the record of it goes with the meeting.
          text={sent ? "Its minutes were already emailed to the customer. The meeting, its minutes and its send history are deleted; the opportunity's timeline still shows that the minutes were sent." : 'This cannot be undone. To keep a record of it, cancel it instead.'}
          confirmLabel="Delete meeting"
          onConfirm={() => void onDelete()}
          onCancel={() => setDeleting(false)}
          testId="meeting-delete-confirm"
        />
      )}
    </div>
  );
}

/** Cancel with an optional reason (spec 4.3). */
function CancelDialog({ m, onClose }: { m: ApiMeeting; onClose: () => void }) {
  const { meetings } = useStore();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Cancel the meeting?" desc={`${m.title} stays on the calendar as cancelled and can be restored.`} onClose={onClose} testId="cancel-dialog">
      <label className="gs-label">
        <span>Reason (optional)</span>
        <textarea className="gs-input cp-notes" data-testid="cancel-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the client asked to move it to next month" />
      </label>
      <div className="gs-sheet-actions">
        <button type="button" className="gs-btn" onClick={onClose}>
          Keep it
        </button>
        <button
          type="button"
          className="gs-btn red"
          data-testid="cancel-confirm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const ok = await meetings.cancel(m.id, reason);
            setBusy(false);
            if (ok) onClose();
          }}
        >
          Cancel meeting
        </button>
      </div>
    </Modal>
  );
}
