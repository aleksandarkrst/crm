import { useState } from 'react';
import { Link } from 'react-router-dom';
import { meetingTag } from '../../components/GlassRecord';
import type { ApiMeeting } from '../../lib/api';
import { paths } from '../../lib/paths';
import { TYPE_LABEL } from '../../store/meetings';
import { EMPTY, memberName } from '../../store/selectors';
import { useStore } from '../../store/store';
import { dateLabel, instantToZoned } from '../../store/time';
import { KIND_LABEL, meetingKind } from './parts';

const MINUTES = { missing: 'Missing', recorded: 'Recorded' } as const;
const DELIVERY = { not_sent: 'Not sent', queued: 'Queued', sent: 'Sent', failed: 'Failed' } as const;

/**
 * The Table view (CD-130, glass in CD-540): one row per meeting in the date range, past and
 * upcoming, sorted by start (the header toggles the order). A row opens the meeting's page. A long
 * range loads a page at a time: "Load more" adds the next (CD-211). Links open it: a record's
 * "Show all", a report's or a visit plan's numbers.
 */
export function MeetingTable({ meetings, sort, onSort, onOpen, more, onMore }: { meetings: ApiMeeting[]; sort: 'asc' | 'desc'; onSort: () => void; onOpen: (id: string) => void; more: boolean; onMore: () => Promise<void> }) {
  const { s } = useStore();
  const [busy, setBusy] = useState(false);
  const loadMore = async () => {
    setBusy(true);
    await onMore();
    setBusy(false);
  };
  const tz = s.workspace.timezone;
  return (
    <section className="gs-glass cl-card cal-table" data-testid="meeting-table">
      {meetings.length === 0 ? (
        <p className="cl-empty">No meetings in this period.</p>
      ) : (
        <div className="cl-scroll">
          <table className="cl-table">
            <thead>
              <tr>
                <th aria-sort={sort === 'asc' ? 'ascending' : 'descending'}>
                  <button type="button" className="cl-sort on" data-testid="sort-start" onClick={onSort}>
                    Start <span aria-hidden="true">{sort === 'asc' ? '↑' : '↓'}</span>
                  </button>
                </th>
                {['Meeting', 'Company', 'Organizer', 'Meeting type', 'Status', 'Internal minutes', 'External minutes'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {meetings.map((m) => {
                const a = instantToZoned(m.startsAt, tz);
                const tag = meetingTag(m.status);
                return (
                  <tr key={m.id} className="cl-row" data-meeting-id={m.id} onClick={() => onOpen(m.id)}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {dateLabel(a.date, { year: true })}, {a.time}
                    </td>
                    <td>
                      <Link to={paths.meeting(m.id)} className="cl-co" onClick={(e) => e.stopPropagation()}>
                        <span className={'cl-text' + (m.status === 'cancelled' ? ' mt-cancelled' : '')}>
                          <b>{m.title}</b>
                          <span className="cl-sub">{KIND_LABEL[meetingKind(m)]}</span>
                        </span>
                      </Link>
                    </td>
                    <td>{m.companyName ?? EMPTY}</td>
                    <td>{m.organizerUserId ? memberName(s, m.organizerUserId, m.organizerName) : 'Organizer left'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{TYPE_LABEL[m.type]}</td>
                    <td>{m.notClosed ? <span className="gs-badge amber">Not closed</span> : <span className={'gs-badge ' + tag.tone}>{tag.label}</span>}</td>
                    <td className={m.status === 'held' && m.internalMinutes === 'missing' ? 'cl-note' : undefined}>{MINUTES[m.internalMinutes]}</td>
                    <td className={m.externalDelivery === 'failed' ? 'cl-note' : undefined}>{m.companyId ? DELIVERY[m.externalDelivery] : EMPTY}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {more && (
        <div className="cal-more">
          <button type="button" className="gs-btn" data-testid="meeting-table-more" disabled={busy} onClick={() => void loadMore()}>
            {busy ? 'Loading' : 'Load more'}
          </button>
        </div>
      )}
    </section>
  );
}
