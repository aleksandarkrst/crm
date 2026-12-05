import { escapeHtml } from '../../../infrastructure/mail/html';
import { fromHeader, type MailMessage } from '../../../infrastructure/mail/mailer';
import type { CustomerEmailLanguage, ExternalPrefill, MeetingNextStep } from '../../../shared/database/schema';
import { formatTimeRange, zonedParts } from '../../../shared/time/zoned-time';

/**
 * The external minutes (CD-133) as pure functions, so they are unit-tested:
 * - `minutesEmail`: the email to the customer. It takes the external text (subject and body) and
 *   facts about the sender and the workspace, and nothing else: the internal minutes can't reach
 *   it (spec 6.2, AC 7.3.4). Its fixed text (the "chrome") is in the workspace's customer email
 *   language (CD-208); the minutes are whatever the user wrote.
 * - `minutesTemplate`: the text the external minutes start from (spec 7.1) and "Copy from internal
 *   minutes": the meeting's facts and the agreements.
 * - `externalNextSteps` / `withNextSteps`: the next steps the customer may see (CD-374), added
 *   after the written text when the email is made; the PDF minutes (CD-378) are to reuse them.
 * - `renderMinutesHtml` / `renderMinutesText`: the formatting subset (milestone 12 decision 8):
 *   `**bold**`, `*italic*`, `__underline__` (CD-378; they nest), lines starting with "- " or "* "
 *   as bullets, `[label](https://…)` and bare http(s) links. Every piece of text is escaped; only
 *   these become markup.
 */

export interface MinutesPerson {
  name: string;
  email: string;
}

export interface MinutesEmailInput {
  language: CustomerEmailLanguage;
  /** The external minutes, as the user wrote them. */
  subject: string;
  body: string;
  workspaceName: string;
  /** The member sending them: their name is the From name, their address the Reply-To. */
  sender: MinutesPerson;
  /** MAIL_FROM: its address is the From address (the platform's). */
  mailFrom: string;
  to: MinutesPerson[];
  cc: MinutesPerson[];
}

/** The email exactly as it goes out (the preview shows this). */
export interface MinutesEmail {
  from: string;
  replyTo: string;
  to: MinutesPerson[];
  cc: MinutesPerson[];
  subject: string;
  text: string;
  html: string;
}

interface Chrome {
  heading: string;
  sentBy: (sender: string, workspace: string) => string;
  reply: (sender: string, email: string) => string;
  footer: (workspace: string) => string;
}

/** The fixed text of the email, per customer email language. */
export const CHROME: Record<CustomerEmailLanguage, Chrome> = {
  en: {
    heading: 'Meeting minutes',
    sentBy: (sender, workspace) => `Sent by ${sender}, ${workspace}.`,
    reply: (sender, email) => `Reply to this email to reach ${sender} directly (${email}).`,
    footer: (workspace) => `${workspace} sent you these minutes with Pultly.`,
  },
  sr: {
    heading: 'Zapisnik sa sastanka',
    sentBy: (sender, workspace) => `Poslao/la: ${sender}, ${workspace}.`,
    reply: (_sender, email) => `Odgovorite na ovu poruku da biste direktno kontaktirali pošiljaoca (${email}).`,
    footer: (workspace) => `Ovaj zapisnik vam je poslala kompanija ${workspace} putem aplikacije Pultly.`,
  },
};

/**
 * The inline formatting: bold, underline, italic (each may hold the others), `[label](url)` and
 * bare links. The app's RichText and the PDF minutes (CD-378) read the same.
 */
const INLINE = /\*\*(?!\s)(.+?)(?<!\s)\*\*(?!\*)|(?<!\w)__(?!\s)(.+?)(?<!\s)__(?!\w)|(?<![*\w])\*(?![\s*])(.+?)(?<![\s*])\*(?!\*)|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g;
export const BULLET = /^\s*[-*]\s+(.*)$/;

/** A piece of a line with its formatting. */
export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  url?: string;
}

