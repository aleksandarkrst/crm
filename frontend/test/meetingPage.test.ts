// Unit tests of the meeting page's text (CD-541, boards C-Meeting and C-Meeting-Sent): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deliveryLine, meetingHead, meetingTagOf, pdfFileName, sendLines, sentToast, sizeText, typeText, whenText } from '../src/store/meetingPage.ts';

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
      by: 'By Ana Petrović, English, to 2 people',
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

describe('the last send on External minutes (review on #267: failed sends stay visible)', () => {
  const r = (name: string, kind: 'to' | 'cc', status: 'queued' | 'sent' | 'failed', error: string | null = null) => ({ id: name, kind, contactId: null, userId: null, name, email: `${name}@x.test`, status, error, sentAt: null });
  it('says who got it when it went out', () => {
    assert.deepEqual(deliveryLine({ status: 'sent', recipients: [r('Mila', 'to', 'sent'), r('Vuk', 'cc', 'sent')] }, '5 Dec, 10:42'), { tone: 'sent', text: 'Minutes sent to Mila on 5 Dec, 10:42.' });
  });
  it('never says "sent" for a failed send: who it did not reach and why, then who got it', () => {
    assert.deepEqual(deliveryLine({ status: 'failed', recipients: [r('Mila', 'to', 'sent'), r('Jovan', 'to', 'failed', 'refused')] }, '5 Dec, 10:42'), {
      tone: 'failed',
      text: 'Not delivered to Jovan (refused). Sent to Mila on 5 Dec, 10:42.',
    });
    assert.deepEqual(deliveryLine({ status: 'failed', recipients: [r('Jovan', 'to', 'failed'), r('Vuk', 'cc', 'failed', 'mailbox full')] }, 'x'), { tone: 'failed', text: 'Not delivered to Jovan, Cc Vuk (mailbox full).' });
  });
  it('names who is still being sent to when someone else already failed (Bugbot on #267)', () => {
    assert.deepEqual(deliveryLine({ status: 'failed', recipients: [r('Jovan', 'to', 'failed', 'refused'), r('Ana', 'to', 'queued'), r('Vuk', 'cc', 'queued'), r('Mila', 'to', 'sent')] }, '5 Dec, 10:42'), {
      tone: 'failed',
      text: 'Not delivered to Jovan (refused). Still sending to Ana, Cc Vuk. Sent to Mila on 5 Dec, 10:42.',
    });
  });
  it('says it is still going out while queued', () => {
    assert.deepEqual(deliveryLine({ status: 'queued', recipients: [r('Mila', 'to', 'queued')] }, 'x'), { tone: 'queued', text: 'Sending the minutes to Mila.' });
  });
});
