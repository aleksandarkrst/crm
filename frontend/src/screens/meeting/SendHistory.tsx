import { useEffect, useRef, useState } from 'react';
import { RichText } from '../../components/RichText';
import type { ApiMeeting, ApiMinutesSend } from '../../lib/api';
import { sendLines } from '../../store/meetingPage';
import { initialsOf } from '../../store/selectors';
import { useStore } from '../../store/store';
import { instantToZoned, todayIn } from '../../store/time';

/**
 * Send history (CD-541, board C-Meeting-Sent): every time the minutes went out, newest first: when,
 * the version, Latest, who sent it in which language to how many people, the PDF it attached with
 * its size and "Download PDF", the people it went to, and "Show the email" with the exact subject
 * and body. The SMTP tool reports only that the emails went out, so there is no per-person
 * delivery status and no Retry here.
 */
export function SendHistory({ meeting: m }: { meeting: ApiMeeting }) {
  const { s, meetings } = useStore();
  const tz = s.workspace.timezone;
  const today = todayIn(tz);
  const [sends, setSends] = useState<ApiMinutesSend[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const actions = useRef(meetings);
  actions.current = meetings;
  // Read again when a send's delivery changed (sendsUpdatedAt) or a new one went out.
  useEffect(() => {
    let alive = true;
    actions.current.loadSends(m.id).then(
      (x) => {
        if (!alive) return;
        setSends(x);
        setFailed(false);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [m.id, m.sendsUpdatedAt, m.externalDelivery]);

  if (!sends)
    return (
      <section className="gs-glass cp-card">
        <p className="cp-empty mp-first">{failed ? "Couldn't load the send history. It will load when the connection is back." : 'Loading the send history'}</p>
      </section>
    );
  return (
    <div className="mp-sends" data-testid="send-history">
      <div className="mp-sends-intro">
        <span className="cp-sub">Every time the minutes go out, the exact email and PDF are kept here.</span>
        <span className="cp-sub cp-nw" data-testid="send-count">
          {sends.length} {sends.length === 1 ? 'send' : 'sends'}
        </span>
      </div>
      {sends.length === 0 && (
        <section className="gs-glass cp-card">
          <p className="cp-empty mp-first" data-testid="send-history-empty">
            No minutes sent yet.
          </p>
        </section>
      )}
      {sends.map((x, i) => {
        const line = sendLines(x, i, sends.length, tz, today);
        const shown = open.has(x.id);
        return (
          <section key={x.id} className="gs-glass cp-card mp-send" data-testid="send-card">
            <div className="mp-send-head">
              <span className="mp-pdf" aria-hidden="true">
                PDF
              </span>
              <span className="cp-contact-text">
                <span className="mp-send-title">
                  <b data-testid="send-when">{line.title}</b>
                  <span className="gs-badge">{line.version}</span>
                  {line.latest && <span className="gs-badge green">Latest</span>}
                </span>
                <span className="cp-sub" data-testid="send-by">
                  {line.by}
                </span>
                {line.file && (
                  <span className="cp-text" data-testid="send-file">
                    {line.file}
                  </span>
                )}
              </span>
              {x.pdfFileName && (
                <button
                  type="button"
                  className="gs-btn small"
                  data-testid="send-pdf"
                  disabled={pdfBusy === x.id}
                  onClick={async () => {
                    setPdfBusy(x.id);
                    try {
                      await meetings.downloadPdf(m.id, x);
                    } finally {
                      setPdfBusy(null);
                    }
                  }}
                >
                  {pdfBusy === x.id ? 'Downloading' : 'Download PDF'}
                </button>
              )}
            </div>
            <div className="mp-recipients">
              {x.recipients.map((r) => {
                const at = r.sentAt ? instantToZoned(r.sentAt, tz) : null;
                return (
                  <div key={r.id} className="mp-recipient" data-testid="send-recipient">
                    <span className="gs-face soft cp-face-sm" aria-hidden="true">
                      {initialsOf(r.name)}
                    </span>
                    <span className="cp-contact-text">
                      <span className="mp-recipient-name">
                        {r.kind === 'cc' ? 'Cc: ' : ''}
                        {r.name}
                      </span>
                      <span className="cp-sub">{r.email}</span>
                    </span>
                    {at && <span className="cp-sub cp-nw">{at.date === today ? `today ${at.time}` : `${at.date.slice(8)}.${at.date.slice(5, 7)}. ${at.time}`}</span>}
                  </div>
                );
              })}
            </div>
            <div className="mp-send-foot">
              <button
                type="button"
                className="cp-link"
                aria-expanded={shown}
                data-testid="send-show-email"
                onClick={() =>
                  setOpen((o) => {
                    const next = new Set(o);
                    if (next.has(x.id)) next.delete(x.id);
                    else next.add(x.id);
                    return next;
                  })
                }
              >
                {shown ? 'Hide the email' : 'Show the email'}
              </button>
              <span className="cp-sub mp-subject">Subject: {x.subject}</span>
            </div>
            {shown && (
              <div className="mp-email" data-testid="send-email">
                <span className="cp-sub">Exactly as sent</span>
                <b>{x.subject}</b>
                <RichText text={x.body} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
