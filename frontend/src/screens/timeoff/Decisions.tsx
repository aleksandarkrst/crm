import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { downloadBlob } from '../../lib/csv';
import { paths } from '../../lib/paths';
import { type ApiDecision, type ApiDecisionRow, DECISION_STATE_LABEL, decisionFileName, decisionStatusLabel, timeOffApi } from '../../lib/timeOffApi';
import { projectError, useProjectsRead } from '../../store/projects';
import { useStore } from '../../store/store';
import { DECISION_VIEW_LABEL, type DecisionView, decisionTitle, decisionView, decisionYears, filterDecisions, parseDecisionView, pdfLabel, pdfLine, sentLabel, versionLabel } from '../../store/timeOffDecisions';
import { workingDays } from '../../store/timeOffRows';
import '../../styles/timeoff-decisions.css';
import { dateLabel } from '../employee/parts';
import { Tag } from '../timesheet/tags';
import { periodLabel, RowDots, ValueChip } from './parts';

/** A span of dates that breaks only at " to ": each date stays whole ("29 Dec 2026 to / 2 Jan 2027"). */
const keepDates = (period: string) =>
  period
    .split(' to ')
    .map((p) => p.replace(/ /g, '\u00a0'))
    .join(' to ');

/** "Failed: the error" (or "PDF failed: the error" on a phone card): only the error in red. */
function PdfFailed({ prefix, error }: { prefix: string; error: string | null }) {
  return (
    <>
      {prefix}
      {error && (
        <>
          : <span className="tod-failed">{error}</span>
        </>
      )}
    </>
  );
}

/** The state tags (CD-580): Valid green, Archived and Cancelled grey; 20 px, as wide as their text. */
const VIEW_TONE: Record<DecisionView, 'green' | 'grey'> = { valid: 'green', archived: 'grey', cancelled: 'grey' };

/** Downloads a decision's PDF; returns an error to show, or null. */
export async function downloadDecision(d: Pick<ApiDecision, 'id' | 'number' | 'version'>): Promise<string | null> {
  try {
    downloadBlob(decisionFileName(d), await timeOffApi.decisions.pdf(d.id));
    return null;
  } catch (err) {
    return projectError(err);
  }
}

/**
 * The vacation decision on a request (CD-167, spec 11.4): number, where the PDF is, Download and,
 * for the employee, Confirm receipt. Only the employee and Admins get `decision` from the API.
 */
export function DecisionLine({ decision, own, onChanged }: { decision: ApiDecision; own: boolean; onChanged: () => void }) {
  const { flash } = useStore();
  const [busy, setBusy] = useState(false);
  const acknowledge = async () => {
    setBusy(true);
    try {
      await timeOffApi.decisions.acknowledge(decision.id);
      flash('Receipt confirmed');
      onChanged();
    } catch (err) {
      flash(projectError(err));
    }
    setBusy(false);
  };
  return (
    <span className="req-decision" data-testid="request-decision">
      <span>
        Decision {decision.number}
        {decision.version > 1 ? ` (version ${decision.version})` : ''} · {decision.state === 'valid' ? decisionStatusLabel(decision) : DECISION_STATE_LABEL[decision.state]}
        {decision.status === 'failed' && decision.error ? `: ${decision.error}` : ''}
        {decision.acknowledgedAt ? ` · Receipt confirmed ${dateLabel(decision.acknowledgedAt.slice(0, 10))}` : ''}
      </span>
      {decision.status === 'ready' && (
        <button type="button" className="btn-plain" onClick={() => void downloadDecision(decision).then((e) => e && flash(e))} data-testid="decision-download">
          Download PDF
        </button>
      )}
      {own && decision.status === 'ready' && !decision.acknowledgedAt && decision.state !== 'superseded' && decision.state !== 'archived' && (
        <button type="button" className="btn-plain" disabled={busy} onClick={() => void acknowledge()} data-testid="decision-acknowledge">
          Confirm receipt
        </button>
      )}
    </span>
  );
}