/** A line (without its bullet) as runs of formatted text. */
export function inlineRuns(line: string, style: Omit<InlineRun, 'text'> = {}): InlineRun[] {
  const out: InlineRun[] = [];
  let last = 0;
  for (const m of line.matchAll(INLINE)) {
    if (m.index > last) out.push({ ...style, text: line.slice(last, m.index) });
    if (m[1] !== undefined) out.push(...inlineRuns(m[1], { ...style, bold: true }));
    else if (m[2] !== undefined) out.push(...inlineRuns(m[2], { ...style, underline: true }));
    else if (m[3] !== undefined) out.push(...inlineRuns(m[3], { ...style, italic: true }));
    else if (m[4] !== undefined) out.push({ ...style, text: m[4], url: m[5]! });
    else out.push({ ...style, text: m[6]!, url: m[6]! });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ ...style, text: line.slice(last) });
  return out.filter((r) => r.text);
}

/** The formatting inside a line: each piece escaped, then wrapped. */
function inlineHtml(line: string): string {
  return inlineRuns(line)
    .map((r) => {
      let h = escapeHtml(r.text);
      if (r.url) h = `<a href="${escapeHtml(r.url)}" style="color:#14503C">${h}</a>`;
      if (r.underline) h = `<u>${h}</u>`;
      if (r.italic) h = `<em>${h}</em>`;
      if (r.bold) h = `<strong>${h}</strong>`;
      return h;
    })
    .join('');
}

/** Paragraphs (lines kept with <br>) and bullet lists, as the app's RichText shows them. */
export function renderMinutesHtml(text: string): string {
  const blocks: string[] = [];
  let para: string[] = [];
  let bullets: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push(`<p style="margin:0 0 12px">${para.map(inlineHtml).join('<br>')}</p>`);
    para = [];
  };
  const flushBullets = () => {
    if (bullets.length) blocks.push(`<ul style="margin:0 0 12px;padding-left:22px">${bullets.map((b) => `<li>${inlineHtml(b)}</li>`).join('')}</ul>`);
    bullets = [];
  };
  for (const line of text.split(/\r?\n/)) {
    const bullet = BULLET.exec(line);
    if (bullet) {
      flushPara();
      bullets.push(bullet[1]!);
    } else if (!line.trim()) {
      flushPara();
      flushBullets();
    } else {
      flushBullets();
      para.push(line);
    }
  }
  flushPara();
  flushBullets();
  return blocks.join('\n');
}

/** The plain-text version: formatting markers dropped, links as "label (address)", bullets as "• ". */
export function renderMinutesText(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const bullet = BULLET.exec(line);
      const inner = inlineRuns(bullet ? bullet[1]! : line)
        .map((r) => (r.url && r.url !== r.text ? `${r.text} (${r.url})` : r.text))
        .join('');
      return bullet ? `• ${inner}` : inner;
    })
    .join('\n')
    .trim();
}

/** The email to the customer. Only the external text and these facts go in. */
export function minutesEmail(input: MinutesEmailInput): MinutesEmail {
  const chrome = CHROME[input.language] ?? CHROME.en;
  const { workspaceName, sender } = input;
  const sentBy = chrome.sentBy(sender.name, workspaceName);
  const reply = chrome.reply(sender.name, sender.email);
  const footer = chrome.footer(workspaceName);
  const subject = input.subject.replace(/[\r\n]+/g, ' ').trim();

  const text = [chrome.heading, '', renderMinutesText(input.body), '', '--', sentBy, reply, '', footer].join('\n');
  const html = [
    '<!doctype html>',
    `<html><body style="margin:0;padding:24px;background:#F5F7F6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0F1B16;font-size:14px;line-height:1.55">`,
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #E2E8E4;border-radius:10px;padding:28px">',
    `<p style="margin:0 0 4px;color:#6B7B73;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase">${escapeHtml(workspaceName)}</p>`,
    `<h1 style="margin:0 0 20px;font-size:18px;font-weight:600">${escapeHtml(chrome.heading)}</h1>`,
    renderMinutesHtml(input.body),
    `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #E2E8E4;color:#475750">${escapeHtml(sentBy)}<br>${escapeHtml(reply)}</p>`,
    `<p style="margin:20px 0 0;color:#6B7B73;font-size:12px">${escapeHtml(footer)}</p>`,
    '</div></body></html>',
  ].join('\n');

  return {
    from: fromHeader({ fromName: sender.name }, input.mailFrom),
    replyTo: sender.email,
    to: input.to,
    cc: input.cc,
    subject,
    text,
    html,
  };
}

