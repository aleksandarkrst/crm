// Unit tests of the meeting page's text (CD-541, boards C-Meeting and C-Meeting-Sent): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emailsSent, lastSendLine, meetingHead, meetingTagOf, pdfFileName, sendLines, sentCountText, sentToast, sizeText, stepTaskToast, typeText, whenText } from '../src/store/meetingPage.ts';

const TZ = 'Europe/Belgrade';
const DAY = 86_400_000;

describe('the header', () => {
  it('tags the status: Held green, Planned blue, Cancelled grey, a planned one over a day past its end Not closed', () => {
    const now = Date.parse('2026-12-05T12:00:00Z');
    assert.deepEqual(meetingTagOf({ status: 'held', endsAt: '2026-11-01T10:00:00Z' }, now), { label: 'Held', tone: 'green' });
    assert.deepEqual(meetingTagOf({ status: 'planned', endsAt: '2026-12-06T10:00:00Z' }, now), { label: 'Planned', tone: 'blue' });
    assert.deepEqual(meetingTagOf({ status: 'cancelled', endsAt: '2026-11-01T10:00:00Z' }, now), { label: 'Cancelled', tone: '' });
    assert.deepEqual(meetingTagOf({ status: 'planned', endsAt: new Date(now - 2 * DAY).toISOString() }, now), { label: 'Not closed', tone: 'amber' });
  });
  it('says when and where with commas', () => {
    const m = { startsAt: '2026-10-28T09:00:00Z', endsAt: '2026-10-28T10:00:00Z', location: 'Teams' };
    assert.equal(meetingHead(m, TZ), 'Wed 28 Oct, 10:00 to 11:00, Teams');
    assert.equal(meetingHead({ ...m, location: '  ' }, TZ), 'Wed 28 Oct, 10:00 to 11:00');
    assert.equal(whenText({ startsAt: '2026-10-28T21:00:00Z', endsAt: '2026-10-29T00:30:00Z' }, TZ), 'Wed 28 Oct, 22:00 to Thu 29 Oct, 01:30');
  });
  it('names the type with the kind of meeting', () => {
    assert.equal(typeText({ type: 'online', companyId: 'c1' }), 'Online meeting, with a client');
    assert.equal(typeText({ type: 'office', companyId: null }), 'Meeting at our office, internal');
  });
});

describe('the minutes', () => {
  it('names the PDF as the API does, and says how many got it', () => {
    assert.equal(pdfFileName('Discovery call: Delhaize / pilot', '2026-10-28T09:00:00Z', TZ), 'Minutes Discovery call Delhaize pilot 2026-10-28.pdf');
    assert.equal(sentToast(1), 'Minutes sent to 1 person, with the PDF.');
    assert.equal(sentToast(2), 'Minutes sent to 2 people, with the PDF.');
  });
  it('sizes a file in B, KB or MB', () => {
    assert.equal(sizeText(900), '900 B');
    assert.equal(sizeText(214 * 1024), '214 KB');
    assert.equal(sizeText(1.25 * 1024 * 1024), '1.3 MB');
  });
  it('describes a send as the send history card does, newest first', () => {
    const send = {
      createdAt: '2026-10-28T14:20:00Z',
      senderName: 'Ana Petrović',
      language: 'en' as const,
      recipients: [
        { id: '1', kind: 'to' as const, contactId: 'c', userId: null, name: 'Milan', email: 'm@x.test', status: 'sent' as const, error: null, sentAt: null },
        { id: '2', kind: 'to' as const, contactId: 'd', userId: null, name: 'Jelena', email: 'j@x.test', status: 'sent' as const, error: null, sentAt: null },
        { id: '3', kind: 'cc' as const, contactId: null, userId: 'u', name: 'Miloš', email: 'mi@x.test', status: 'sent' as const, error: null, sentAt: null },
      ],
      pdfFileName: 'Minutes Discovery call 2026-10-28.pdf',
      pdfBytes: 208 * 1024,
    };
    assert.deepEqual(sendLines(send, 1, 2, TZ, '2026-12-05'), {
      title: 'Sent 28 Oct, 15:20',
      version: 'Version 1',
      latest: false,
      by: 'By Ana Petrović, English, to 3 people',
      file: 'Minutes Discovery call 2026-10-28.pdf, 208 KB',
    });
    const today = sendLines({ ...send, language: 'sr', pdfBytes: null }, 0, 2, TZ, '2026-10-28');
    assert.equal(today.title, 'Sent today, 15:20');
    assert.equal(today.version, 'Version 2');
    assert.equal(today.latest, true);
    assert.match(today.by, /Srpski/);
    assert.equal(today.file, 'Minutes Discovery call 2026-10-28.pdf');
  });
});

