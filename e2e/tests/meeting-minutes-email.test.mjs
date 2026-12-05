// External minutes sent by email (CD-133): a meeting is marked as held, the text for the customer
// (prefilled from the template) is rewritten and saves itself, the preview shows exactly who gets
// it (a contact without an email can't be picked), Send sends it, the tab says "Minutes sent to …",
// the customer's email (reply-to the sender) is in the dev outbox, the History tab has the send
// log, and the meeting can no longer be set back to planned or deleted.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, createReadyCompany, BASE_URL, click, eventually, newUserWithWorkspace, RUN, setValue, steps, useBrowser } from '../lib/harness.mjs';

describe('external minutes by email', () => {
  const browser = useBrowser();
  const step = steps(browser, 'meeting-minutes-email');
  let page;
  let me;
  let meeting;
  let jovan;
  const CUSTOMER = `jovan-${RUN}@customer.example.com`;
  const SUBJECT = `Minutes: Pilot review ${RUN}`;
  const BODY = 'Thank you for the meeting.\n- We start the **pilot** in November';

  step('sets up a meeting that took place, with a customer contact with and one without an email', async () => {
    page = await browser.person('erin');
    await newUserWithWorkspace(page, { label: 'mme-erin', name: 'Erin Sender', workspace: 'Minutes Email Co' });
    me = (await api(page, '/me')).user;
    const company = { id: await createReadyCompany(page, `Initech ${RUN}`) };
    const funnels = await api(page, '/crm/funnels');
    const deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Initech pilot', funnelId: funnels[0].id, companyId: company.id }) });
    jovan = await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Jovan Customer', companyId: company.id, email: CUSTOMER }) });
    const noMail = await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Nora Nomail', companyId: company.id }) });
    const start = Date.now() - 2 * 3_600_000;
    meeting = await api(page, '/crm/meetings', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Pilot review',
        type: 'visit',
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(start + 3_600_000).toISOString(),
        companyId: company.id,
        dealId: deal.id,
        externalContactIds: [jovan.id, noMail.id],
      }),
    });
  });

  step('explains that sending waits for the meeting to be held, then marks it as held', async () => {
    await page.goto(`${BASE_URL}/meetings/${meeting.id}?tab=external`, { waitUntil: 'networkidle0' });
    // No line above Subject (Aleksandar, 5 Dec): only the hint by Send minutes says why.
    await page.waitForFunction(() => document.querySelector('[data-testid=external-send-hint]')?.textContent === 'Mark the meeting as held to send the minutes.');
    assert.equal(await page.$('[data-testid=external-not-held]'), null);
    assert.equal(await page.$eval('[data-testid=external-send]', (el) => el.disabled), true, 'no sending before held');
    await click(page, '[data-testid=meeting-held]');
    await page.waitForSelector('[data-testid=meeting-undo-held]', { timeout: 10_000 });
    await page.waitForSelector('[data-testid=external-recipients]', { timeout: 10_000 });
  });

  step('the text starts from the template and saves itself after editing', async () => {
    // The template is filled in once the meeting is held (CD-211): the open tab reads it again.
    await page.waitForFunction(() => document.querySelector('[data-testid=external-subject]')?.value.startsWith('Minutes: '), { timeout: 10_000 });
    const subject = await page.$eval('[data-testid=external-subject]', (el) => el.value);
    assert.match(subject, /^Minutes: Pilot review, /);
    await page.waitForSelector('[data-testid=external-body-view]');
    assert.match(await page.$eval('[data-testid=external-body-view]', (el) => el.innerText), /Initech/);

    await setValue(page, '[data-testid=external-subject]', SUBJECT);
    await click(page, '[data-testid=external-body-view]');
    await page.waitForSelector('textarea[data-testid=external-body]');
    await setValue(page, 'textarea[data-testid=external-body]', BODY);
    await page.waitForFunction(() => document.querySelector('[data-testid=external-save-state]')?.textContent === 'Saved', { timeout: 10_000 });
    let last;
    const stored = await eventually(async () => {
      last = await api(page, `/crm/meetings/${meeting.id}/minutes/external`);
      return last.subject === SUBJECT && last.body === BODY && last;
    }).catch(() => null);
    assert.ok(stored, `the text was saved (stored: ${JSON.stringify({ subject: last?.subject, body: last?.body })})`);
    assert.equal(await page.$eval('[data-testid=external-subject]', (el) => el.value), SUBJECT, 'the editor keeps the text');

    // Copy from internal minutes sits on the field's label line and asks with the glass confirm before replacing the text.
    assert.ok(await page.$('.mp-field-head [data-testid=external-copy-internal]'), 'on the label line');
    await click(page, '[data-testid=external-copy-internal]');
    await page.waitForSelector('[data-testid=external-replace-confirm]');
    assert.equal(await page.$('[data-testid=confirm-dialog]'), null, 'not the old confirm');
    await click(page, '[data-testid=external-replace-confirm] [data-testid=gs-close]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=external-replace-confirm]'));
    assert.equal((await api(page, `/crm/meetings/${meeting.id}/minutes/external`)).body, BODY, 'Cancel keeps the text');
  });

  step('the preview shows the exact email; only people with an email can be picked', async () => {
    // To and Cc are recipient lists (CD-541): every chip gets the email, × takes it off, "+ Add" puts someone on.
    const chips = (id) => page.$$eval(`[data-testid=${id}]`, (els) => els.map((el) => el.innerText.trim()));
    const options = (id) => page.$$eval(`[data-testid=${id}]`, (els) => els.map((el) => [el.innerText.trim().split('\n')[0], el.disabled]));
    assert.deepEqual(await chips('external-to'), ['Jovan Customer'], 'To starts with the client people who have an email');
    assert.deepEqual(await chips('external-cc'), [], 'Cc starts empty');

    // × on Jovan: To is empty, so Send waits and says why.
    await click(page, '[data-testid=external-to-remove]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=external-to]'));
    await page.waitForFunction(() => document.querySelector('[data-testid=external-send-hint]')?.textContent === 'Add at least one person to To.');
    assert.equal(await page.$eval('[data-testid=external-send]', (el) => el.disabled), true, 'no sending with an empty To');

    // + Add in To: Jovan comes back; Nora has no email, so she says why and can't be picked.
    await click(page, '[data-testid=external-to-add]');
    await page.waitForSelector('[data-testid=external-to-option]');
    assert.deepEqual(await options('external-to-option'), [
      ['Jovan Customer', false],
      ['Nora Nomail, no email', true],
    ]);
    await click(page, '[data-testid=external-to-option]:not([disabled])');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=external-to]').length === 1);
    assert.deepEqual(await chips('external-to'), ['Jovan Customer'], 'added back');
    assert.equal(await page.$('[data-testid=external-send-hint]'), null, 'Send is ready again');

    // + Add in Cc offers the team on the meeting; × takes them off again.
    await click(page, '[data-testid=external-cc-add]');
    await page.waitForSelector('[data-testid=external-cc-option]');
    assert.deepEqual(await options('external-cc-option'), [['Erin Sender', false]]);
    await click(page, '[data-testid=external-cc-option]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=external-cc]').length === 1);
    assert.deepEqual(await chips('external-cc'), ['Erin Sender']);
    await click(page, '[data-testid=external-cc-remove]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=external-cc]'));
    // Erin goes back on Cc for the send: the toast, the card and External minutes all count To and Cc (review on #268).
    await click(page, '[data-testid=external-cc-add]');
    await page.waitForSelector('[data-testid=external-cc-option]');
    await click(page, '[data-testid=external-cc-option]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=external-cc]').length === 1);

    await click(page, '[data-testid=external-send]');
    await page.waitForSelector('[data-testid=preview-head]', { timeout: 10_000 });
    assert.equal(await page.$eval('[data-testid=preview-to]', (el) => el.textContent), `Jovan Customer <${CUSTOMER}>`);
    assert.equal(await page.$eval('[data-testid=preview-reply-to]', (el) => el.textContent), me.email);
    assert.match(await page.$eval('[data-testid=preview-from]', (el) => el.textContent), /^"Erin Sender" </);
    assert.equal(await page.$eval('[data-testid=preview-subject]', (el) => el.textContent), SUBJECT);
    assert.match(await page.$eval('[data-testid=preview-cc]', (el) => el.textContent), /^Erin Sender /, 'Erin copied');
    const html = await page.$eval('[data-testid=preview-body]', (el) => el.getAttribute('srcdoc'));
    assert.match(html, /<strong>pilot<\/strong>/);
  });

  step('sends: the tab says who got it, the customer has the email, the meeting stays held but can be deleted', async () => {
    await click(page, '[data-testid=preview-send]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=preview-head]'), { timeout: 10_000 });
    // Board C-Meeting: the toast, and the Send history tab with the new version.
    await page.waitForFunction(() => document.querySelector('.toast')?.innerText.includes('Minutes sent to 2 people, with the PDF.'), { timeout: 10_000 });
    await page.waitForFunction(() => new URL(location.href).searchParams.get('tab') === 'sends');
    await page.waitForSelector('[data-testid=send-card]', { timeout: 10_000 });

    const mail = await eventually(async () => (await api(page, `/dev/mail?to=${encodeURIComponent(CUSTOMER)}`)).find((m) => m.subject === SUBJECT), { timeout: 20_000 });
    assert.ok(mail, 'the customer got the email');
    assert.equal(mail.replyTo, me.email);
    assert.match(mail.text, /We start the pilot in November/);
    assert.match(mail.text, /Reply to this email to reach Erin Sender directly/);

    assert.ok(await eventually(async () => (await api(page, `/crm/meetings/${meeting.id}`)).externalDelivery === 'sent', { timeout: 20_000 }), 'delivered');
    assert.equal(await page.$('[data-testid=meeting-undo-held]'), null, 'no Undo held after sending');
    assert.ok(await page.$('[data-testid=meeting-menu]'), 'an owner can still delete it after sending (CD-518)');

    // Send history: the version, how many emails went out, who sent it in which language to how many, the PDF,
    // the people (names only), and the exact email. No per-person status and no Retry (decision of 28 Nov).
    assert.match(await page.$eval('[data-testid=send-card]', (el) => el.innerText), /Version 1/);
    await page.waitForFunction(() => document.querySelector('[data-testid=send-sent-count]')?.textContent === '2 emails sent', { timeout: 10_000 });
    assert.match(await page.$eval('[data-testid=send-by]', (el) => el.textContent), /^By Erin Sender, English, to 2 people$/);
    assert.match(await page.$eval('[data-testid=send-file]', (el) => el.textContent), /^Minutes Pilot review \d{4}-\d{2}-\d{2}\.pdf, \d+ KB$/);
    const names = await page.$$eval('[data-testid=send-recipient] .mp-recipient-name', (els) => els.map((el) => el.innerText.trim()));
    assert.deepEqual(names.sort(), ['Cc: Erin Sender', 'Jovan Customer'], 'the people it went to, by name');
    assert.ok(!(await page.$eval('.mp-recipients', (el) => el.innerText)).includes('@'), 'names only');
    assert.equal(await page.$('[data-testid=send-retry]'), null, 'no Retry');
    await click(page, '[data-testid=send-show-email]');
    const sentEmail = await page.$eval('[data-testid=send-email]', (el) => el.innerText);
    assert.ok(sentEmail.includes(SUBJECT), 'the exact subject');
    assert.ok(sentEmail.includes('We start the pilot in November'), 'the exact body');
  });

  step('a send the mail server took only partly shows how many emails went out, with no per-person status or Retry', async () => {
    // The dev mailer refuses addresses at the reserved .invalid domain.
    const company = (await api(page, `/crm/meetings/${meeting.id}`)).companyId;
    const bo = await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Bo Bounce', companyId: company, email: `bo-${RUN}@customer.invalid` }) });
    const current = await api(page, `/crm/meetings/${meeting.id}`);
    const externals = current.participants.filter((p) => p.kind === 'external').map((p) => p.contactId);
    await api(page, `/crm/meetings/${meeting.id}`, { method: 'PATCH', body: JSON.stringify({ externalContactIds: [...externals, bo.id] }) });
    const subject = `Second send ${RUN}`;
    await api(page, `/crm/meetings/${meeting.id}/minutes/send`, { method: 'POST', body: JSON.stringify({ subject, body: BODY, toContactIds: [jovan.id, bo.id], ccUserIds: [me.id] }) });
    assert.ok(await eventually(async () => (await api(page, `/crm/meetings/${meeting.id}`)).externalDelivery === 'failed', { timeout: 20_000 }), 'Bo was refused');

    await page.goto(`${BASE_URL}/meetings/${meeting.id}?tab=external`, { waitUntil: 'networkidle0' });
    // External minutes says how many people the last send reached, from the count alone.
    await page.waitForSelector('[data-testid=external-last-send]', { timeout: 10_000 });
    const line = await page.$eval('[data-testid=external-last-send]', (el) => el.innerText);
    assert.match(line, /^Minutes sent to 2 people on .+, with the PDF\./);
    assert.ok(!line.includes('Bo Bounce') && !/not delivered/i.test(line), 'no per-person delivery claim');
    assert.equal(await page.$('[data-testid=external-retry]'), null, 'no Retry on External minutes');

    await click(page, '[data-testid=tab-sends]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=send-card]').length === 2, { timeout: 10_000 });
    const first = await page.$('[data-testid=send-card]');
    assert.equal(await first.$eval('[data-testid=send-sent-count]', (el) => el.textContent), '2 emails sent');
    assert.equal(await first.$eval('[data-testid=send-by]', (el) => el.textContent), 'By Erin Sender, English, to 3 people');
    const people = await first.$$eval('[data-testid=send-recipient] .mp-recipient-name', (els) => els.map((el) => el.innerText.trim()));
    assert.deepEqual(people.sort(), ['Bo Bounce', 'Cc: Erin Sender', 'Jovan Customer'], 'the names it went to');
    const card = await first.evaluate((el) => el.innerText);
    assert.ok(!/\b(Failed|Queued|Not delivered|Retry)\b/.test(card) && !card.includes('refused'), 'no per-person status, reason or Retry');
    assert.equal(await page.$('[data-testid=send-retry]'), null, 'no Retry button');
    const older = (await page.$$('[data-testid=send-card]'))[1];
    assert.equal(await older.$eval('[data-testid=send-sent-count]', (el) => el.textContent), '2 emails sent');
  });

  step('at 360 px the send card head stacks: date and tags, the By line and the file at full width, then Download PDF', async () => {
    await page.setViewport({ width: 360, height: 780 });
    try {
      await page.goto(`${BASE_URL}/meetings/${meeting.id}?tab=sends`, { waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-testid=send-card] [data-testid=send-pdf]', { timeout: 10_000 });
      const box = await page.$eval('[data-testid=send-card]', (card) => {
        const r = (sel) => {
          const b = card.querySelector(sel).getBoundingClientRect();
          return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height };
        };
        return { head: r('.mp-send-head'), when: r('[data-testid=send-when]'), tags: r('.mp-send-title'), by: r('[data-testid=send-by]'), file: r('[data-testid=send-file]'), pdf: r('[data-testid=send-pdf]') };
      });
      const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      for (const k of ['when', 'tags', 'by', 'file']) assert.ok(!overlap(box.pdf, box[k]), `Download PDF doesn't sit on ${k}`);
      assert.ok(box.by.width > 200, `the By line has real width (${box.by.width}px)`);
      assert.ok(box.by.height < 60, `the By line isn't one word per line (${box.by.height}px tall)`);
      assert.ok(box.file.width > 200, `the file name has real width (${box.file.width}px)`);
      assert.ok(box.pdf.top >= box.file.bottom, 'Download PDF on its own row, under the file');
      for (const k of ['when', 'by', 'file', 'pdf']) assert.ok(box[k].left >= box.head.left && box[k].right <= box.head.right + 0.5, `${k} stays inside the card`);
      // Still pressable: the button is the element at its own centre.
      const hit = await page.$eval('[data-testid=send-card] [data-testid=send-pdf]', (el) => {
        const b = el.getBoundingClientRect();
        el.scrollIntoView({ block: 'center' });
        const c = el.getBoundingClientRect();
        return document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2) === el && b.width > 0;
      });
      assert.ok(hit, 'Download PDF can be pressed');
    } finally {
      await page.setViewport({ width: 1400, height: 1100 });
    }
  });

  step('made internal after the minutes went out, it keeps Send history but has no External minutes', async () => {
    await api(page, `/crm/meetings/${meeting.id}`, { method: 'PATCH', body: JSON.stringify({ companyId: null }) });
    await page.goto(`${BASE_URL}/meetings/${meeting.id}?tab=sends`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=tab-sends][aria-selected=true]', { timeout: 10_000 });
    assert.deepEqual(await page.$$eval('[role=tab]', (els) => els.map((el) => el.dataset.testid)), ['tab-details', 'tab-internal', 'tab-sends', 'tab-history']);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=send-card]').length === 2, { timeout: 10_000 });
  });
});