/** What the mailer sends for it: the To and Cc addresses, the sender's name and reply address. */
export function minutesMailMessage(email: MinutesEmail, sender: MinutesPerson): MailMessage {
  return {
    to: email.to.map((p) => p.email),
    cc: email.cc.map((p) => p.email),
    replyTo: email.replyTo,
    fromName: sender.name,
    subject: email.subject,
    text: email.text,
    html: email.html,
  };
}

// ---------------------------------------------------------------- the template (spec 7.1)

interface TemplateWords {
  subject: (title: string, date: string) => string;
  date: string;
  location: string;
  participants: string;
  agreements: string;
  nextSteps: string;
  due: (date: string) => string;
}

const WORDS: Record<CustomerEmailLanguage, TemplateWords> = {
  en: {
    subject: (title, date) => `Minutes: ${title}, ${date}`,
    date: 'Date',
    location: 'Location',
    participants: 'Participants',
    agreements: 'Agreements',
    nextSteps: 'Next steps',
    due: (date) => `by ${date}`,
  },
  sr: {
    subject: (title, date) => `Zapisnik: ${title}, ${date}`,
    date: 'Datum',
    location: 'Mesto',
    participants: 'Učesnici',
    agreements: 'Dogovori',
    nextSteps: 'Sledeći koraci',
    due: (date) => `rok ${date}`,
  },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A calendar date (yyyy-mm-dd): "6 Oct 2026", or "6. 10. 2026." in Serbian. */
export function dayLabel(date: string, language: CustomerEmailLanguage): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return language === 'sr' ? `${d}. ${m}. ${y}.` : `${d} ${MONTHS[m - 1]} ${y}`;
}

/** When the meeting was, in the workspace's time zone: the app's English format, or "6. 10. 2026. 10:00–11:00". */
export function meetingWhen(start: Date, end: Date, timeZone: string, language: CustomerEmailLanguage): string {
  if (language === 'en') return formatTimeRange(start, end, timeZone);
  const s = zonedParts(start, timeZone);
  const e = zonedParts(end, timeZone);
  if (s.date === e.date) return `${dayLabel(s.date, 'sr')} ${s.time}–${e.time}`;
  return `${dayLabel(s.date, 'sr')} ${s.time} – ${dayLabel(e.date, 'sr')} ${e.time}`;
}

/** A next step as the customer sees it: the owner's display name only (never an email address). */
export interface ExternalNextStep {
  text: string;
  owner: string | null;
  /** yyyy-mm-dd */
  dueDate: string | null;
}

/**
 * The next steps of the internal minutes as the customer sees them (CD-374): those with text,
 * in their order. `ownerNames` maps a user id (or, for a client owner, CD-541, a contact id) to the display name;
 * an owner without a usable one (missing, or an email address) is left out rather than shown by email.
 */
export function externalNextSteps(minutes: { nextSteps: readonly MeetingNextStep[] }, ownerNames: ReadonlyMap<string, string>): ExternalNextStep[] {
  return minutes.nextSteps
    .filter((s) => s.text.trim())
    .map((s) => ({ text: s.text.trim(), owner: ownerLabel(s.ownerUserId ? ownerNames.get(s.ownerUserId) : s.ownerContactId ? ownerNames.get(s.ownerContactId) : undefined), dueDate: s.dueDate ?? null }));
}

/** A display name fit for the customer: none when it is blank or an email address (sign-ups get their email as their name until they set one). */
function ownerLabel(name: string | undefined): string | null {
  const v = name?.trim();
  return v && !v.includes('@') ? v : null;
}

export interface MinutesTemplateInput {
  language: CustomerEmailLanguage;
  timeZone: string;
  workspaceName: string;
  meeting: { title: string; startsAt: Date; endsAt: Date; location: string | null; companyName: string | null };
  /** Names of the people on each side. */
  internalNames: string[];
  externalNames: string[];
  agreements: string;
}

