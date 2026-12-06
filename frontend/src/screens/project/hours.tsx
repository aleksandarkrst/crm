import { shortHours } from '../../lib/timesheetApi';
import { useStore } from '../../store/store';

/**
 * Logged hours on projects (CD-277, design `Timesheet.dc.html#cd-277`): everyone's time entries on
 * a project's tasks and work orders, against its budget when it has one, in the workspace's format.
 */

/** "41.5 h" (or "41:30 h") in the workspace's format. */
export function useHours() {
  const { s } = useStore();
  const format = s.workspace.timesheet.timeFormat;
  return (minutes: number) => `${shortHours(minutes, format)} h`;
}
