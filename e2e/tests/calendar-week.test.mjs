// The Meetings week (CD-540, earlier CD-212/CD-221): dragging over empty slots opens the glass New
// meeting dialog at the time dragged over; a meeting's lower edge and the meeting itself are dragged
// right on the calendar; Add people offers the team and the meeting company's contacts, "New contact
// at …" and, alone in the workspace, "Invite a colleague"; picking an opportunity invites its primary
// contact; the meeting page's Edit moves the time (CD-541).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, chooseOption, click, eventually, newUserWithWorkspace, RUN, steps, useBrowser, waitForToastToClear, testPib, READY_IDENTITY } from '../lib/harness.mjs';

const TZ = 'Europe/Belgrade'; // new workspaces use it
const HOUR = 60; // px per hour of the week grid, which starts at 8:00 (board C-Meetings)
const FIRST = 8;
const DIALOG = '[data-testid=new-meeting]';

/** An ISO date `days` from today in the workspace time zone. */
function isoDay(days) {
  const d = new Date(Date.now() + days * 86_400_000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** "10:00" of an instant in the workspace time zone. */
const hm = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

describe('the Meetings week: making, moving and resizing meetings', () => {
  const browser = useBrowser();
  const step = steps(browser, 'calendar-week');
  let page;
  let alpha;
  let beta;
  let gamma;
  let gita;
  let gammaOne;
  let deal;
  let meetingId;
  const TITLE = `Quick plan ${RUN}`;
  // A weekday in the future (the week shows Monday to Friday), with no other meetings.
  const DAY = [10, 11, 12].map(isoDay).find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() % 6 !== 0);

  /** The screen point of a minute of the day in DAY's column. */
  const at = (minutes) =>
    page.evaluate(
      (day, minutes, hour, first) => {
        const r = document.querySelector(`.cal-col[data-day="${day}"]`).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + (minutes / 60 - first) * hour };
      },
      DAY,
      minutes,
      HOUR,
      FIRST,
    );
  /** Presses at a point, moves by (dx, dy) in small steps and lets go. */
  async function drag(from, dx, dy) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 5 });
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
    await page.mouse.up();
  }
  const centerOf = (selector) =>
    page.$eval(selector, (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  /** Add people → someone, by name. */
  async function addPerson(name) {
    await click(page, `${DIALOG} [data-testid=meeting-add-people]`);
    await page.waitForSelector('[data-testid=meeting-people-search]');
    await page.type('[data-testid=meeting-people-search]', name.split(' ')[0]);
    await click(page, `[data-testid=meeting-people-option]::-p-text(${name})`);
    await page.waitForFunction((name) => document.querySelector('[data-testid=meeting-participants]')?.innerText.includes(name), {}, name);
  }
  /** The dialog's company picker. */
  async function pickCompany(id) {
    await click(page, '[data-testid=meeting-company]');
    await click(page, `[data-testid=meeting-company-option][value="${id}"]`);
    await page.waitForFunction((id) => document.querySelector('[data-testid=meeting-company]')?.dataset.value === id, {}, id);
  }

  step('sets up three companies with contacts and opportunities', async () => {
    page = await browser.person('quinn');
    await newUserWithWorkspace(page, { label: 'quick', name: 'Quinn Quick', workspace: 'Quick Co' });
    alpha = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: `Quick Alpha ${RUN}`, hq: 'Novi Sad', ...READY_IDENTITY }) });
    beta = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: `Quick Beta ${RUN}` }) });
    gamma = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: `Quick Gamma ${RUN}`, ...READY_IDENTITY }) });
    // Alpha and Gamma take opportunities (CD-360): complete, with a qualified contact (owned by you by default).
    const qualified = { jobTitle: 'CEO', buyerRole: 'Decision maker' };
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Ana Alpha', companyId: alpha.id, ...qualified }) });
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Boris Beta', companyId: beta.id }) });
    gita = await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Gita Gamma', companyId: gamma.id, email: 'gita@gamma.example.com', ...qualified }) });
    const funnels = await api(page, '/crm/funnels');
    deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Alpha rollout', funnelId: funnels[0].id, companyId: alpha.id }) });
    // Gamma has two open deals: nothing is picked for you; the first has Gita as its primary contact.
    gammaOne = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Gamma one', funnelId: funnels[0].id, companyId: gamma.id, primaryContactId: gita.id }) });
    await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Gamma two', funnelId: funnels[0].id, companyId: gamma.id }) });
  });

  step('dragging over empty slots draws the meeting there, with New meeting next to it; the block and the times move together; it saves with a guest', async () => {
    await page.goto(`${BASE_URL}/calendar?date=${DAY}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector(`.cal-col[data-day="${DAY}"]`);
    // 10:00 to 11:30, in 15-minute steps; the block shows while dragging.
    const from = await at(10 * 60 + 2);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + HOUR, { steps: 5 });
    await page.mouse.move(from.x, from.y + 1.5 * HOUR - 2, { steps: 5 });
    await page.waitForSelector('[data-testid=cal-draft]');
    await page.mouse.up();
    // As in Google Calendar (Aleksandar, 5 Dec): the block stays on the grid and the sheet opens beside it, nothing dimmed.
    await page.waitForSelector(`${DIALOG}[data-variant=pop]`);
    // The sheet comes in at the window's corner, transparent, and takes its place on the next frame
    // (AnchoredSheet): read it once placed. A slow runner read the corner, which overlaps a Monday block (CD-575).
    await page.waitForFunction((sel) => document.querySelector(sel)?.style.opacity === '', {}, DIALOG);
    assert.equal(await page.$('.gs-scrim'), null, 'not a dialog over the page');
    const draftTime = () => page.$eval('[data-testid=cal-draft-time]', (el) => el.textContent);
    const times = () => page.$$eval('[data-testid=meeting-start], [data-testid=meeting-end]', (els) => els.map((el) => el.dataset.value).join('-'));
    assert.equal(await draftTime(), '10:00 to 11:30');
    assert.equal(await times(), '10:00-11:30');
    const side = await page.evaluate(() => {
      const a = document.querySelector('[data-testid=cal-draft]').getBoundingClientRect();
      const b = document.querySelector('[data-testid=new-meeting]').getBoundingClientRect();
      return b.left >= a.right || b.right <= a.left;
    });
    assert.ok(side, 'the sheet sits beside the block');

    // The block moved an hour later moves the times; its lower edge dragged makes it longer.
    await drag(await centerOf('[data-testid=cal-draft]'), 0, HOUR);
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-start]')?.dataset.value === '11:00');
    assert.equal(await times(), '11:00-12:30');
    await drag(await centerOf('[data-testid=cal-draft-resize]'), 0, HOUR / 2);
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-end]')?.dataset.value === '13:00');
    assert.equal(await draftTime(), '11:00 to 13:00');
    // A time typed in the sheet moves the block too (Aleksandar, 5 Dec): one click selects it, "1115" and Enter.
    await page.click('[data-testid=meeting-start]');
    await page.keyboard.type('1115');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=cal-draft-time]')?.textContent === '11:15 to 13:15');
    // Something that isn't a time goes back, and says how to type one.
    await page.click('[data-testid=meeting-end]');
    await page.keyboard.type('25:00');
    await page.keyboard.press('Tab');
    await page.waitForSelector('[data-testid=meeting-end-error]');
    assert.equal(await page.$eval('[data-testid=meeting-end-error]', (el) => el.textContent), 'Type a time like 09:30.');
    assert.equal(await draftTime(), '11:15 to 13:15');
    // A typed End before the Start isn't read as the next day (review on #266): it says so at once and Save waits.
    await page.click('[data-testid=meeting-end]');
    await page.keyboard.type('9');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-meeting]')?.innerText.includes('End must be after Start.'));
    assert.equal(await page.$eval('[data-testid=meeting-end]', (el) => el.dataset.value), '09:00');
    await click(page, '[data-testid=meeting-save]');
    assert.ok(await page.$(DIALOG), 'nothing saved: the sheet stays');
    assert.deepEqual(await api(page, `/crm/meetings?dealId=${deal.id}`).then((r) => r.meetings.map((m) => m.title)), [], 'nothing saved');
    // A start picked in the sheet moves the block (the length kept).
    await click(page, '[data-testid=meeting-start]');
    await click(page, '[data-testid=meeting-start-list] [data-time="10:00"]');
    await page.waitForFunction(() => document.querySelector('[data-testid=cal-draft-time]')?.textContent === '10:00 to 11:00'); // an end before the start isn't a length to keep: an hour
    await click(page, '[data-testid=meeting-end]');
    await click(page, '[data-testid=meeting-end-list] [data-time="11:30"]');
    await page.waitForFunction(() => document.querySelector('[data-testid=cal-draft-time]')?.textContent === '10:00 to 11:30');

    // The deal is required: saving without a company says so.
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-meeting]')?.innerText.includes('Pick the client company.'));
    await page.type('[data-testid=meeting-title]', TITLE);
    await pickCompany(alpha.id);
    await page.waitForFunction((id) => document.querySelector('[data-testid=meeting-deal]')?.dataset.value === id, {}, deal.id);
    assert.equal(await page.$eval('[data-testid=meeting-location]', (el) => el.value), 'Novi Sad', 'a visit is at the HQ');
    await addPerson('Ana Alpha');
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'), { timeout: 10_000 });
    const saved = await eventually(async () => (await api(page, `/crm/meetings?dealId=${deal.id}`)).meetings.find((m) => m.title === TITLE));
    assert.ok(saved, 'the meeting was saved');
    meetingId = saved.id;
    assert.equal(hm(saved.startsAt), '10:00');
    assert.equal(hm(saved.endsAt), '11:30');
    assert.equal(saved.type, 'visit');
    assert.equal(saved.location, 'Novi Sad');
    assert.deepEqual(
      saved.participants.map((p) => [p.kind, p.name]),
      [
        ['internal', 'Quinn Quick'],
        ['external', 'Ana Alpha'],
      ],
    );
    await page.waitForSelector(`.cal-col[data-day="${DAY}"] .cal-block[data-meeting-id="${meetingId}"]`);
    await waitForToastToClear(page).catch(() => {});
  });

  step('a meeting is resized by its lower edge and moved by dragging, right on the Calendar', async () => {
    const block = `.cal-block[data-meeting-id="${meetingId}"]`;
    // Lower edge an hour and a half down: 10:00–13:00.
    await drag(await centerOf(`${block} [data-testid=cal-resize]`), 0, 1.5 * HOUR);
    const resized = await eventually(async () => {
      const m = await api(page, `/crm/meetings/${meetingId}`);
      return hm(m.endsAt) === '13:00' && m;
    });
    assert.ok(resized, 'the new end was saved');
    assert.equal(hm(resized.startsAt), '10:00');
    // Moved an hour later, the length kept: 11:00–14:00.
    await page.waitForFunction((sel, h) => document.querySelector(sel)?.getBoundingClientRect().height > 2.5 * h, {}, block, HOUR);
    await drag(await centerOf(block), 0, HOUR);
    const moved = await eventually(async () => {
      const m = await api(page, `/crm/meetings/${meetingId}`);
      return hm(m.startsAt) === '11:00' && m;
    });
    assert.ok(moved, 'the new time was saved');
    assert.equal(hm(moved.endsAt), '14:00');
    // A click on the lower edge alone changes nothing and stays on the Calendar.
    await page.waitForFunction((sel) => !!document.querySelector(sel), {}, `${block} [data-testid=cal-resize]`);
    const edge = await centerOf(`${block} [data-testid=cal-resize]`);
    await page.mouse.click(edge.x, edge.y);
    assert.equal(new URL(page.url()).pathname, '/calendar');
    assert.equal(await page.$(DIALOG), null, 'no dialog either');
  });

  step('a late meeting dragged to the next column and below midnight lands on that column’s day, at 23:45', async () => {
    // Bugbot on #266: the column picks the day, so minutes past midnight must not move it a day more.
    const day = DAY;
    const startsAt = new Date(`${day}T21:30:00Z`).toISOString(); // 22:30 in Belgrade (winter)
    const late = await api(page, '/crm/meetings', { method: 'POST', body: JSON.stringify({ title: `Late call ${RUN}`, type: 'phone', startsAt, endsAt: new Date(Date.parse(startsAt) + 3_600_000).toISOString(), companyId: alpha.id, dealId: deal.id }) });
    await page.goto(`${BASE_URL}/calendar?date=${day}`, { waitUntil: 'networkidle0' });
    const block = `.cal-block[data-meeting-id="${late.id}"]`;
    await page.waitForSelector(block);
    // The next column, or the one before when this is the last.
    const target = await page.evaluate((day) => {
      const cols = [...document.querySelectorAll('.cal-col')];
      const i = cols.findIndex((c) => c.dataset.day === day);
      const j = i + 1 < cols.length ? i + 1 : i - 1;
      const a = cols[i].getBoundingClientRect();
      const b = cols[j].getBoundingClientRect();
      return { day: cols[j].dataset.day, dx: b.left - a.left };
    }, day);
    await drag(await centerOf(block), target.dx, 3 * HOUR);
    const moved = await eventually(async () => {
      const m = await api(page, `/crm/meetings/${late.id}`);
      return m.startsAt !== late.startsAt && m;
    });
    assert.ok(moved, 'the new time was saved');
    const on = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(moved.startsAt));
    assert.equal(on, target.day, 'the column under the pointer');
    assert.equal(hm(moved.startsAt), '23:45');
    await api(page, `/crm/meetings/${late.id}`, { method: 'DELETE' });
  });

  step('Add people offers the meeting company’s contacts, "New contact at …" and, alone in the workspace, "Invite a colleague"', async () => {
    await click(page, '[data-testid=cal-new]');
    await page.waitForSelector(DIALOG);
    await click(page, '[data-testid=meeting-add-people]');
    await page.waitForSelector('[data-testid=meeting-people-pop]');
    assert.match(await page.$eval('[data-testid=meeting-people-pop]', (el) => el.innerText), /Pick the company to add its people/);
    await page.waitForSelector('[data-testid=meeting-invite-colleague]');
    await page.keyboard.press('Escape');
    await pickCompany(alpha.id);
    await click(page, '[data-testid=meeting-add-people]');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-people-pop]')?.innerText.includes('Ana Alpha'));
    const listed = await page.$eval('[data-testid=meeting-people-pop]', (el) => el.innerText);
    assert.ok(!listed.includes('Boris Beta'), `another company's contact is not offered: ${listed}`);
    assert.match(listed, /New contact at Quick Alpha/);
    assert.match(listed, /Invite a colleague/);
    // A new contact at the company joins the meeting.
    await click(page, '[data-testid=meeting-new-contact-open]');
    await page.type('[data-testid=meeting-new-contact-name]', 'Nina New');
    await page.type('[data-testid=meeting-new-contact-email]', 'nina@alpha.example.com');
    await click(page, '[data-testid=meeting-new-contact-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-participants]')?.innerText.includes('Nina New'));
    await click(page, `${DIALOG} [data-testid=gs-close]`);
    // Something was picked: closing asks first.
    await click(page, '[data-testid=new-meeting-discard] [data-testid=gs-confirm]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'));
  });

  step('picking an opportunity invites its primary contact', async () => {
    await page.goto(`${BASE_URL}/meetings/new?companyId=${gamma.id}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector(DIALOG);
    assert.equal(await page.$eval('[data-testid=meeting-deal]', (el) => el.dataset.value), '', 'two open opportunities: none is picked');
    assert.ok(!(await page.$eval('[data-testid=meeting-participants]', (el) => el.innerText)).includes('Gita Gamma'));
    await chooseOption(page, '[data-testid=meeting-deal]', 'Gamma one');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-participants]')?.innerText.includes('Gita Gamma'));
  });

  step('"Invite a colleague" opens the invitation on Employees → Team (CD-521)', async () => {
    await click(page, '[data-testid=meeting-add-people]');
    await click(page, '[data-testid=meeting-invite-colleague]');
    await page.waitForFunction(() => location.pathname === '/team');
    await page.waitForFunction(() => document.body.innerText.includes('Invite a teammate'));
    assert.equal(await page.$(DIALOG), null, 'the dialog closed');
  });

  step('the meeting page (CD-541): Edit moves the time, the length kept; participants on the right', async () => {
    await page.goto(`${BASE_URL}/meetings/${meetingId}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=detail-when]');
    assert.match(await page.$eval('[data-testid=meeting-when]', (el) => el.textContent), /, 11:00 to 14:00, Novi Sad$/);
    assert.match(await page.$eval('[data-testid=meeting-people]', (el) => el.innerText), /Ana Alpha\s+Quick Alpha/);
    await click(page, '[data-testid=meeting-edit]');
    assert.equal(await page.$('[data-testid=meeting-details-form] input[type=time], [data-testid=meeting-details-form] input[type=date], [data-testid=meeting-details-form] select'), null, 'no native controls');
    // A time can be typed (Aleksandar, 5 Dec): "14.30" and Enter is 14:30, the length kept.
    await page.click('[data-testid=edit-start]'); // one click selects the time: typing replaces it
    await page.keyboard.type('14.30');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=edit-start]')?.dataset.value === '14:30');
    assert.equal(await page.$eval('[data-testid=edit-end]', (el) => el.dataset.value), '17:30');
    assert.equal(await page.$('[data-testid=edit-start-list]'), null, 'Enter closes the list');
    // Or picked from the list.
    await click(page, '[data-testid=edit-start]');
    await click(page, '[data-testid=edit-start-list] [data-time="15:00"]');
    await page.waitForFunction(() => document.querySelector('[data-testid=edit-end]')?.dataset.value === '18:00');
    // The end list only offers times after the start, each with the length.
    await click(page, '[data-testid=edit-end]');
    const first = await page.$eval('[data-testid=edit-end-list] [data-time]', (el) => el.innerText);
    assert.match(first, /^15:15\s*15 min/);
    await page.keyboard.press('Escape');
    // Something that isn't a time goes back to the time before, and says how to type one.
    await page.click('[data-testid=edit-end]');
    await page.keyboard.type('25:00');
    await page.keyboard.press('Tab');
    await page.waitForSelector('[data-testid=edit-end-error]');
    assert.equal(await page.$eval('[data-testid=edit-end-error]', (el) => el.textContent), 'Type a time like 09:30.');
    assert.equal(await page.$eval('[data-testid=edit-end]', (el) => el.value), '18:00');
    // A typed End before the Start isn't read as the next day (review on #266): it says so at once.
    await page.click('[data-testid=edit-end]');
    await page.keyboard.type('14');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-details-form] [data-testid=field-problem]')?.textContent === 'End must be after Start.');
    assert.equal(await page.$eval('[data-testid=edit-end]', (el) => el.dataset.value), '14:00');
    // Back to 18:00: the warning goes. (Tab first: a click selects the time only when it brings the focus.)
    await page.keyboard.press('Tab');
    await page.click('[data-testid=edit-end]');
    await page.keyboard.type('18');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('[data-testid=meeting-details-form] [data-testid=field-problem]'));
    await click(page, '[data-testid=meeting-edit-save]');
    const saved = await eventually(async () => {
      const m = await api(page, `/crm/meetings/${meetingId}`);
      return hm(m.startsAt) === '15:00' && m;
    });
    assert.ok(saved, 'the new start was saved');
    assert.equal(hm(saved.endsAt), '18:00', 'the length is kept');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => /15:00 to 18:00$/.test(document.querySelector('[data-testid=detail-when]')?.textContent ?? ''));
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