describe('how many emails went out (decision of 28 Nov: the SMTP tool reports a count, no per-person status or Retry)', () => {
  const r = (name: string, kind: 'to' | 'cc', status: 'queued' | 'sent' | 'failed') => ({ id: name, kind, contactId: null, userId: null, name, email: `${name}@x.test`, status, error: null, sentAt: null });
  const pdf = 'Minutes Pilot 2026-12-05.pdf';
  it('counts the emails the mail server took, To and Cc', () => {
    assert.equal(emailsSent({ recipients: [r('Mila', 'to', 'sent'), r('Vuk', 'cc', 'sent'), r('Jovan', 'to', 'failed')] }), 2);
    assert.equal(sentCountText({ status: 'sent', recipients: [r('Mila', 'to', 'sent'), r('Vuk', 'cc', 'sent')] }), '2 emails sent');
    assert.equal(sentCountText({ status: 'failed', recipients: [r('Mila', 'to', 'sent'), r('Jovan', 'to', 'failed')] }), '1 email sent');
    assert.equal(sentCountText({ status: 'failed', recipients: [r('Jovan', 'to', 'failed')] }), '0 emails sent');
    assert.equal(sentCountText({ status: 'queued', recipients: [r('Mila', 'to', 'queued')] }), 'Sending');
  });
  it('says on External minutes how many people the last send reached, never who failed', () => {
    assert.equal(lastSendLine({ status: 'sent', pdfFileName: pdf, recipients: [r('Mila', 'to', 'sent'), r('Vuk', 'cc', 'sent')] }, '5 Dec, 10:42'), 'Minutes sent to 2 people on 5 Dec, 10:42, with the PDF.');
    assert.equal(lastSendLine({ status: 'failed', pdfFileName: pdf, recipients: [r('Mila', 'to', 'sent'), r('Jovan', 'to', 'failed')] }, '5 Dec, 10:42'), 'Minutes sent to 1 person on 5 Dec, 10:42, with the PDF.');
    assert.equal(lastSendLine({ status: 'sent', pdfFileName: null, recipients: [r('Mila', 'to', 'sent')] }, '5 Dec, 10:42'), 'Minutes sent to 1 person on 5 Dec, 10:42.');
    assert.equal(lastSendLine({ status: 'failed', pdfFileName: pdf, recipients: [r('Jovan', 'to', 'failed')] }, '5 Dec, 10:42'), "The minutes didn't go out on 5 Dec, 10:42.");
    assert.equal(lastSendLine({ status: 'queued', pdfFileName: pdf, recipients: [r('Mila', 'to', 'queued')] }, 'x'), 'Sending the minutes.');
  });
});

describe('the toast when a next step becomes a task', () => {
  it('names the opportunity, with one period even when its name ends with one', () => {
    assert.equal(stepTaskToast('Initech pilot'), 'Saved as a task on Initech pilot. It shows on Today.');
    assert.equal(stepTaskToast('TEST-CD556 Nova d.o.o.'), 'Saved as a task on TEST-CD556 Nova d.o.o. It shows on Today.');
    assert.equal(stepTaskToast(null), 'Saved as a task. It shows on Today.');
  });
});
