/**
 * The Meetings week (CD-540, board C-Meetings): which days and hours the grid shows, a meeting's
 * kind (with a client or internal) and the line under its title. Pure, for the unit tests.
 */
import type { ApiMeeting, MeetingType } from '../lib/api';
import { addDays, instantToZoned } from './time.ts';

/** The calendar's hours by default: 8:00 to 18:00. */
export const DAY_FIRST_HOUR = 8;
export const DAY_LAST_HOUR = 18;

/**
 * The hours the week grid shows: 8:00 to 18:00, grown to the whole hours that hold a meeting
 * before or after them. `spans` are each day's meetings as minutes of that day (top, bottom);
 * `minBlock` is the shortest a block is drawn. `last` is the hour the grid ends at.
 */
export function hourSpan(spans: { top: number; bottom: number }[][], minBlock = 30): { first: number; last: number } {
  let first = DAY_FIRST_HOUR;
  let last = DAY_LAST_HOUR;
  for (const day of spans) {
    for (const s of day) {
      first = Math.min(first, Math.floor(s.top / 60));
      last = Math.max(last, Math.ceil(Math.max(s.bottom, s.top + minBlock) / 60));
    }
  }
  return { first: Math.max(0, first), last: Math.min(24, last) };
}

/**
 * The days of the week grid: Monday to Friday, and Saturday or Sunday only when a meeting falls on
 * it that week. `week` is the seven dates from Monday.
 */
export function workDays(week: string[], meetings: Pick<ApiMeeting, 'startsAt' | 'endsAt'>[], tz: string): string[] {
  const busy = new Set<string>();
  for (const m of meetings) {
    const a = instantToZoned(m.startsAt, tz).date;
    // The last day it touches: the end minus a moment (a meeting ending at midnight isn't on the next day).
    const b = instantToZoned(Math.max(Date.parse(m.startsAt), Date.parse(m.endsAt) - 1), tz).date;
    for (let d = a; d <= b && d <= week[6]!; d = addDays(d, 1)) busy.add(d);
  }
  return week.filter((d, i) => i < 5 || busy.has(d));
}

/** With a client (it has a company) or Internal (the team alone). */
export const meetingKind = (m: Pick<ApiMeeting, 'companyId'>): 'client' | 'internal' => (m.companyId ? 'client' : 'internal');
export const KIND_LABEL = { client: 'With a client', internal: 'Internal' } as const;

const SHORT_TYPE: Record<MeetingType, string> = { visit: 'Visit', online: 'Online', office: 'Our office', phone: 'Call' };
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * The line under a meeting's title on the calendar: "[where], [who]". Where is the location (the
 * kind of meeting without one); who is the team on it, organizer first, two names then "+N".
 */
export function whereWho(m: Pick<ApiMeeting, 'location' | 'type' | 'participants'>): string {
  const where = m.location?.trim() || SHORT_TYPE[m.type];
  const team = m.participants.filter((p) => p.kind === 'internal').map((p) => firstName(p.name));
  const who = team.length > 2 ? `${team.slice(0, 2).join(', ')} +${team.length - 2}` : team.join(', ');
  return who ? `${where}, ${who}` : where;
}
