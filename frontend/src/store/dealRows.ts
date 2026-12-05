import type { ApiDeal, ApiDealRow } from '../lib/api';

/**
 * An opportunity's row of the last load with what this tab's save of it answered (a field, a stage
 * move, Won, Lost, Reopen), so a refresh that re-reads only other lists does not put it back as it
 * was at the last load (a reopened one back on Won, the v1.0.3 promote's e2e). An answer older than
 * the row (two writes whose answers crossed; `updatedAt` grows with every change) leaves the row as
 * it is. A write's answer lacks the list's computed late days: a new stage or a close starts them at
 * 0, as the API counts them; otherwise they stay.
 */
export function withSavedDeal(row: ApiDealRow, saved: ApiDeal): ApiDealRow {
  if (Date.parse(saved.updatedAt) < Date.parse(row.deal.updatedAt)) return row;
  const restarted = saved.stageEnteredAt !== row.deal.stageEnteredAt || saved.outcome !== 'open';
  return { ...row, deal: { ...row.deal, ...saved, stageLateDays: saved.stageLateDays ?? (restarted ? 0 : row.deal.stageLateDays) } };
}