/**
 * Time off → Decisions (`/timeoff/decisions`, Admins in Serbian workspaces; CD-167, redesigned in CD-580,
 * boards TO-Decisions and TO-Decisions-Phone): the Year and State chips, then one glass table of every
 * vacation decision version of the year, in the API's order (newest number first, a newer version above
 * the one it replaced). A ready row's ⋯ holds Download PDF; a row still generating has none. New
 * versions come by themselves when an approved vacation changes (CD-584), so there is no Generate again
 * (decided 6 Dec; the dialog is kept below, commented out). Superseded and outdated versions read
 * Archived. At 600 px and below each row is its own glass card (`styles/timeoff-decisions.css`).
 */
export function DecisionsTab() {
  const { flash } = useStore();
  const [params, setParams] = useSearchParams();
  const thisYear = new Date().getFullYear();
  const years = decisionYears(thisYear);
  const asked = Number(params.get('year'));
  const year = years.includes(asked) ? asked : thisYear;
  const state = parseDecisionView(params.get('state'));
  const go = (key: 'year' | 'state', value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  // One read per year; the State chip filters it here, so switching is instant (the same rows as `?state=`: Archived is superseded and outdated alike, CD-584).
  const { data, error } = useProjectsRead<ApiDecisionRow[]>(true, () => timeOffApi.decisions.list({ year }), `timeoff:decisions:${year}`, 'timeOffRev');
  const rows = data ? filterDecisions(data, state) : null;
  const download = (d: ApiDecisionRow) => void downloadDecision(d).then((e) => e && flash(e, 6000, true));

  return (
    <div className="tog-page tod-page" data-testid="decisions-page">
      <div className="tog-bar">
        <ValueChip id="year" label="Year" value={String(year)} options={years.map((y) => ({ value: String(y), label: String(y) }))} onPick={(v) => go('year', !v || Number(v) === thisYear ? null : v)} />
        <ValueChip<DecisionView>
          id="state"
          label="State"
          value={state}
          allLabel="All"
          options={(['valid', 'archived', 'cancelled'] as const).map((v) => ({ value: v, label: DECISION_VIEW_LABEL[v] }))}
          onPick={(v) => go('state', v)}
        />
      </div>

      {error ? (
        <div className="gs-glass tog-card tog-problem" data-testid="decisions-error">
          <h2>Decisions could not be loaded</h2>
          <p>{error}</p>
        </div>
      ) : (
        <section className="gs-glass tog-card tod-card" data-testid="decisions">
          {!rows ? (
            <p className="tog-card-empty tod-note">Loading</p>
          ) : !rows.length ? (
            <p className="tog-card-empty tod-note" data-testid="decisions-empty">
              No vacation decisions for these filters. They are made when vacation is approved in a workspace whose country is Serbia.
            </p>
          ) : (
            <div className="tog-scroll">
              <table className="tog-table tod-table">
                <thead>
                  <tr>
                    <th className="tod-c-number">Decision</th>
                    <th className="tod-c-employee">Employee</th>
                    <th className="tod-c-dates">Dates</th>
                    <th className="num tod-c-days tod-roomy">Working days</th>
                    <th className="tod-c-pdf">PDF</th>
                    <th className="tod-c-sent tod-roomy">Sent</th>
                    <th className="tod-c-state">State</th>
                    <th className="end tod-c-menu">
                      <span className="tog-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => {
                    const view = decisionView(d.state);
                    const version = versionLabel(d);
                    const period = periodLabel(d);
                    return (
                      <tr key={d.id} data-testid="decision-row" data-id={d.id} data-state={view} data-status={d.status} data-version={d.version}>
                        <td className="tod-number">
                          <span className="tog-cell2 tod-wide">
                            <b>{d.number}</b>
                            {version && <span className="tog-sub">{version}</span>}
                          </span>
                          {/* The phone card (600 px and below): the title, the name, the dates and the PDF line. */}
                          <span className="tog-cell2 tog-phone-only">
                            <b>{decisionTitle(d)}</b>
                            <Link className="tod-name" to={paths.employee(d.employee.id)}>
                              {d.employee.fullName}
                            </Link>
                            <span className="tog-sub">
                              {period}, {workingDays(d.workingDays)}
                            </span>
                            <span className="tog-sub">{d.status === 'failed' ? <PdfFailed prefix="PDF failed" error={d.error} /> : pdfLine(d)}</span>
                          </span>
                        </td>
                        <td className="tod-wide tod-employee">
                          <Link className="tod-name" to={paths.employee(d.employee.id)}>
                            {d.employee.fullName}
                          </Link>
                        </td>
                        <td className="tod-wide tod-dates">
                          {keepDates(period)}
                          {/* Below ~860 px of card the working days go under the dates and Sent under the PDF (the table fits from 1024 px up). */}
                          <span className="tog-sub tod-compact">{workingDays(d.workingDays)}</span>
                        </td>
                        <td className="tod-wide tod-roomy num">{d.workingDays}</td>
                        <td className="tod-wide tod-pdf" data-testid="decision-pdf">
                          {d.status === 'failed' ? <PdfFailed prefix={pdfLabel(d)} error={d.error} /> : pdfLabel(d)}
                          {sentLabel(d) !== '-' && <span className="tog-sub tod-compact">{sentLabel(d)}</span>}
                        </td>
                        <td className="tod-wide tod-roomy tod-sent" data-testid="decision-sent">
                          {sentLabel(d)}
                        </td>
                        <td className="tod-state">
                          <Tag tone={VIEW_TONE[view]} testId="decision-state">
                            {DECISION_VIEW_LABEL[view]}
                          </Tag>
                        </td>
                        <td className="end tod-menu">
                          {d.status === 'ready' && <RowDots label={`Actions for decision ${decisionTitle(d)}`} items={[{ label: 'Download PDF', onClick: () => download(d), testId: 'decision-download' }]} testId="decision-menu" />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/*
 * Generate again (CD-167) is gone from the page (CD-580, decided 6 Dec: a decision is generated once and
 * a changed approved vacation gets its new version by itself). `POST /timeoff/decisions/:id/regenerate`
 * stays in the API; the dialog is kept here, commented out, should it come back.
 *
 * function RegenerateDialog({ decision, onClose }: { decision: ApiDecisionRow; onClose: (done?: boolean) => void }) {
 *   const { flash } = useStore();
 *   const [email, setEmail] = useState(true);
 *   const [busy, setBusy] = useState(false);
 *   const [problem, setProblem] = useState<string | null>(null);
 *   const save = async () => {
 *     setBusy(true);
 *     try {
 *       await timeOffApi.decisions.regenerate(decision.id, email);
 *       flash(`Generating ${decision.number}, version ${decision.version + 1}`);
 *       onClose(true);
 *     } catch (err) {
 *       setProblem(projectError(err));
 *       setBusy(false);
 *     }
 *   };
 *   return (
 *     <Modal maxWidth={440} onBackdrop={() => !busy && onClose()}>
 *       <ModalHeader title="Generate this decision again?" sub={`${decision.number}, ${decision.employee.fullName}, ${periodLabel(decision)}`} />
 *       <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
 *         <span className="emp-note">A new version is made from today's data with the same number. This version stays and can still be downloaded.</span>
 *         <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
 *           <Switch on={email} onClick={() => setEmail(!email)} label="Email it to the employee and the decision recipients" />
 *           <span style={{ fontSize: 13 }}>Email it to the employee and the decision recipients</span>
 *         </span>
 *         {problem && (
 *           <span className="emp-error" role="alert">
 *             {problem}
 *           </span>
 *         )}
 *         <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
 *           <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onClose()}>
 *             Back
 *           </button>
 *           <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
 *             Generate
 *           </button>
 *         </div>
 *       </div>
 *     </Modal>
 *   );
 * }
 */
