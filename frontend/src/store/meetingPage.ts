/**
 * The meeting page (CD-541, boards C-Meeting and C-Meeting-Sent): its tabs, the status tag, the
 * meta line under the title, the Details card's read-only text and the send history's lines.
 * Pure, for the unit tests (`frontend/test/meetingPage.test.ts`).
 */
import type { ApiMeeting, ApiMinutesSend, MeetingType } from '../lib/api';
import { instantToZoned } from './time.ts';

export type MeetingTab = 'details' | 'internal' | 'external' | 'sends' | 'history';
export const MEETING_TABS: { key: MeetingTab; label: string }[] = [
  { key: 'details', label: 'Details' },
  { key: 'internal', label: 'Internal minutes' },
  { key: 'external', label: 'External minutes' },
  { key: 'sends', label: 'Send history' },
  { key: 'history', label: 'History' },
];

const TYPE: Record<MeetingType, string> = { visit: 'Customer visit', online: 'Online meeting', office: 'Meeting at our office', phone: 'Phone call' };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const LANGUAGE_LABEL = { en: 'English', sr: 'Srpski' } as const;

/** A planned meeting more than a day past its end is "Not closed" (as the calendar says). */
const notClosed = (m: Pick<ApiMeeting, 'status' | 'endsAt'>, now: number) => m.status === 'planned' && Date.parse(m.endsAt) < now - 86_400_000;

/** The tag after the title (CD-530's colours): Held green, Planned blue, Not closed amber, Cancelled grey. */
export function meetingTagOf(m: Pick<ApiMeeting, 'status' | 'endsAt'>, now = Date.now()): { label: string; tone: string } {
  if (notClosed(m, now)) return { label: 'Not closed', tone: 'amber' };
  if (m.status === 'held') return { label: 'Held', tone: 'green' };
  if (m.status === 'planned') return { label: 'Planned', tone: 'blue' };
  return { label: 'Cancelled', tone: '' };
}

/** "Wed 28 Oct" of a date. */
const dayText = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
/** "28.10.2026" of a date (dd.mm.yyyy, CD-530). */
export const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** "Wed 28 Oct, 10:00 to 11:00" (the end's day when it ends on another one). */
export function whenText(m: Pick<ApiMeeting, 'startsAt' | 'endsAt'>, tz: string): string {
  const a = instantToZoned(m.startsAt, tz);
  const b = instantToZoned(m.endsAt, tz);
  return `${dayText(a.date)}, ${a.time} to ${b.date === a.date ? b.time : `${dayText(b.date)}, ${b.time}`}`;
}

/** The meta line under the title: "Wed 28 Oct, 10:00 to 11:00, Teams" (the company and the opportunity follow as links). */
export function meetingHead(m: Pick<ApiMeeting, 'startsAt' | 'endsAt' | 'location'>, tz: string): string {
  const where = m.location?.trim();
  return where ? `${whenText(m, tz)}, ${where}` : whenText(m, tz);
}

/** The Details card's Type: "Customer visit, with a client" or "Meeting at our office, internal". */
export const typeText = (m: Pick<ApiMeeting, 'type' | 'companyId'>) => `${TYPE[m.type]}, ${m.companyId ? 'with a client' : 'internal'}`;

/** "214 KB" of a file size (bytes); "1.2 MB" from a megabyte. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** One send of the minutes as the Send history card says it, newest first; `versions` counts them all. */
export function sendLines(send: Pick<ApiMinutesSend, 'createdAt' | 'senderName' | 'language' | 'recipients' | 'pdfFileName' | 'pdfBytes'>, index: number, total: number, tz: string, today: string) {
  const z = instantToZoned(send.createdAt, tz);
  const to = send.recipients.filter((r) => r.kind === 'to').length;
  return {
    title: `Sent ${z.date === today ? 'today' : dayText(z.date).slice(4)}, ${z.time}`,
    version: `Version ${total - index}`,
    latest: index === 0,
    by: `By ${send.senderName}, ${LANGUAGE_LABEL[send.language]}, to ${to} ${to === 1 ? 'person' : 'people'}`,
    file: send.pdfFileName ? (send.pdfBytes ? `${send.pdfFileName}, ${sizeText(send.pdfBytes)}` : send.pdfFileName) : null,
  };
}

/** The minutes PDF's file name, as the API names it: "Minutes <title> <yyyy-mm-dd>.pdf" (minutes-pdf.ts). */
export function pdfFileName(title: string, startsAt: string, tz: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${['Minutes', safe, instantToZoned(startsAt, tz).date].filter(Boolean).join(' ')}.pdf`;
}

/** A recipient's delivery as a tag (CD-541 review on #267: failed sends stay visible). */
export const DELIVERY_TAG = { queued: { text: 'Queued', tone: 'amber' }, sent: { text: 'Sent', tone: 'green' }, failed: { text: 'Failed', tone: 'red' } } as const;

const names = (list: { name: string }[]) => list.map((r) => r.name).join(', ');

/**
 * The line about the last send on External minutes: who it went to, or, when it failed, who it
 * didn't reach and why ("Not delivered to Jovan (refused). Sent to Mila on 5 Dec, 10:42."), with
 * anyone it is still going out to ("Still sending to Ana."), or that it is still going out. Never
 * "Minutes sent to …" for a send that failed, and never leaves out someone who may still get it.
 */
export function deliveryLine(send: Pick<ApiMinutesSend, 'status' | 'recipients'>, sentOn: string): { tone: 'sent' | 'queued' | 'failed'; text: string } {
  const to = send.recipients.filter((r) => r.kind === 'to');
  const failed = send.recipients.filter((r) => r.status === 'failed');
  if (failed.length) {
    const sent = to.filter((r) => r.status === 'sent');
    const queued = send.recipients.filter((r) => r.status === 'queued');
    const notDelivered = failed.map((r) => `${r.kind === 'cc' ? 'Cc ' : ''}${r.name}${r.error ? ` (${r.error})` : ''}`).join(', ');
    return {
      tone: 'failed',
      text:
        `Not delivered to ${notDelivered}.` +
        (queued.length ? ` Still sending to ${queued.map((r) => `${r.kind === 'cc' ? 'Cc ' : ''}${r.name}`).join(', ')}.` : '') +
        (sent.length ? ` Sent to ${names(sent)} on ${sentOn}.` : ''),
    };
  }
  if (send.status === 'queued') return { tone: 'queued', text: `Sending the minutes to ${names(to)}.` };
  return { tone: 'sent', text: `Minutes sent to ${names(to)} on ${sentOn}.` };
}

/** The toast after a send (board C-Meeting): "Minutes sent to 2 people, with the PDF." */
export const sentToast = (people: number) => `Minutes sent to ${people} ${people === 1 ? 'person' : 'people'}, with the PDF.`;
