import { useState } from 'react';
import { whenText } from '../../store/companyHistory';
import { dealHistoryRows } from '../../store/dealHistory';
import { initialsOf, timelineFor } from '../../store/selectors';
import { useStore } from '../../store/store';
import type { Lead } from '../../store/types';
import type { RecordChanges } from '../../store/useRecordChanges';

/** Rows shown before "Show more". */
const FIRST = 20;

/**
 * The Activity tab (CD-318; the redesign, CD-558, board C-Opportunity): one timeline of the
 * opportunity's activity (calls, emails, notes, meetings, moves, documents) and its field changes,
 * newest first, each with who did it and when ("System" for the system). `changes` is the page's
 * read of the opportunity's history (it also gives the Summary its "Created").
 */
export function History({ lead, changes }: { lead: Lead; changes: RecordChanges }) {
  const { s } = useStore();
  const [expanded, setExpanded] = useState(false);
  const rows = dealHistoryRows(changes.entries ?? [], timelineFor(s, lead.id));
  const shown = expanded ? rows : rows.slice(0, FIRST);
  const tz = s.workspace.timezone;

  return (
    <div className="gs-glass cp-card op-activity" data-testid="deal-activity">
      {shown.map((r) => (
        <div key={r.key} className="cp-row cp-hist" data-testid="activity-entry">
          <span className="gs-face soft cp-face-sm" aria-hidden="true">
            {r.actor ? initialsOf(r.actor) : 'P'}
          </span>
          <span className="cp-hist-text">
            <span>
              <b data-testid="activity-actor">{r.actor ?? 'System'}</b> {r.text}
            </span>
            <span className="cp-sub">{whenText(r.at, tz) || 'Just now'}</span>
          </span>
        </div>
      ))}
      {/* Empty only once both reads are back (Bugbot on #263); a failed changes read shows even with activity listed. */}
      {rows.length === 0 && !changes.failed && changes.entries !== null && s.logLoaded[lead.id] && <div className="cp-empty">Nothing here yet.</div>}
      {changes.failed && (
        <div className="cp-empty" role="alert" data-testid="activity-failed">
          Couldn't load the field changes.{' '}
          <button type="button" className="cp-link" onClick={changes.retry}>
            Try again
          </button>
        </div>
      )}
      {((!expanded && rows.length > FIRST) || changes.more) && (
        <div className="cp-row cp-more">
          <button
            type="button"
            className="cp-link"
            data-testid="activity-more"
            onClick={() => {
              // First the rows already read, then older changes from the API.
              if (expanded || rows.length <= FIRST) changes.loadMore();
              setExpanded(true);
            }}
          >
            Show more
          </button>
        </div>
      )}
    </div>
  );
}
