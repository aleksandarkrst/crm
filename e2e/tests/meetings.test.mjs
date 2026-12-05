// Meetings (CD-130, the glass week of CD-540): creating a meeting from the week (the glass New meeting
// dialog), internal meetings and the Type filter, the week switcher, the Table view for links, the
// meeting page (edited in place, held, cancel, restore), the deal's timeline entries, a link's
// filters, "Show all" from a company, scheduling from the deal's Composer, and phones.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, chooseOption, click, createReadyCompany, eventually, newUserWithWorkspace, READY_IDENTITY, RUN, setValue, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';
import { addFilter, chips, chipText, clearFilters, closePopover, pickOption, setOp, typeText } from '../lib/filters.mjs';

const TZ = 'Europe/Belgrade'; // new workspaces use it
const PHONE = { width: 375, height: 812, isMobile: true, hasTouch: true };

/** An ISO date `days` from today in the workspace time zone. */
function isoDay(days) {
  const d = new Date(Date.now() + days * 86_400_000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

describe('meeting calendar', () => {
  const browser = useBrowser();
  const step = steps(browser, 'meetings');
  let page;
  let company;
  let contact;
  let deal;
  let meetingId;
  const COMPANY = `Acme Lighting ${RUN}`;
  // A weekday next week or the one after (the week shows Monday to Friday): in the future, with no other meetings.
  const DAY = [8, 9, 10].map(isoDay).find((d) => new Date(`${d}T12:00:00Z`).getUTCDay() % 6 !== 0);
  const statusOf = () => page.$eval('[data-testid=meeting-status]', (el) => el.innerText.trim());
  const dealMeetings = async () => (await api(page, `/crm/meetings?dealId=${deal.id}`)).meetings;
  /** The New meeting dialog's company: its glass picker, searched by name. */
  async function pickCompany(id, name) {
    await click(page, '[data-testid=meeting-company]');
    await page.waitForSelector('[data-testid=meeting-company-search]');
    await setValue(page, '[data-testid=meeting-company-search]', name);
    await click(page, `[data-testid=meeting-company-option][value="${id}"]`);
    await page.waitForFunction((id) => document.querySelector('[data-testid=meeting-company]')?.dataset.value === id, {}, id);
  }
  /** Start or End: its glass list of quarter hours. */
  async function pickTime(which, time) {
    await click(page, `[data-testid=meeting-${which}]`);
    await page.waitForSelector(`[data-testid=meeting-${which}-list] [data-time="${time}"]`);
    await click(page, `[data-testid=meeting-${which}-list] [data-time="${time}"]`);
    await page.waitForFunction((which, time) => document.querySelector(`[data-testid=meeting-${which}]`)?.dataset.value === time, {}, which, time);
  }
  /** The Date field's glass calendar (it opens on the current month). */
  async function pickDate(day) {
    await click(page, '[data-testid=meeting-date-open]');
    await page.waitForSelector('[data-testid=meeting-date-calendar]');
    for (let i = 0; i < 2 && !(await page.$(`[data-testid=meeting-date-calendar] [data-date="${day}"]`)); i++) await click(page, '[data-testid=meeting-date-calendar] [aria-label="Next month"]');
    await click(page, `[data-testid=meeting-date-calendar] [data-date="${day}"]`);
  }
  /** The deal's timeline, as its page shows it (the Activity tab, CD-536). */
  async function timelineHas(entry) {
    await page.goto(`${BASE_URL}/deals/${deal.id}`, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=tab-activity]');
    await page.waitForFunction((entry) => document.body.innerText.includes(entry), { timeout: 10_000 }, entry);
  }

  step('sets up a company with a contact and an opportunity', async () => {
    page = await browser.person('mia');
    await newUserWithWorkspace(page, { label: 'meetings', name: 'Mia Meetings', workspace: 'Meetings Co' });
    company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: COMPANY, hq: 'Belgrade, Knez Mihailova 1', ...READY_IDENTITY }) });
    contact = await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Petra Customer', companyId: company.id, email: 'petra@acme.example.com', jobTitle: 'Buyer', buyerRole: 'Decision maker' }) });
    const funnels = await api(page, '/crm/funnels');
    deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Acme showroom lights', funnelId: funnels[0].id, companyId: company.id, primaryContactId: contact.id }) });
  });

  step('creates a meeting by clicking 10:00 in the week: the block there and the glass New meeting sheet beside it (CD-540)', async () => {
    await page.goto(`${BASE_URL}/calendar?date=${DAY}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector(`.cal-col[data-day="${DAY}"]`);
    // 8:00 is the first row (60 px an hour): 10:00 is two hours down.
    assert.equal(await page.$eval('[data-testid=time-grid]', (el) => el.dataset.firstHour), '8');
    const at = await page.evaluate((day) => {
      const r = document.querySelector(`.cal-col[data-day="${day}"]`).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + 2 * 60 + 12 };
    }, DAY);
    // A click makes an hour from the half hour: a block there, and New meeting beside it at that time.
    await page.mouse.click(at.x, at.y);
    await page.waitForSelector('[data-testid=new-meeting][data-variant=pop]');
    assert.equal(await page.$eval(`.cal-col[data-day="${DAY}"] [data-testid=cal-draft-time]`, (el) => el.textContent), '10:00 to 11:00');
    assert.equal(new URL(page.url()).pathname, '/calendar', 'a dialog over the calendar, not a page');
    // dd.mm.yyyy and 24-hour times, picked from glass lists, never the browser's inputs.
    assert.equal(await page.$eval('[data-testid=meeting-date-open]', (el) => el.innerText.trim()), `${DAY.slice(8)}.${DAY.slice(5, 7)}.${DAY.slice(0, 4)}`);
    assert.equal(await page.$eval('[data-testid=meeting-start]', (el) => el.dataset.value), '10:00');
    assert.equal(await page.$eval('[data-testid=meeting-end]', (el) => el.dataset.value), '11:00', 'an hour by default');
    assert.equal(await page.$('[data-testid=new-meeting] select, [data-testid=new-meeting] input[type=date], [data-testid=new-meeting] input[type=time]'), null, 'no native controls');
    assert.equal(await page.$eval('[data-testid=new-meeting-kind] button[aria-pressed=true]', (el) => el.innerText.trim()), 'With a client');

    // Company is required (AC 6).
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-meeting]')?.innerText.includes('Pick the client company.'));

    await pickCompany(company.id, COMPANY);
    await page.waitForFunction((name) => document.querySelector('[data-testid=meeting-title]').value === `Meeting with ${name}`, {}, COMPANY);
    // The block shows the title as it is typed or filled in.
    await page.waitForFunction((name) => document.querySelector('[data-testid=cal-draft]')?.innerText.includes(`Meeting with ${name}`), {}, COMPANY);
    assert.equal(await page.$eval('[data-testid=meeting-deal]', (el) => el.dataset.value), deal.id, 'the company’s only open opportunity');
    assert.equal(await page.$eval('[data-testid=meeting-type]', (el) => el.dataset.value), 'visit');
    assert.equal(await page.$eval('[data-testid=meeting-location]', (el) => el.value), 'Belgrade, Knez Mihailova 1', 'a visit is at the HQ');
    // Picking the deal invites its primary contact (CD-221); this test wants a visit without one.
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-participants]')?.innerText.includes('Petra Customer'));
    await click(page, '[data-testid=meeting-participants] button[aria-label="Remove Petra Customer"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=meeting-participants]').innerText.includes('Petra Customer'));

    // B7: moving the start keeps the length; the end list says each length.
    await pickTime('end', '12:30');
    await pickTime('start', '12:00');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-end]').dataset.value === '14:30');
    await click(page, '[data-testid=meeting-end]');
    await page.waitForSelector('[data-testid=meeting-end-list] [data-time="13:00"]');
    assert.match(await page.$eval('[data-testid=meeting-end-list] [data-time="13:00"]', (el) => el.innerText), /1 h/);
    await click(page, '[data-testid=meeting-end-list] [data-time="13:00"]');
    await pickTime('start', '10:00');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-end]').dataset.value === '11:00');
    assert.deepEqual(await dealMeetings(), [], 'nothing saved yet');

    // A customer visit without anyone from the customer: a warning, then the second click saves.
    await click(page, '[data-testid=meeting-save]');
    await page.waitForSelector('[data-testid=meeting-no-external]');
    assert.equal(await page.$eval('[data-testid=meeting-save]', (el) => el.innerText.trim()), 'Save anyway');
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'), { timeout: 10_000 });
    assert.equal(new URL(page.url()).pathname, '/calendar', 'stays on the calendar');
    await page.waitForFunction(() => document.querySelector('.toast')?.innerText.includes('Meeting created'));
    const rows = await eventually(async () => {
      const list = await dealMeetings();
      return list.length === 1 && list;
    });
    assert.ok(rows, 'the meeting was saved');
    meetingId = rows[0].id;
    assert.equal(rows[0].title, `Meeting with ${COMPANY}`);
    assert.equal(rows[0].status, 'planned');
    // On the calendar at once, green: a meeting with a client.
    await page.waitForSelector(`.cal-col[data-day="${DAY}"] .cal-block[data-meeting-id="${meetingId}"][data-kind=client]`);
  });

  step('an internal meeting: the team alone, light blue, and the Type filter tells them apart', async () => {
    await click(page, '[data-testid=cal-new]');
    await page.waitForSelector('[data-testid=new-meeting]');
    await click(page, '[data-testid=new-meeting-kind-internal]');
    assert.equal(await page.$('[data-testid=meeting-company]'), null, 'no company or opportunity');
    await setValue(page, '[data-testid=meeting-title]', 'Weekly sales sync');
    await pickDate(DAY);
    await pickTime('start', '10:30');
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'), { timeout: 10_000 });
    const internal = await eventually(async () => (await api(page, `/crm/meetings?from=${DAY}T00:00:00Z&to=${DAY}T23:59:00Z`)).meetings.find((m) => m.title === 'Weekly sales sync'));
    assert.ok(internal, 'saved');
    assert.equal(internal.companyId, null);
    assert.equal(internal.dealId, null);
    const block = `.cal-block[data-meeting-id="${internal.id}"]`;
    await page.waitForSelector(`${block}[data-kind=internal]`);
    // Overlapping meetings sit side by side.
    const [a, b] = await page.$$eval([`.cal-block[data-meeting-id="${meetingId}"]`, block].join(','), (els) => els.map((el) => el.getBoundingClientRect().left));
    assert.notEqual(a, b, 'side by side');
    // Where, who: the location (or the kind without one) and the team on it.
    assert.match(await page.$eval(`${block} .cal-block-sub`, (el) => el.innerText), /^Our office, Mia$/);

    // Its page has no External minutes or Send history (CD-541): there is no client to send them to, and the API would refuse.
    // A second tab of the same person, so the calendar and its filters stay as they are.
    const other = await page.browserContext().newPage();
    try {
      await other.goto(`${BASE_URL}/meetings/${internal.id}?tab=external`, { waitUntil: 'networkidle0' });
      await other.waitForSelector('[data-testid=tab-details][aria-selected=true]', { timeout: 10_000 });
      assert.deepEqual(await other.$$eval('[role=tab]', (els) => els.map((el) => el.dataset.testid)), ['tab-details', 'tab-internal', 'tab-history']);
      assert.equal(await other.$('[data-testid=panel-external]'), null, 'no External minutes');
      assert.equal(await other.$('[data-testid=external-minutes]'), null, 'no External minutes card');
    } finally {
      await other.close();
    }

    await pickOption(page, 'kind', 'internal');
    await closePopover(page);
    await page.waitForFunction((id) => !document.querySelector(`.cal-block[data-meeting-id="${id}"]`), {}, meetingId);
    await page.waitForSelector(block);
    await pickOption(page, 'kind', 'internal');
    await pickOption(page, 'kind', 'client');
    await closePopover(page);
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, block);
    await page.waitForSelector(`.cal-block[data-meeting-id="${meetingId}"]`);
    await pickOption(page, 'kind', 'client');
    await closePopover(page);
    await page.waitForSelector(block);
    // Remove it again: the rest of the test counts this week's meetings.
    await api(page, `/crm/meetings/${internal.id}`, { method: 'DELETE' });
    await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 10_000 }, block);
  });

  step('the week switcher keeps the filters; This week is highlighted on the current week only', async () => {
    await page.goto(`${BASE_URL}/calendar`, { waitUntil: 'networkidle0' });
    assert.equal(await page.$eval('[data-testid=cal-today]', (el) => el.getAttribute('aria-pressed')), 'true');
    await pickOption(page, 'kind', 'client');
    await closePopover(page);
    for (let i = 0; i < 3 && !(await page.$(`.cal-block[data-meeting-id="${meetingId}"]`)); i++) {
      await click(page, '[data-testid=cal-next]');
      await page.waitForFunction(() => document.querySelector('[data-testid=cal-today]').getAttribute('aria-pressed') === 'false');
      await new Promise((r) => setTimeout(r, 400));
    }
    await page.waitForSelector(`.cal-block[data-meeting-id="${meetingId}"]`);
    assert.equal(await chipText(page, 'kind'), 'Type With a client', 'the filter stays while moving between weeks');
    await click(page, '[data-testid=cal-today]');
    await page.waitForFunction(() => !new URL(location.href).searchParams.has('date'));
    await clearFilters(page);
    // A week with no meetings: the empty grid and one line.
    await page.goto(`${BASE_URL}/calendar?date=${isoDay(-400)}`, { waitUntil: 'networkidle0' });
    assert.equal(await page.$eval('[data-testid=cal-empty]', (el) => el.innerText.trim()), 'No meetings this week.');
    assert.equal(await page.$$eval('.cal-col', (els) => els.length), 5, 'Monday to Friday');
  });

  step('opens the meeting from its block, and the Table view (for links) goes back to the week', async () => {
    await page.goto(`${BASE_URL}/calendar?date=${DAY}`, { waitUntil: 'networkidle0' });
    await click(page, `.cal-block[data-meeting-id="${meetingId}"]`);
    await page.waitForFunction((id) => location.pathname === `/meetings/${id}`, {}, meetingId);
    await page.goto(`${BASE_URL}/calendar?view=table&from=${isoDay(0)}&to=${isoDay(20)}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector(`[data-testid=meeting-table] tr[data-meeting-id="${meetingId}"]`);
    const row = await page.$eval(`tr[data-meeting-id="${meetingId}"]`, (el) => el.innerText);
    assert.match(row, /10:00/);
    assert.match(row, /Customer visit/);
    assert.match(row, /With a client/);
    assert.match(row, /Planned/);
    assert.match(row, /Missing/);
    assert.match(row, /Not sent/);
    await click(page, '[data-testid=cal-back]');
    await page.waitForFunction(() => !new URL(location.href).searchParams.has('view'));
    assert.equal(new URL(page.url()).searchParams.get('date'), isoDay(0));
    await page.waitForSelector('[data-testid=time-grid]');
  });

  step('the opportunity timeline says the meeting was scheduled', async () => {
    await timelineHas(`Meeting scheduled · Meeting with ${COMPANY}`);
  });

  step('opens the meeting page from the table: Details rows, Planned, not held before it starts (CD-541)', async () => {
    await page.goto(`${BASE_URL}/calendar?view=table&from=${isoDay(0)}&to=${isoDay(20)}`, { waitUntil: 'networkidle0' });
    await click(page, `tr[data-meeting-id="${meetingId}"] td:first-child`);
    await page.waitForFunction((id) => location.pathname === `/meetings/${id}`, {}, meetingId);
    await page.waitForSelector('[data-testid=meeting-page]');
    assert.equal(await page.$eval('[data-testid=record-name]', (el) => el.textContent), `Meeting with ${COMPANY}`);
    assert.equal(await statusOf(), 'Planned');
    assert.equal(await page.$eval('[data-testid=meeting-held]', (el) => el.disabled), true);
    assert.equal(await page.$eval('[data-testid=detail-type]', (el) => el.textContent), 'Customer visit, with a client');
    assert.equal(await page.$eval('[data-testid=detail-deal]', (el) => el.textContent), 'Acme showroom lights');
    assert.equal(await page.$eval('[data-testid=detail-organizer]', (el) => el.textContent), 'Mia Meetings (you)');
    assert.equal(await page.$eval('[data-testid=detail-when]', (el) => el.textContent), `${DAY.slice(8)}.${DAY.slice(5, 7)}.${DAY.slice(0, 4)}, 10:00 to 11:00`);
    // The company and the opportunity link from the meta line.
    assert.equal(await page.$eval('[data-testid=meeting-company-link]', (el) => el.getAttribute('href')), `/companies/${company.id}`);
    assert.equal(await page.$eval('[data-testid=meeting-deal-link]', (el) => el.getAttribute('href')), `/deals/${deal.id}`);
    // Participants on the right: the organizer.
    assert.match(await page.$eval('[data-testid=meeting-people]', (el) => el.innerText), /Mia Meetings\s+Organizer/);
  });

  /** Edit on the Details card, a change, Save. */
  async function editDetails(change) {
    await click(page, '[data-testid=meeting-edit]');
    await page.waitForSelector('[data-testid=meeting-details-form]');
    await change();
    await click(page, '[data-testid=meeting-edit-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=meeting-details-form]'), { timeout: 10_000 });
  }

  step('an address location links to Google Maps, a meeting link to joining it (CD-377)', async () => {
    const link = () => page.$eval('[data-testid=meeting-details] .cp-row a.cp-link[target=_blank]', (el) => ({ text: el.innerText.trim(), label: el.getAttribute('aria-label'), href: el.getAttribute('href') }));
    await editDetails(() => setValue(page, '[data-testid=edit-location]', 'Bulevar Mihajla Pupina 10, Beograd'));
    await page.waitForFunction(() => document.querySelector('[data-testid=detail-location]')?.textContent === 'Bulevar Mihajla Pupina 10, Beograd');
    assert.deepEqual(await link(), { text: 'Open in Maps', label: 'Show the location on a map', href: 'https://www.google.com/maps/search/?api=1&query=Bulevar%20Mihajla%20Pupina%2010%2C%20Beograd' });
    const join = 'https://teams.microsoft.com/l/meetup-join/abc';
    await editDetails(() => setValue(page, '[data-testid=edit-location]', join));
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-details] a[aria-label="Join the meeting"]'));
    assert.equal((await link()).href, join);
    await editDetails(() => setValue(page, '[data-testid=edit-location]', ''));
    await page.waitForFunction(() => document.querySelector('[data-testid=detail-location]')?.textContent === '-');
    assert.ok(await eventually(async () => (await api(page, `/crm/meetings/${meetingId}`)).location === null), 'the cleared location is saved');
    await editDetails(() => setValue(page, '[data-testid=edit-location]', 'Belgrade, Knez Mihailova 1'));
  });

  step('Edit changes the title; Cancel drops a change', async () => {
    await editDetails(() => setValue(page, '[data-testid=edit-title]', 'Showroom walkthrough'));
    assert.ok(await eventually(async () => (await api(page, `/crm/meetings/${meetingId}`)).title === 'Showroom walkthrough'), 'saved');
    await page.waitForFunction(() => document.querySelector('[data-testid=record-name]')?.textContent === 'Showroom walkthrough');
    await click(page, '[data-testid=meeting-edit]');
    await setValue(page, '[data-testid=edit-title]', 'Not this');
    await click(page, '[data-testid=meeting-edit-cancel]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=meeting-details-form]'));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('[data-testid=record-name]')?.textContent === 'Showroom walkthrough');
  });

  step('the tabs keep what was typed when switching (CD-541)', async () => {
    await click(page, '[data-testid=meeting-edit]');
    await setValue(page, '[data-testid=edit-title]', 'Typed, not saved');
    await click(page, '[data-testid=tab-internal]');
    await page.waitForSelector('[data-testid=internal-minutes]');
    await click(page, '[data-testid=tab-details]');
    assert.equal(await page.$eval('[data-testid=edit-title]', (el) => el.value), 'Typed, not saved');
    await click(page, '[data-testid=meeting-edit-cancel]');
  });

  step('marks it held once it has started; the opportunity timeline says so', async () => {
    const start = new Date(Date.now() - 3 * 3_600_000);
    const end = new Date(Date.now() - 2 * 3_600_000);
    await api(page, `/crm/meetings/${meetingId}`, { method: 'PATCH', body: JSON.stringify({ startsAt: start.toISOString(), endsAt: end.toISOString() }) });
    await page.goto(`${BASE_URL}/meetings/${meetingId}`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-held]')?.disabled === false);
    await click(page, '[data-testid=meeting-held]');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-status]')?.innerText.trim() === 'Held');
    assert.equal((await api(page, `/crm/meetings/${meetingId}`)).status, 'held');
    await timelineHas('Meeting held · Showroom walkthrough');
  });

  step('undo held, cancel with a reason, and restore', async () => {
    await page.goto(`${BASE_URL}/meetings/${meetingId}`, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=meeting-undo-held]');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-status]')?.innerText.trim() === 'Planned');
    await waitForToastToClear(page).catch(() => {});
    await click(page, '[data-testid=meeting-cancel]');
    await page.waitForSelector('[data-testid=cancel-reason]');
    await setValue(page, '[data-testid=cancel-reason]', 'Customer moved it');
    await click(page, '[data-testid=cancel-confirm]');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-status]')?.innerText.trim() === 'Cancelled');
    assert.match(await page.$eval('[data-testid=meeting-cancelled]', (el) => el.innerText), /Customer moved it/);
    assert.equal(await page.$('[data-testid=meeting-edit]'), null, 'a cancelled meeting is read-only');
    await waitForToastToClear(page).catch(() => {});
    await click(page, '[data-testid=meeting-restore]');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-status]')?.innerText.trim() === 'Planned');
    assert.equal((await api(page, `/crm/meetings/${meetingId}`)).status, 'planned');
    await timelineHas('Meeting cancelled · Showroom walkthrough');
  });

  step("a link's filters go into the filter row, which combines with AND and is remembered", async () => {
    const from = isoDay(-30);
    const to = isoDay(30);
    const row = `[data-testid=meeting-table] tr[data-meeting-id="${meetingId}"]`;
    await page.goto(`${BASE_URL}/calendar?view=table&from=${from}&to=${to}&deal=${deal.id}&type=visit`, { waitUntil: 'networkidle0' });
    await page.waitForSelector(row);
    assert.match(await page.$eval('[data-testid=chip-deal]', (el) => el.innerText), /Acme showroom lights/);
    // The link's type is the Meeting type chip, after People and Type (CD-540), and leaves the URL; the deal stays a URL chip.
    assert.equal(await chipText(page, 'type'), 'Meeting type Visit');
    await page.waitForFunction(() => !new URL(location.href).searchParams.has('type'));
    assert.deepEqual(await chips(page), ['owner', 'kind', 'type']);

    // Only online meetings: ours (a visit) is gone; both types: it is back.
    await pickOption(page, 'type', 'visit');
    await pickOption(page, 'type', 'online');
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, row);
    await pickOption(page, 'type', 'visit');
    await closePopover(page);
    assert.equal(await chipText(page, 'type'), 'Meeting type Visit, Online');
    await page.waitForSelector(row);

    // An added Title chip on top: "contains" keeps it, "is empty" leaves it out; Remove filter.
    await addFilter(page, 'title');
    await typeText(page, 'title', 'showroom');
    await page.waitForSelector(row);
    await setOp(page, 'title', 'isempty');
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, row);
    await click(page, '[data-testid="filter-pop-title"] [data-testid=filter-remove]');
    await page.waitForSelector(row);

    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector(row);
    assert.equal(await chipText(page, 'type'), 'Meeting type Visit, Online', 'remembered');
    const d = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
    assert.equal(await page.$eval('[data-testid=cal-range-open]', (el) => el.innerText.trim()), `${d(from)} – ${d(to)}`);

    // Back to the week keeps the filters, on the table's first day.
    await click(page, '[data-testid=cal-back]');
    await page.waitForFunction(() => !new URL(location.href).searchParams.has('view'));
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get('deal'), deal.id);
    assert.equal(params.get('date'), from);
    assert.equal(await chipText(page, 'type'), 'Meeting type Visit, Online');

    await click(page, '[data-testid=chip-deal] button');
    await page.waitForFunction(() => !new URL(location.href).searchParams.has('deal'));
    // The URL changes first; the chip goes with the next render.
    await page.waitForFunction(() => !document.querySelector('[data-testid=chip-deal]'), { timeout: 5_000 });
    await clearFilters(page);
  });

  step('"Show all" on the company opens the table filtered to it', async () => {
    await page.goto(`${BASE_URL}/companies/${company.id}`, { waitUntil: 'networkidle0' });
    // The company page has tabs (CD-534): the link is in the Meetings tab's header.
    await click(page, '[data-testid=tab-meetings]');
    await page.waitForSelector('[data-testid=company-meetings]');
    await click(page, '[data-testid=meetings-show-all]');
    await page.waitForFunction(() => location.pathname === '/calendar');
    assert.equal(new URL(page.url()).searchParams.get('view'), 'table');
    await page.waitForSelector(`[data-testid=meeting-table] tr[data-meeting-id="${meetingId}"]`);
    // The link's company is a Company chip of the row, after People and Type (any).
    assert.deepEqual(await chips(page), ['owner', 'kind', 'company.company']);
    assert.match(await chipText(page, 'company.company'), /^Company /);
    assert.equal(await chipText(page, 'kind'), 'Type Any');
  });

  // The Pipeline's cards (CD-535) have no "Not scheduled" tag; the "No next step" filter finds them.
  step('without a planned meeting to come, the opportunity has no next step', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await addFilter(page, 'noNextStep');
    await pickOption(page, 'noNextStep', 'yes');
    await closePopover(page);
    await page.waitForSelector(`[data-testid=pipeline-card][href="/deals/${deal.id}"]`);
  });

  step("the opportunity's Schedule a meeting opens the New meeting dialog with it picked", async () => {
    await page.goto(`${BASE_URL}/deals/${deal.id}`, { waitUntil: 'networkidle0' });
    // The Meetings tab (CD-536): its meetings, and Schedule a meeting with this opportunity selected.
    await click(page, '[data-testid=tab-meetings]');
    await page.waitForSelector(`[data-testid=opportunity-meeting][href="/meetings/${meetingId}"]`);
    await click(page, '[data-testid=opportunity-schedule]');
    // The glass New meeting dialog over the opportunity (CD-540).
    await page.waitForSelector('[data-testid=new-meeting]');
    assert.equal(new URL(page.url()).pathname, `/deals/${deal.id}`, 'over the opportunity, not a page');
    assert.equal(await page.$eval('[data-testid=meeting-deal]', (el) => el.dataset.value), deal.id);
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-participants]')?.innerText.includes('Petra Customer'));
    await pickDate(isoDay(3));
    await page.click('[data-testid=meeting-start]');
    await page.keyboard.type('14:00');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=meeting-start]')?.dataset.value === '14:00');
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'), { timeout: 10_000 });
    const created = await eventually(async () => (await dealMeetings()).find((m) => m.id !== meetingId));
    assert.ok(created, 'a second meeting on the opportunity');
    assert.equal(created.participants.filter((p) => p.kind === 'external').map((p) => p.contactId).join(), contact.id);
    // Save goes back to the opportunity, where the Meetings tab lists it.
    await page.goto(`${BASE_URL}/deals/${deal.id}`, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=tab-meetings]');
    await page.waitForSelector(`[data-testid=opportunity-meeting][href="/meetings/${created.id}"]`, { timeout: 10_000 });
    // A second "Meeting scheduled" in the activity.
    await click(page, '[data-testid=tab-activity]');
    await page.waitForFunction(() => document.body.innerText.split('Meeting scheduled · ').length > 2, { timeout: 10_000 });
  });

  step('an opportunity with a planned meeting to come has a next step', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    assert.match(await chipText(page, 'noNextStep'), /No next step/);
    await page.waitForFunction((id) => !document.querySelector(`[data-testid=pipeline-card][href="/deals/${id}"]`), { timeout: 10_000 }, deal.id);
  });

  step('a meeting needs an opportunity: a company without one gets "New opportunity", which is picked after creating it', async () => {
    // Only an opportunity or a client takes an opportunity (CD-360): a complete company without one yet.
    const other = { id: await createReadyCompany(page, `Nodeal Works ${RUN}`) };
    const start = new Date(Math.ceil((Date.now() + 9 * 86_400_000) / 3_600_000) * 3_600_000).toISOString();
    // A ?new=1 link (a record's "New meeting") opens the dialog prefilled.
    const openNew = async () => {
      await page.goto(`${BASE_URL}/calendar?new=1&companyId=${other.id}&type=online&start=${encodeURIComponent(start)}`, { waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-testid=new-meeting]');
      await page.waitForFunction(() => !new URL(location.href).searchParams.has('new'));
    };
    await openNew();
    assert.equal(await page.$eval('[data-testid=meeting-company]', (el) => el.dataset.value), other.id);
    assert.equal(await page.$eval('[data-testid=meeting-type]', (el) => el.dataset.value), 'online');
    assert.match(await page.$eval('[data-testid=meeting-no-deals]', (el) => el.innerText), /No opportunities yet/);
    // Saving is blocked until there is a deal.
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-meeting]')?.innerText.includes('Add an opportunity first.'));
    assert.deepEqual((await api(page, `/crm/meetings?companyId=${other.id}`)).meetings, []);

    // "New opportunity": the New opportunity dialog for this company, above the meeting; creating stays here and picks it.
    await click(page, '[data-testid=meeting-new-deal]');
    await page.waitForSelector('[data-testid=new-deal-create]');
    assert.equal(await page.$eval('[data-testid=new-deal-company]', (el) => el.value), other.id);
    assert.equal(await page.$eval('[data-testid=new-deal-company]', (el) => el.disabled), true);
    await click(page, '[data-testid=new-deal-sale-capital]');
    await click(page, '[data-testid=new-deal-create]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-deal-create]'), { timeout: 10_000 });
    const made = await eventually(async () => (await api(page, '/crm/deals')).find((r) => r.deal.companyId === other.id)?.deal);
    assert.ok(made, 'the opportunity was created');
    await page.waitForFunction((id) => document.querySelector('[data-testid=meeting-deal]')?.dataset.value === id, { timeout: 10_000 }, made.id);
    assert.ok(await page.$('[data-testid=new-meeting]'), 'stays on the meeting');
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'), { timeout: 10_000 });
    const saved = await eventually(async () => (await api(page, `/crm/meetings?companyId=${other.id}`)).meetings[0]);
    assert.equal(saved.dealId, made.id);
    await waitForToastToClear(page).catch(() => {});

    // With two open deals nothing is picked for you: saving asks for one.
    const funnels = await api(page, '/crm/funnels');
    const second = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Nodeal second opportunity', funnelId: funnels[0].id, companyId: other.id }) });
    await openNew();
    assert.equal(await page.$eval('[data-testid=meeting-deal]', (el) => el.dataset.value), '');
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-meeting]')?.innerText.includes('Pick the opportunity this meeting is for.'));
    await chooseOption(page, '[data-testid=meeting-deal]', 'Nodeal second opportunity');
    await click(page, '[data-testid=meeting-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'), { timeout: 10_000 });
    assert.ok(await eventually(async () => (await api(page, `/crm/meetings?dealId=${second.id}`)).meetings.length === 1), 'saved on the picked opportunity');
  });

  step('Escape closes an open list in the dialog, not the dialog; with something typed it asks first', async () => {
    await page.goto(`${BASE_URL}/calendar`, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=cal-new]');
    await page.waitForSelector('[data-testid=new-meeting]');
    for (const open of ['[data-testid=meeting-company]', '[data-testid=meeting-start]', '[data-testid=meeting-date-open]', '[data-testid=meeting-add-people]']) {
      await click(page, open);
      await page.waitForSelector('.popover');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.popover'));
      assert.ok(await page.$('[data-testid=new-meeting]'), `Escape in ${open} left the dialog open`);
    }
    await setValue(page, '[data-testid=meeting-title]', 'Half typed');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid=new-meeting-discard]');
    await click(page, '[data-testid=new-meeting-discard] [data-testid=gs-confirm]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'));

    // The sheet beside a slot's block: the same, a pick from a list doesn't close it, and Escape
    // with nothing typed takes the block away; a press on the grid with something typed asks first.
    await page.goto(`${BASE_URL}/calendar?date=${DAY}`, { waitUntil: 'networkidle0' });
    const slot = (hour) =>
      page.evaluate(
        (day, hour) => {
          const r = document.querySelector(`.cal-col[data-day="${day}"]`).getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + (hour - 8) * 60 + 12 };
        },
        DAY,
        hour,
      );
    let p = await slot(16);
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('[data-testid=new-meeting][data-variant=pop]');
    await chooseOption(page, '[data-testid=meeting-type]', 'Online meeting');
    await click(page, '[data-testid=meeting-company]');
    await page.waitForSelector('.popover');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.popover'));
    assert.ok(await page.$('[data-testid=new-meeting]'), 'the sheet stays after a pick and an Escape in a list');
    assert.equal(await page.$('[data-testid=new-meeting-discard]'), null, 'nothing asked');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]') && !document.querySelector('[data-testid=cal-draft]'));
    p = await slot(16);
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('[data-testid=new-meeting][data-variant=pop]');
    await setValue(page, '[data-testid=meeting-title]', 'Half typed');
    p = await slot(9);
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('[data-testid=new-meeting-discard]');
    await click(page, '[data-testid=new-meeting-discard] [data-testid=gs-confirm]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]') && !document.querySelector('[data-testid=cal-draft]'));
  });

  step('on a phone: the week as a list of days, the dialog fits, nothing scrolls sideways', async () => {
    await page.setViewport(PHONE);
    const sideways = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
    // The meeting was moved to a few hours ago (held, above): its week.
    const on = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date((await api(page, `/crm/meetings/${meetingId}`)).startsAt));
    await page.goto(`${BASE_URL}/calendar?date=${on}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=day-list]');
    await page.waitForSelector(`[data-testid=day-list] [data-meeting-id="${meetingId}"]`);
    assert.ok((await sideways()) <= 0, `/calendar scrolls sideways by ${await sideways()}px`);
    for (const path of [`/calendar?view=table&from=${isoDay(-30)}&to=${isoDay(30)}`, `/meetings/${meetingId}`]) {
      await page.goto(BASE_URL + path, { waitUntil: 'networkidle0' });
      await page.waitForSelector('.crm-topbar');
      assert.ok((await sideways()) <= 0, `${path} scrolls sideways by ${await sideways()}px`);
    }
    // An old /meetings/new link opens the dialog over the calendar.
    await page.goto(`${BASE_URL}/meetings/new?companyId=${company.id}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=new-meeting]');
    assert.equal(new URL(page.url()).pathname, '/calendar');
    assert.equal(await page.$eval('[data-testid=meeting-company]', (el) => el.dataset.value), company.id);
    assert.ok((await sideways()) <= 0, `the New meeting dialog scrolls sideways by ${await sideways()}px`);
    await click(page, '[data-testid=new-meeting] [data-testid=gs-close]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-meeting]'));
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
