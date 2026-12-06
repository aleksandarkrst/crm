import type { ApiProjectReport } from '../../lib/projectsApi';
import { progressPct } from '../../store/projectBoard';
import { useProjectReport } from '../../store/projects';
import { EMPTY, initialsOf } from '../../store/selectors';
import { dueText, hours } from '../../store/tasks';
import { useTerms } from '../../store/terms';

/**
 * A project's Report tab (CD-261, design v2 §2 `#project-report`): a summary line, "By stage"
 * (Stage, Tasks done, Estimate, Logged, Remaining, Done, Due) and "By person" (Person, Open,
 * Overdue, Estimate, Logged, Remaining, vs estimate). Hours compare with estimates; a task's
 * estimate is shared by its people, logged hours are each person's own (the API computes it).
 */


const h = (minutes: number) => hours(minutes / 60)!;
const num = (minutes: number) => String(Number((minutes / 60).toFixed(2)));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Done tasks of all, in %: the Projects card's number. */
const donePct = (r: { tasks: number; doneTasks: number }) => progressPct({ total: r.tasks, done: r.doneTasks, next: null });

/** "33% done, 2 of 6 tasks. 14 of 20 hours logged against a budget of 100 hours; 8 hours remaining. …" */
export function reportSummary(r: ApiProjectReport, words: { task: string; tasks: string }, endDate: string | null): string {
  const s = r.summary;
  const parts = [
    // Progress is done tasks of all, as on the Overview tile and the Projects card (Aleksandar's approval, CD-565).
    `${donePct(s)}% done, ${s.doneTasks} of ${plural(s.tasks, words.task, words.tasks)}.`,
    s.budgetMinutes != null
      ? `${num(s.loggedMinutes)} of ${num(s.estimateMinutes)} hours logged against a budget of ${num(s.budgetMinutes)} hours; ${num(s.remainingMinutes)} hours remaining.`
      : `${num(s.loggedMinutes)} of ${num(s.estimateMinutes)} hours logged; ${num(s.remainingMinutes)} hours remaining.`,
  ];
  if (s.doneTasks && s.variancePercent != null) parts.push(`Finished ${words.tasks} ran ${Math.abs(s.variancePercent)}% ${s.variancePercent >= 0 ? 'over' : 'under'} estimate.`);
  if (s.lateTasks) {
    const late = `${plural(s.lateTasks, `${words.task} is`, `${words.tasks} are`)} late`;
    parts.push(s.onHoldTasks ? `${late} and ${plural(s.onHoldTasks, 'is', 'are')} on hold.` : `${late}.`);
  } else parts.push('Nothing is late.');
  if (s.forecast) parts.push(s.forecast.slipDays ? `Forecast finish is ${dueText(s.forecast.date)}, ${s.forecast.slipDays} days after the plan.` : `Forecast finish is on plan, ${dueText(endDate)}.`);
  return parts.join(' ');
}

export function ProjectReport({ projectId, endDate }: { projectId: string; endDate: string | null }) {
  const t = useTerms();
  const { data: report, error } = useProjectReport(projectId, true);
  if (error)
    return (
      <section className="gs-glass cl-card">
        <div className="cl-empty">Couldn't load the report: {error}</div>
      </section>
    );
  if (!report)
    return (
      <section className="gs-glass cl-card">
        <div className="cl-empty">Loading the report</div>
      </section>
    );
  if (!report.summary.tasks)
    return (
      <section className="gs-glass cl-card">
        <div className="cl-empty">
          No {t.tasks} yet. The report fills in as {t.tasks} get estimates and time.
        </div>
      </section>
    );
  return (
    <div className="pj-tab" data-testid="project-report">
      <div className="pj-hintbox" data-testid="report-summary">
        {reportSummary(report, t, endDate)}
      </div>
      <section className="gs-glass cl-card">
        <div className="cp-card-head">
          <h2>By stage</h2>
        </div>
        <div className="cl-scroll pj-fit">
          <table className="cl-table pj-table pj-report">
            <thead>
              <tr>
                <th>Stage</th>
                <th>{t.Tasks} done</th>
                <th className="num">Estimate</th>
                <th className="num">Logged</th>
                <th className="num pj-c-rem">Remaining</th>
                <th>Done</th>
                <th>Due</th>
              </tr>
            </thead>
            <tbody>
              {report.stages.map((r) => (
                <tr key={r.id ?? 'none'} data-testid="report-stage">
                  <td>
                    <b>{r.name}</b>
                  </td>
                  <td>
                    {r.doneTasks} / {r.tasks}
                  </td>
                  <td className="num">{h(r.estimateMinutes)}</td>
                  <td className={'num' + (r.overEstimate ? ' pj-red' : '')}>{h(r.loggedMinutes)}</td>
                  <td className="num pj-c-rem">{h(r.remainingMinutes)}</td>
                  <td>
                    <span className="pj-meter">
                      <span className="pj-bar" aria-hidden="true">
                        <span style={{ width: `${donePct(r)}%` }} />
                      </span>
                      <span>{donePct(r)}%</span>
                    </span>
                  </td>
                  <td className={'kl-nw' + (r.lateTasks ? ' pj-red' : ' pj-muted')}>{dueText(r.dueDate) ?? EMPTY}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="gs-glass cl-card">
        <div className="cp-card-head">
          <h2>By person</h2>
        </div>
        <div className="cl-scroll pj-fit">
          <table className="cl-table pj-table pj-report">
            <thead>
              <tr>
                <th>Person</th>
                <th className="num">Open</th>
                <th className="num">Overdue</th>
                <th className="num">Estimate</th>
                <th className="num">Logged</th>
                <th className="num pj-c-rem">Remaining</th>
                <th className="num">vs estimate</th>
              </tr>
            </thead>
            <tbody>
              {report.people.map((r) => (
                <tr key={r.employeeId} data-testid="report-person">
                  <td>
                    <span className="pj-person">
                      <span className="gs-face pj-face" style={{ width: 24, height: 24, fontSize: 9.5 }} aria-hidden="true">
                        {initialsOf(r.name)}
                      </span>
                      <span>{r.name}</span>
                    </span>
                  </td>
                  <td className="num">{r.openTasks}</td>
                  <td className={'num' + (r.lateTasks ? ' pj-red' : '')}>{r.lateTasks}</td>
                  <td className="num">{h(r.estimateMinutes)}</td>
                  <td className="num">{h(r.loggedMinutes)}</td>
                  <td className="num pj-c-rem">{h(r.remainingMinutes)}</td>
                  <td className={'num' + (r.variancePercent != null && r.variancePercent > 5 ? ' pj-red' : ' pj-muted')}>{r.variancePercent == null ? EMPTY : `${r.variancePercent > 0 ? '+' : ''}${r.variancePercent}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="pj-foot">
        A {t.task}'s estimate is shared by its people; logged hours are each person's own. "vs estimate" compares logged hours with estimates on finished {t.tasks} only.
      </p>
    </div>
  );
}
