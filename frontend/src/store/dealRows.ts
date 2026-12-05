import type { ApiDeal, ApiDealRow, ApiFunnel } from '../lib/api';

const DAY_MS = 86_400_000;

/** A stage's target days: its own, else its funnel's (CD-363), as the API reads them (`coalesce`). */
export function stageTargetDays(funnels: readonly ApiFunnel[], stageId: string): number | null {
  for (const f of funnels) {
    const st = f.stages.find((x) => x.id === stageId);
    if (st) return st.targetDays ?? f.targetDays;
  }
  return null;
}

/**
 * Days past the stage's target, as the API counts them (`stageLateDays` in the backend's
 * deals/stage-gate.ts, CD-363): whole days in the stage minus the target; won and lost are never late.
 */
export function lateDaysOf(deal: Pick<ApiDeal, 'outcome' | 'stageEnteredAt'>, targetDays: number | null, now: number): number {
  if (deal.outcome !== 'open' || !targetDays) return 0;
  const days = Math.floor((now - Date.parse(deal.stageEnteredAt)) / DAY_MS);
  return Math.max(0, days - targetDays);
}

/**
 * An opportunity's row of the last load with what this tab's save of it answered (a field, a stage
 * move, Won, Lost, Reopen), so a refresh that re-reads only other lists does not put it back as it
 * was at the last load (a reopened one back on Won, the v1.0.3 promote's e2e). An answer older than
 * the row (two writes whose answers crossed; `updatedAt` grows with every change) leaves the row as
 * it is. A write's answer lacks the list's computed late days: they are counted again here, from the
 * stage's target (a reopened lost one can be late again, Bugbot on #269).
 */
export function withSavedDeal(row: ApiDealRow, saved: ApiDeal, targetDays: number | null, now = Date.now()): ApiDealRow {
  if (Date.parse(saved.updatedAt) < Date.parse(row.deal.updatedAt)) return row;
  return { ...row, deal: { ...row.deal, ...saved, stageLateDays: saved.stageLateDays ?? lateDaysOf(saved, targetDays, now) } };
}