/** The default subject and body of the external minutes. */
export function minutesTemplate(input: MinutesTemplateInput): { subject: string; body: string } {
  const w = WORDS[input.language] ?? WORDS.en;
  const m = input.meeting;
  const date = dayLabel(zonedParts(m.startsAt, input.timeZone).date, input.language);
  const lines = [`**${m.title}**`, `${w.date}: ${meetingWhen(m.startsAt, m.endsAt, input.timeZone, input.language)}`];
  if (m.location?.trim()) lines.push(`${w.location}: ${m.location.trim()}`);
  const sides = [
    input.internalNames.length ? `- ${input.workspaceName}: ${input.internalNames.join(', ')}` : null,
    input.externalNames.length ? `- ${m.companyName ?? '-'}: ${input.externalNames.join(', ')}` : null,
  ].filter((s): s is string => !!s);
  if (sides.length) lines.push(`${w.participants}:`, ...sides);
  const agreements = input.agreements.trim();
  if (agreements) lines.push('', `**${w.agreements}**`, agreements);
  return { subject: w.subject(m.title, date), body: lines.join('\n') };
}

/**
 * The Next steps section of the external minutes (CD-374), in the body's Markdown subset: one line
 * per step, with the owner and due date that exist. Empty when no step goes to the customer.
 */
export function nextStepsSection(steps: readonly ExternalNextStep[], language: CustomerEmailLanguage): string {
  const w = WORDS[language] ?? WORDS.en;
  const lines = steps
    .filter((s) => s.text.trim())
    .map((s) => {
      const about = [s.owner, s.dueDate ? w.due(dayLabel(s.dueDate, language)) : null].filter(Boolean).join(', ');
      return `- ${s.text.trim()}${about ? ` (${about})` : ''}`;
    });
  return lines.length ? [`**${w.nextSteps}**`, ...lines].join('\n') : '';
}

/**
 * The body as it is sent: what was written, then the next steps as the internal minutes have them
 * at that moment. They are not part of the editable text, so a step written, or marked internal
 * only, after the text was filled in is still right in the email.
 */
export function withNextSteps(body: string, steps: readonly ExternalNextStep[], language: CustomerEmailLanguage): string {
  const section = nextStepsSection(steps, language);
  if (!section) return body;
  return body.trim() ? `${body.trimEnd()}\n\n${section}` : section;
}

/**
 * External minutes filled from the template, against the template as the meeting is now (CD-222):
 * - 'current': the meeting's time, place and people are what the text was made from;
 * - 'refill': the meeting changed and nobody changed the text since: fill it in again;
 * - 'stale': the meeting changed, but someone changed the text (or it was sent): keep it, and say so.
 * Text filled before the basis was kept (`basis` null) is filled in again only while nobody changed
 * it (`untouched`) and nothing was sent; otherwise there is nothing to compare with.
 */
export function prefillCheck(
  text: { subject: string; body: string },
  basis: ExternalPrefill | null,
  now: ExternalPrefill,
  opts: { sent: boolean; untouched: boolean },
): 'current' | 'refill' | 'stale' {
  if (!basis) return opts.untouched && !opts.sent && (text.subject !== now.subject || text.body !== now.body) ? 'refill' : 'current';
  if (basis.headSubject === now.headSubject && basis.headBody === now.headBody) return 'current';
  return !opts.sent && text.subject === basis.subject && text.body === basis.body ? 'refill' : 'stale';
}

/**
 * "Update from meeting" (CD-222): the date, place and participants at the top of the text as the
 * meeting is now, keeping what was written below them. When those lines were changed (or the text
 * predates the basis), the whole text is the template again. A subject someone changed stays.
 */
export function updateFromMeeting(text: { subject: string; body: string }, basis: ExternalPrefill | null, now: ExternalPrefill): { subject: string; body: string } {
  const subject = basis && text.subject !== basis.subject ? text.subject : now.subject;
  const body = basis && text.body.startsWith(basis.headBody) ? now.headBody + text.body.slice(basis.headBody.length) : now.body;
  return { subject, body };
}
