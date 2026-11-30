// The contact page (CD-538, board C-Contact laid out like the Company page): its tabs, the birthday
// as day and month ("14.03."), the Meetings and Opportunities lines and the Last contacted card.
// Pure (no React, no store imports), so it is unit-tested with Node's runner (test/contactPage.test.ts).
import { dayAgo } from './companyList.ts';

export type ContactTab = 'details' | 'company' | 'opportunities' | 'meetings' | 'tasks' | 'projects' | 'history';
export const CONTACT_TABS: { key: ContactTab; label: string }[] = [
  { key: 'details', label: 'Details' },
  { key: 'company', label: 'Company' },
  { key: 'opportunities', label: 'Opportunities' },
  { key: 'meetings', label: 'Meetings' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'projects', label: 'Projects' },
  { key: 'history', label: 'History' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Days in each month of a leap year: 29 February is a birthday too. */
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = (n: number) => String(n).padStart(2, '0');
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** A stored birthday ("1985-03-14") as the page shows it: "14.03."; '' when there is none. */
export function birthdayText(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}.${m[2]}.` : '';
}

/**
 * A typed birthday checked when the field is left: day and month ("14.03.", "14.3", "1.3.", and
 * "14,03" or "1403" from a phone keypad without a dot), saved as "14.03."; empty clears it. A day
 * the month doesn't have is refused.
 */
export function checkBirthday(input: string): { ok: true; value: string } | { ok: false; error: string } {
  const raw = input.trim();
  if (!raw) return { ok: true, value: '' };
  const m = /^(\d{1,2})\s*[.,/-]\s*(\d{1,2})\s*[.,]?$/.exec(raw) ?? /^(\d{2})(\d{2})$/.exec(raw);
  const day = m ? Number(m[1]) : 0;
  const month = m ? Number(m[2]) : 0;
  if (!m || month < 1 || month > 12 || day < 1 || day > MONTH_DAYS[month - 1]!) return { ok: false, error: 'Enter the day and month, such as 14.03.' };
  return { ok: true, value: `${pad(day)}.${pad(month)}.` };
}

/**
 * The date to store for a checked "14.03.": the year it already had (the API keeps a full date), or
 * 2000 when it had none, or when 29 February doesn't exist in that year. '' clears it.
 */
export function birthdayIso(text: string, stored: string | null | undefined): string {
  const m = /^(\d{2})\.(\d{2})\.$/.exec(text);
  if (!m) return '';
  const had = /^(\d{4})-\d{2}-\d{2}$/.exec(stored ?? '');
  let year = had ? Number(had[1]) : 2000;
  if (m[1] === '29' && m[2] === '02' && !isLeap(year)) year = 2000;
  return `${year}-${m[2]}-${m[1]}`;
}

/** "Retail, Novi Sad" under the contact's company; the parts it has, '' with neither. */
export function companyLine(industry: string | null | undefined, city: string | null | undefined): string {
  const known = (v: string | null | undefined) => (v && v.trim() && v.trim() !== '—' ? v.trim() : '');
  return [known(industry), known(city)].filter(Boolean).join(', ');
}

/**
 * A meeting under the contact: "14 Mar, 10:00, Belgrade office", or "…, minutes sent" once the
 * minutes went out (then the place gives way). `day` is "YYYY-MM-DD" and `time` "HH:MM" in the
 * workspace's time zone.
 */
export function meetingLine(m: { day: string; time: string; location?: string | null; minutesSent: boolean }): string {
  const when = `${Number(m.day.slice(8, 10))} ${MONTHS[Number(m.day.slice(5, 7)) - 1]}, ${m.time}`;
  return [when, m.minutesSent ? 'minutes sent' : m.location?.trim()].filter(Boolean).join(', ');
}

/** An opportunity under the contact: "Proposal, €12,000"; a closed one says Won or Lost instead of its stage. */
export function opportunityLine(outcome: 'open' | 'won' | 'lost', stage: string, value: string): string {
  return [outcome === 'won' ? 'Won' : outcome === 'lost' ? 'Lost' : stage, value].filter(Boolean).join(', ');
}

/** Open first, then won, then lost; the list keeps its order inside each. */
export const byOutcome = <T extends { outcome: 'open' | 'won' | 'lost' }>(rows: readonly T[]): T[] => (['open', 'won', 'lost'] as const).flatMap((o) => rows.filter((r) => r.outcome === o));

/** A time someone was in touch with the contact: a held meeting they were a guest at, or an email. */
export interface Touch {
  /** ISO time; undefined for an email logged a moment ago (it has no time yet): now. */
  at: string | undefined;
  /** "Meeting · Kickoff at Umbrella", "Email · Umbrella rollout". */
  what: string;
}

/**
 * What counts for Last contacted: the meetings with the contact as a guest that were held (a planned
 * one doesn't, even when its time has passed), and the email entries (channel EM) on their
 * opportunities' timelines. An email entry comes from a logged email, minutes sent, or a ticked
 * email-channel stage to-do: each means an email went out.
 */
export function contactTouches(meetings: readonly { status: string; startsAt: string; title: string }[], timeline: readonly { channel: string; at: string | undefined; opportunity: string }[]): Touch[] {
  return [...meetings.filter((m) => m.status === 'held').map((m) => ({ at: m.startsAt, what: `Meeting · ${m.title}` })), ...timeline.filter((a) => a.channel === 'EM').map((a) => ({ at: a.at, what: `Email · ${a.opportunity}` }))];
}

/**
 * The Last contacted card (Aleksandar, CD-538 local check: "It should count emails and meetings"):
 * the newest held meeting where the contact was a guest, or email logged on one of their
 * opportunities; calls, LinkedIn and WhatsApp don't count. Its day ("3 days ago") and what it was;
 * "-" when there is none. A touch dated after `now` (a planned email) doesn't count.
 */
export function lastContacted(touches: readonly Touch[], now: number, day: (at: string) => string, today: string): { value: string; sub: string } {
  const at = (t: Touch) => (t.at ? Date.parse(t.at) : now);
  const last = touches.filter((t) => at(t) <= now).sort((a, b) => at(b) - at(a))[0];
  // "-" is EMPTY (store/selectors.ts), written out because this module imports nothing from the store.
  if (!last) return { value: '-', sub: 'No meeting or email yet' };
  const when = last.at ? dayAgo(day(last.at), today) : 'today';
  return { value: when.charAt(0).toUpperCase() + when.slice(1), sub: last.what };
}
