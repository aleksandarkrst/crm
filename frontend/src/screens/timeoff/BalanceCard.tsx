import { ApiError } from '../../lib/api';
import { type ApiBalance, timeOffApi } from '../../lib/timeOffApi';
import { useProjectsRead } from '../../store/projects';

/**
 * Reading one employee's vacation balance (CD-164). The old balance card and its Adjust dialog went
 * with the Person page's redesign (CD-589): the Time off card there shows the figures itself
 * (`employee/TimeOffSection.tsx`) and adjusts with the glass `AdjustBalanceDialog`.
 */

/** One employee's balance for a year; a 403 or 404 answers null. */
export const readBalance = (employeeId: string, year?: number): Promise<ApiBalance | null> =>
  timeOffApi.balance(employeeId, year).catch((err) => (err instanceof ApiError && (err.status === 403 || err.status === 404) ? null : Promise.reject(err)));

/** Reads one employee's balance for a year; a 403 or 404 answers null (the section hides). */
export function useBalance(employeeId: string, year?: number) {
  return useProjectsRead<ApiBalance | null>(!!employeeId, () => readBalance(employeeId, year), `timeoff:balance:${employeeId}:${year ?? ''}`, 'timeOffRev');
}
