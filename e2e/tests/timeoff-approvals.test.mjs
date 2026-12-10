// Time off → Approvals in the teal glass shell (CD-577): the Status chip (Pending to Any), the one table of
// requests and sick leave with its plain ⋯ per row, Details with Reject and Approve, Approve without a dialog
// (a sick leave gets the workspace's "Sick leave" type), Reject for a request and a sick leave, Edit and
// Cancel sick leave, Shorten leave, the sick leave CSV, a member's sick leave note read by their manager in Details
// (CD-587), 900 to 1040 px and 375 px without sideways scroll. Request for an
// employee is hidden (Aleksandar, 8 Dec): its steps are skipped and wait for it to come back.
// `E2E_BASE_URL=http://localhost:5332 node --test tests/timeoff-approvals.test.mjs` against a stack with
// RATE_LIMIT_ENABLED=false whose API has the v1.0.6 backend (CD-584: the rejected state and the default type).
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, clickButton, disabledAsShown, email, finishOnboarding, newUserWithWorkspace, setValue, signIn, steps, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (s, n) => iso(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
const dmy = (s) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "9 to 11 Mar 2027", "30 Mar to 1 Apr 2027", "29 Dec 2026 to 2 Jan 2027": the page's dates (store/timeOffRows.ts rangeLabel). */
const dayOf = (s) => `${Number(s.slice(8))} ${MONTHS[Number(s.slice(5, 7)) - 1]}`;
const range = (a, b) => (a.slice(0, 4) !== b.slice(0, 4) ? `${dayOf(a)} ${a.slice(0, 4)} to ${dayOf(b)} ${b.slice(0, 4)}` : a.slice(5, 7) !== b.slice(5, 7) ? `${dayOf(a)} to ${dayOf(b)} ${b.slice(0, 4)}` : `${Number(a.slice(8))} to ${dayOf(b)} ${b.slice(0, 4)}`);
/** A Tuesday to Thursday in March of next year (no Serbian public holiday falls in March), `week` weeks in. */
function aheadWeek(week) {
  const d = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 2, 2 + 7 * week));
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
  return { from: iso(d), to: addDays(iso(d), 2) };
}
/** A Monday and Tuesday `weeks` weeks ago. */
function pastDays(weeks) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 7 * weeks);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() - 1);
  return { from: iso(d), to: addDays(iso(d), 1) };
}
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
const row = (id) => `[data-testid=requests-row][data-id="${id}"]`;
const rowsOf = (page) => page.$$eval('[data-testid=requests-row]', (els) => els.map((el) => ({ id: el.dataset.id, kind: el.dataset.kind, status: el.dataset.status, text: el.innerText.replace(/\s+/g, ' ').trim() })));
/** The open ⋯ menu: each item's words and whether it is red, with "|" for a divider. */
const menuItems = (page) => page.$$eval('.gs-menu [role=menuitem], .gs-menu [role=separator]', (els) => els.map((el) => (el.getAttribute('role') === 'separator' ? '|' : el.textContent + (el.classList.contains('red') ? ' (red)' : ''))));
async function openMenu(page, id) {
  await click(page, `${row(id)} [data-testid=request-menu]`);
  await page.waitForSelector('.gs-menu [role=menuitem]');
}
async function closeMenu(page) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.gs-menu [role=menuitem]'));
}
async function pickStatus(page, value) {
  await click(page, '[data-testid=filter-chip-status]');
  await click(page, `[data-testid=filter-pop-status] [data-testid=filter-option][data-value=${value}]`);
  await page.waitForFunction((v) => !document.querySelector('[data-testid=filter-pop-status]') && [...document.querySelectorAll('[data-testid=requests-row]')].every((r) => v === 'any' || r.dataset.status === v), {}, value);
}
const toast = (page, text) => page.waitForFunction((t) => document.querySelector('.toast')?.textContent.includes(t), {}, text);

describe('time off: approvals', () => {
  const browser = useBrowser();
  const step = steps(browser, 'timeoff-approvals');
  let admin, manager;
  const people = {};
  const ids = {};
  const vacation = aheadWeek(0);
  const forLuka = aheadWeek(2);
  const sickA = pastDays(5);
  const sickB = pastDays(3);

  /** Invites `label`, who joins and finishes onboarding; returns their page and employee id. */
  async function join(label, name) {
    const { token } = await api(admin, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(label), role: 'member' }) });
    const page = await browser.person(label);
    await page.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(page, email(label), name);
    await clickButton(page, 'Accept and join');
    await finishOnboarding(page, name);
    return { page, id: (await api(page, '/people/access')).employeeId, name };
  }

  step('sets up a Serbian workspace: an Admin, a manager with two reports, their requests and sick leave', async () => {
    admin = await browser.person('to-ap-admin');
    await newUserWithWorkspace(admin, { label: 'to-ap-admin', name: 'Jelena Petrović', workspace: 'Teal Approvals Co' });
    await api(admin, '/workspace', { method: 'PATCH', body: JSON.stringify({ country: 'RS' }) });
    const me = (await api(admin, '/people/access')).employeeId;
    people.dragan = await join('to-ap-dragan', 'Dragan Popović');
    people.ana = await join('to-ap-ana', 'Ana Marković');
    people.luka = await join('to-ap-luka', 'Luka Đurić');
    manager = people.dragan.page;
    for (const [id, managerId] of [
      [me, null],
      [people.dragan.id, me],
      [people.ana.id, people.dragan.id],
      [people.luka.id, people.dragan.id],
    ])
      await api(admin, `/people/employees/${id}`, { method: 'PATCH', body: JSON.stringify({ managerId, employmentStartDate: '2024-03-01' }) });
    // Dragan's own request goes to the Admin (his manager); Ana's and Luka's go to Dragan, so they aren't the Admin's to decide (GET /timeoff/approvals).
    ids.vacation = (await api(manager, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ type: 'vacation', startDate: vacation.from, endDate: vacation.to, note: 'Family trip' }) })).id;
    ids.sickA = (await api(people.luka.page, '/timeoff/sick-leave', { method: 'POST', body: JSON.stringify({ startDate: sickA.from, endDate: sickA.to }) })).id;
    ids.sickB = (await api(people.luka.page, '/timeoff/sick-leave', { method: 'POST', body: JSON.stringify({ startDate: sickB.from, endDate: sickB.to }) })).id;
    // Ana's request goes to Dragan; the Admin may still decide it (8 Dec).
    ids.anaPending = (await api(people.ana.page, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ type: 'vacation', startDate: aheadWeek(4).from, endDate: aheadWeek(4).to }) })).id;
    // Ana's leave that has started and isn't over (Shorten leave), recorded by the Admin.
    const today = iso(new Date());
    ids.started = (await api(admin, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ type: 'vacation', employeeId: people.ana.id, startDate: today, endDate: addDays(today, 14), record: { reason: 'Agreed by phone', decision: false } }) })).id;
    ids.startedRange = { from: today, to: addDays(today, 14) };
  });

  step('Approvals is in the teal shell: lit with its count, the Status chip on Pending, Export and Request for an employee on the right', async () => {
    await admin.goto(BASE_URL + '/timeoff/approvals', { waitUntil: 'networkidle0' });
    await admin.waitForSelector('[data-testid=requests-row]');
    assert.ok(await admin.evaluate(() => document.body.classList.contains('to-mod')), 'the body is teal');
    assert.equal(await admin.$eval('.gs-topbar h1', (el) => el.textContent), 'Approvals');
    assert.equal(await admin.$eval('[data-testid=timeoff-sidebar] .gs-nav-row.on .label', (el) => el.textContent), 'Approvals');
    // The sidebar shows the API's count (CD-584 adds pending sick leave to it).
    ids.count = (await api(admin, '/timeoff/approvals/count')).pending;
    assert.equal(await admin.$eval('[data-testid=timeoff-sidebar] .gs-nav-row.on [data-testid=nav-badge]', (el) => el.textContent), String(ids.count));
    assert.match(await admin.$eval('[data-testid=filter-chip-status]', (el) => el.innerText.replace(/\s+/g, ' ')), /Status Pending/);
    assert.ok(await admin.$('[data-testid=sick-csv]'), 'Export sick leave CSV');
    // Request for an employee is hidden (Aleksandar, 8 Dec): the chip and Export are the row.
    assert.equal(await admin.$('[data-testid=request-record-new]'), null, 'Request for an employee is hidden');
    for (const id of ['sick-report', 'requests-status', 'request-approve', 'request-details-panel']) assert.equal(await admin.$(`[data-testid=${id}]`), null, `no ${id} on the page`);
    assert.deepEqual(await admin.$$eval('[data-testid=requests-table] th', (els) => els.map((el) => el.textContent)), ['Employee', 'Request type', 'Dates', 'Working days', 'Status', 'Actions']);
    const rows = await rowsOf(admin);
    assert.ok(rows.every((r) => r.status === 'pending'), JSON.stringify(rows));
    assert.deepEqual(rows.map((r) => r.id).sort(), [ids.vacation, ids.anaPending, ids.sickA, ids.sickB].sort());
    // The sidebar's count and the Pending rows agree: it counts reported sick leave too (CD-584, 8 Dec).
    assert.equal(ids.count, rows.length, `count ${ids.count} vs ${rows.length} Pending rows`);
    const sick = rows.find((r) => r.id === ids.sickA);
    assert.equal(sick.kind, 'sick');
    assert.match(sick.text, /^Luka Đurić Sick leave /);
    assert.doesNotMatch(await admin.$eval('[data-testid=requests-page]', (el) => el.innerText), /·/, 'no middle dot');
    // Rows have no buttons, only the plain ⋯, with no background until hovered.
    assert.deepEqual(await admin.$$eval('[data-testid=requests-row] button', (els) => [...new Set(els.map((el) => el.dataset.testid))]), ['request-menu']);
    assert.equal(await admin.$eval('[data-testid=request-menu]', (el) => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  });

  step('the Status chip offers Pending, Withdrawn, Approved, Rejected, Cancelled and Any, without counts; Any shows every row', async () => {
    await click(admin, '[data-testid=filter-chip-status]');
    await admin.waitForSelector('[data-testid=filter-pop-status]');
    assert.deepEqual(await admin.$$eval('[data-testid=filter-pop-status] [data-testid=filter-option]', (els) => els.map((el) => el.textContent.trim())), ['Pending', 'Withdrawn', 'Approved', 'Rejected', 'Cancelled', 'Any']);
    await click(admin, '[data-testid=filter-pop-status] [data-testid=filter-option][data-value=withdrawn]');
    await admin.waitForSelector('[data-testid=requests-empty]');
    assert.equal(await admin.$eval('[data-testid=requests-empty]', (el) => el.textContent), 'No requests with this status.');
    await pickStatus(admin, 'any');
    assert.equal((await rowsOf(admin)).length, 5);
    await pickStatus(admin, 'pending');
  });

  step("a pending request's ⋯: Details, Approve, a red Reject; Details shows the note and Reject and Approve; Approve approves it at once", async () => {
    await openMenu(admin, ids.vacation);
    assert.deepEqual(await menuItems(admin), ['Details', 'Approve', 'Reject (red)']);
    await click(admin, '.gs-menu [data-testid=request-details]');
    await admin.waitForSelector('[data-testid=request-details-modal]');
    assert.equal(await admin.$eval('[data-testid=request-details-modal] h2', (el) => el.textContent), 'Dragan Popović');
    assert.equal(await admin.$eval('[data-testid=request-details-modal] [data-field=Note] .tog-details-value', (el) => el.textContent), 'Family trip');
    assert.deepEqual(await admin.$$eval('[data-testid=request-details-modal] .gs-sheet-actions button', (els) => els.map((el) => el.textContent)), ['Reject', 'Approve']);
    await click(admin, '[data-testid=details-approve]');
    await toast(admin, `Approved: Dragan Popović, ${range(vacation.from, vacation.to)}`);
    await admin.waitForFunction((sel) => !document.querySelector(sel), {}, row(ids.vacation));
    // The count drops by one.
    await admin.waitForFunction((n) => (document.querySelector('[data-testid=timeoff-sidebar] [data-testid=nav-badge]')?.textContent ?? '0') === String(n), {}, ids.count - 1);
    await waitForToastToClear(admin);
    await pickStatus(admin, 'approved');
    await openMenu(admin, ids.vacation);
    assert.ok(!(await menuItems(admin)).some((x) => /Approve|Reject/.test(x)), 'neither Approve nor Reject once approved');
    await closeMenu(admin);
    await pickStatus(admin, 'pending');
  });

  step("an Admin decides a pending request whose approver is a manager (an override, 8 Dec): Approve and Reject in its ⋯ and in Details; Approve works", async () => {
    await openMenu(admin, ids.anaPending);
    assert.deepEqual(await menuItems(admin), ['Details', 'Approve', 'Reject (red)']);
    await click(admin, '.gs-menu [data-testid=request-details]');
    await admin.waitForSelector('[data-testid=request-details-modal]');
    assert.deepEqual(await admin.$$eval('[data-testid=request-details-modal] .gs-sheet-actions button', (els) => els.map((el) => el.textContent)), ['Reject', 'Approve']);
    await admin.keyboard.press('Escape');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=request-details-modal]'));
    const before = (await api(admin, '/timeoff/approvals/count')).pending;
    await openMenu(admin, ids.anaPending);
    await click(admin, '.gs-menu [data-testid=request-approve]');
    await toast(admin, `Approved: Ana Marković, ${range(aheadWeek(4).from, aheadWeek(4).to)}`);
    await admin.waitForFunction((sel) => !document.querySelector(sel), {}, row(ids.anaPending));
    // The sidebar's count drops by one with it.
    await admin.waitForFunction((n) => (document.querySelector('[data-testid=timeoff-sidebar] [data-testid=nav-badge]')?.textContent ?? '0') === String(n), {}, before - 1);
    const approved = await api(admin, `/timeoff/requests/${ids.anaPending}`);
    assert.equal(approved.status, 'approved');
    assert.equal(approved.decidedBy.name, 'Jelena Petrović');
    await waitForToastToClear(admin);
  });

  step("an Admin's pending sick leave: Details, Approve, Reject, Edit, Set end date and no Cancel sick leave; Reject needs a comment and leaves it Rejected", async () => {
    await openMenu(admin, ids.sickA);
    assert.deepEqual(await menuItems(admin), ['Details', 'Approve', 'Reject (red)', 'Edit', 'Set end date']);
    await click(admin, '.gs-menu [data-testid=request-reject]');
    await admin.waitForSelector('[data-testid=reject-dialog]');
    assert.equal(await admin.$eval('[data-testid=reject-dialog] h2', (el) => el.textContent), 'Reject this request?');
    assert.equal(await admin.$eval('[data-testid=reject-dialog] .gs-sub', (el) => el.textContent), `Luka Đurić, Sick leave, ${range(sickA.from, sickA.to)}`);
    assert.deepEqual(await admin.$$eval('[data-testid=reject-dialog] .gs-sheet-actions button', (els) => els.map((el) => el.textContent)), ['Back', 'Reject']);
    await click(admin, '[data-testid=reject-save]');
    assert.equal(await admin.$eval('[data-testid=reject-problem]', (el) => el.textContent), 'A comment is needed: the employee reads it');
    await setValue(admin, '[data-testid=reject-comment]', 'Entered twice');
    await click(admin, '[data-testid=reject-save]');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=reject-dialog]'));
    await toast(admin, 'Rejected: Luka Đurić');
    await admin.waitForFunction((sel) => !document.querySelector(sel), {}, row(ids.sickA));
    await waitForToastToClear(admin);
    await pickStatus(admin, 'rejected');
    assert.deepEqual((await rowsOf(admin)).map((r) => r.id), [ids.sickA]);
    await pickStatus(admin, 'pending');
  });

  step('Edit sick leave has no Type and saves the note; Approve confirms it with no type to pick, and the CSV says "Sick leave"', async () => {
    await openMenu(admin, ids.sickB);
    await click(admin, '.gs-menu [data-testid=sick-edit]');
    await admin.waitForSelector('[data-testid=sick-dialog]');
    assert.equal(await admin.$eval('[data-testid=sick-dialog] h2', (el) => el.textContent), 'Edit sick leave');
    assert.equal(await admin.$('[data-testid=sick-type]'), null, 'no Type field');
    assert.equal(await admin.$('[data-testid=sick-dialog] select, [data-testid=sick-dialog] input[type=date]'), null, 'no native select or date input');
    // A range that isn't one shows its line and holds Save (#296 review): nothing is saved behind the field's back.
    const field = '[data-testid=sick-dialog] [data-testid=sick-dates-input]';
    const saveOff = () => admin.$eval('[data-testid=sick-dialog] [data-testid=sick-save]', (el) => el.disabled);
    await click(admin, field);
    await admin.$eval(field, (el) => el.select());
    await admin.type(field, '31.11.2026 – 05.11.2026');
    // Save holds in the same moment the line shows (CD-587: it held a task later, and the v1.0.6 promote read it first).
    const held = await disabledAsShown(admin, '[data-testid=sick-dates-error]', '[data-testid=sick-dialog] [data-testid=sick-save]', () => admin.keyboard.press('Tab'));
    assert.equal(held, true, 'Save holds as the line shows');
    assert.ok(await saveOff(), 'Save waits while the dates are wrong');
    await admin.$eval('[data-testid=sick-dialog] [data-testid=sick-save]', (el) => el.click());
    assert.ok(await admin.$('[data-testid=sick-dialog]'), 'the dialog stays open');
    // Ticking "The last day isn't known yet" gives a fresh field showing the first day Save would store, with Save back.
    // Save is back as the fresh field shows (CD-587: the new field told the form a task later; e2e run 48494788305 read it first).
    const off = await disabledAsShown(admin, field, '[data-testid=sick-dialog] [data-testid=sick-save]', () => click(admin, '[data-testid=sick-open-ended]'), dmy(sickB.from));
    assert.equal(off, false, 'Save is back as the fresh field shows');
    await admin.waitForFunction((sel, v) => document.querySelector(sel)?.value === v, {}, field, dmy(sickB.from));
    assert.equal(await admin.$('[data-testid=sick-dates-error]'), null, 'no stale error');
    assert.equal(await saveOff(), false, 'Save is back');
    // Back to the range: the field shows the dates the record has.
    await click(admin, '[data-testid=sick-open-ended]');
    await admin.waitForFunction((sel, v) => document.querySelector(sel)?.value === v, {}, field, `${dmy(sickB.from)} – ${dmy(sickB.to)}`);
    await setValue(admin, '[data-testid=sick-note]', 'Sick note comes by post');
    await click(admin, '[data-testid=sick-dialog] [data-testid=sick-save]');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=sick-dialog]'));
    await toast(admin, 'Sick leave saved');
    const saved = (await api(admin, '/timeoff/sick-leave?all=true')).find((r) => r.id === ids.sickB);
    assert.deepEqual([saved.startDate, saved.endDate, saved.note], [sickB.from, sickB.to, 'Sick note comes by post'], 'the dates the field showed');
    await waitForToastToClear(admin);
    await openMenu(admin, ids.sickB);
    await click(admin, '.gs-menu [data-testid=sick-confirm]');
    await toast(admin, 'Sick leave confirmed');
    await admin.waitForFunction((sel) => !document.querySelector(sel), {}, row(ids.sickB));
    await waitForToastToClear(admin);
    const csv = await admin.evaluate(async () => {
      const res = await fetch('/api/timeoff/sick-leave/csv?all=true', { headers: { Authorization: 'Bearer ' + localStorage.getItem('crm.devToken'), 'X-Tenant-Id': localStorage.getItem('crm.tenantId') } });
      return res.text();
    });
    const line = csv.split(/\r?\n/).find((l) => l.includes(sickB.from));
    assert.match(line, /Sick leave/, line);
    assert.match(line, /confirmed/, line);
    assert.match(csv.split(/\r?\n/).find((l) => l.includes(sickA.from)), /rejected/);
  });

  step('an approved sick leave: Cancel sick leave after a divider and no Reject; its red button needs a reason and leaves it Cancelled', async () => {
    await pickStatus(admin, 'approved');
    await openMenu(admin, ids.sickB);
    assert.deepEqual(await menuItems(admin), ['Details', 'Edit', '|', 'Cancel sick leave (red)']);
    await click(admin, '.gs-menu [data-testid=sick-cancel]');
    await admin.waitForSelector('[data-testid=sick-cancel-dialog]');
    assert.equal(await admin.$eval('[data-testid=sick-cancel-dialog] h2', (el) => el.textContent), 'Cancel this sick leave?');
    assert.ok(await admin.$eval('[data-testid=sick-cancel-dialog] [data-testid=sick-save]', (el) => el.classList.contains('red')), 'the button is red');
    await click(admin, '[data-testid=sick-cancel-dialog] [data-testid=sick-save]');
    await admin.waitForFunction(() => document.querySelector('[data-testid=sick-cancel-dialog] .gs-error')?.textContent === 'Say why it is cancelled');
    await setValue(admin, '[data-testid=sick-cancel-reason]', 'Entered for the wrong person');
    await click(admin, '[data-testid=sick-cancel-dialog] [data-testid=sick-save]');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=sick-cancel-dialog]'));
    await toast(admin, 'Sick leave cancelled');
    await waitForToastToClear(admin);
    await pickStatus(admin, 'cancelled');
    assert.deepEqual((await rowsOf(admin)).map((r) => r.id), [ids.sickB]);
  });

  step('Shorten leave: the standard date field and a comment; the dates and working days change', async () => {
    await pickStatus(admin, 'approved');
    const before = (await rowsOf(admin)).find((r) => r.id === ids.started);
    await openMenu(admin, ids.started);
    const items = await menuItems(admin);
    assert.ok(items.includes('Shorten leave'), items.join(', '));
    await click(admin, '.gs-menu [data-testid=request-shorten]');
    await admin.waitForSelector('[data-testid=shorten-dialog]');
    assert.equal(await admin.$('[data-testid=shorten-dialog] input[type=date]'), null, 'no native date input');
    // The calendar offers only the days from the first day to the day before the current last one.
    await click(admin, '[data-testid=shorten-end-open]');
    await admin.waitForSelector('[data-testid=shorten-end-calendar]');
    const day = (d) => admin.$eval(`[data-testid=shorten-end-calendar] .drp-day[data-date="${d}"]`, (el) => el.disabled).catch(() => null);
    assert.equal(await day(ids.startedRange.to), true, 'the current last day is not offered');
    // The first day may sit in the month before the one shown (the current last day's month).
    if ((await day(ids.startedRange.from)) !== null) {
      assert.equal(await day(ids.startedRange.from), false, 'the first day is offered');
      assert.notEqual(await day(addDays(ids.startedRange.from, -1)), false, 'the day before the first is not offered');
    }
    await admin.keyboard.press('Escape');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=shorten-end-calendar]'));
    const last = addDays(ids.startedRange.from, 7);
    await admin.type('[data-testid=shorten-end-input]', dmy(last));
    await admin.keyboard.press('Enter');
    await setValue(admin, '[data-testid=shorten-dialog] [data-testid=change-comment]', 'Back early for the release');
    await click(admin, '[data-testid=shorten-dialog] [data-testid=change-save]');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=shorten-dialog]'));
    await toast(admin, 'Leave shortened');
    await admin.waitForFunction((sel, text) => document.querySelector(sel) && document.querySelector(sel).innerText.replace(/\s+/g, ' ') !== text, {}, row(ids.started), before.text);
    await waitForToastToClear(admin);
  });

  step.skip('Request for an employee (Admin): Employee first, every type with Sick leave; sending adds a Pending row for that person', 'Request for an employee is hidden on Approvals (Aleksandar, 8 Dec; CD-577), comes back later', async () => {
    await pickStatus(admin, 'pending');
    await click(admin, '[data-testid=request-record-new]');
    await admin.waitForSelector('[data-testid=request-dialog]');
    assert.equal(await admin.$eval('[data-testid=request-dialog] .gs-label span', (el) => el.textContent), 'Employee*');
    assert.equal(await admin.$eval('[data-testid=request-employee]', (el) => el.textContent), 'Pick the employee');
    await click(admin, '[data-testid=request-type]');
    await admin.waitForFunction(() => [...document.querySelectorAll('.gs-menu [role=option]')].length > 3);
    const types = await admin.$$eval('.gs-menu [role=option]', (els) => els.map((el) => el.textContent.trim()));
    assert.deepEqual(types.slice(0, 2), ['Vacation', 'Sick leave']);
    await admin.keyboard.press('Escape');
    await click(admin, '[data-testid=request-employee]');
    const names = await admin.$$eval('[data-testid=request-employee-option]', (els) => els.map((el) => el.textContent));
    for (const n of ['Ana Marković', 'Luka Đurić', 'Dragan Popović']) assert.ok(names.includes(n), names.join(', '));
    await click(admin, `[data-testid=request-employee-option][data-value="${people.luka.id}"]`);
    await admin.type('[data-testid=request-dates-input]', `${dmy(forLuka.from)} – ${dmy(forLuka.to)}`);
    await admin.waitForSelector('[data-testid=request-balance]');
    await click(admin, '[data-testid=request-submit]');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
    await admin.waitForFunction(() => [...document.querySelectorAll('[data-testid=requests-row]')].some((r) => r.innerText.includes('Luka Đurić') && r.dataset.kind === 'request'));
    ids.forLuka = (await rowsOf(admin)).find((r) => r.kind === 'request' && r.text.includes('Luka Đurić')).id;
    await waitForToastToClear(admin);
  });

  step.skip('a manager: Request for an employee with the direct reports and Sick leave only', 'Request for an employee is hidden on Approvals (Aleksandar, 8 Dec; CD-577), comes back later', async () => {
    await click(manager, '[data-testid=request-record-new]');
    await manager.waitForSelector('[data-testid=request-dialog]');
    await click(manager, '[data-testid=request-employee]');
    assert.deepEqual((await manager.$$eval('[data-testid=request-employee-option]', (els) => els.map((el) => el.textContent))).sort(), ['Ana Marković', 'Luka Đurić']);
    await manager.keyboard.press('Escape');
    await click(manager, '[data-testid=request-type]');
    assert.deepEqual(await manager.$$eval('.gs-menu [role=option]', (els) => els.map((el) => el.textContent.trim())), ['Sick leave']);
    await manager.keyboard.press('Escape');
    await click(manager, '[data-testid=request-dialog] .gs-sheet-actions .gs-btn:not(.primary)');
    await manager.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
  });

  step('a manager: no Export, no own rows; no Approve or Reject on sick leave; approves and rejects requests', async () => {
    ids.forLuka = (await api(people.luka.page, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ type: 'vacation', startDate: forLuka.from, endDate: forLuka.to }) })).id;
    ids.sickC = (await api(people.ana.page, '/timeoff/sick-leave', { method: 'POST', body: JSON.stringify({ startDate: pastDays(1).from, endDate: null }) })).id;
    await manager.goto(BASE_URL + '/timeoff/approvals', { waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=requests-row]');
    assert.equal(await manager.$('[data-testid=sick-csv]'), null, 'no Export for a manager');
    // His own requests stay on My time off (8 Dec).
    await pickStatus(manager, 'any');
    assert.ok(!(await rowsOf(manager)).some((r) => r.id === ids.vacation || r.text.startsWith('Dragan Popović')), 'no own rows');
    await pickStatus(manager, 'pending');
    assert.equal(await manager.$('[data-testid=request-record-new]'), null, 'Request for an employee is hidden (8 Dec)');
    await openMenu(manager, ids.sickC);
    assert.deepEqual(await menuItems(manager), ['Details', 'Set end date']);
    await closeMenu(manager);
    await openMenu(manager, ids.forLuka);
    assert.deepEqual(await menuItems(manager), ['Details', 'Approve', 'Reject (red)']);
    await click(manager, '.gs-menu [data-testid=request-reject]');
    await setValue(manager, '[data-testid=reject-comment]', 'Release week');
    await click(manager, '[data-testid=reject-save]');
    await toast(manager, `Rejected: Luka Đurić, ${range(forLuka.from, forLuka.to)}`);
    await manager.waitForFunction((sel) => !document.querySelector(sel), {}, row(ids.forLuka));
    await waitForToastToClear(manager);
  });

  step('a member reports sick leave with a note from New request; their manager reads it word for word in Approvals → ⋯ → Details (CD-587)', async () => {
    const luka = people.luka.page;
    const note = "Fever since Sunday night, the doctor's note follows; back on Thursday.";
    await luka.goto(BASE_URL + '/timeoff', { waitUntil: 'networkidle0' });
    await click(luka, '[data-testid=request-new]');
    await chooseOption(luka, '[data-testid=request-type]', 'Sick leave');
    const today = iso(new Date());
    await luka.type('[data-testid=sick-dates-input]', dmy(today));
    await setValue(luka, '[data-testid=request-note]', note);
    await click(luka, '[data-testid=request-submit]');
    await luka.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
    const reported = (await api(luka, '/timeoff/sick-leave')).find((r) => r.startDate === today);
    assert.ok(reported, 'the sick leave was reported');
    ids.lukaSick = reported.id;
    // Dragan, Luka's manager: the row is in Approvals, and Details shows the note as Luka wrote it.
    await manager.goto(BASE_URL + '/timeoff/approvals', { waitUntil: 'networkidle0' });
    await manager.waitForSelector(row(ids.lukaSick));
    await openMenu(manager, ids.lukaSick);
    await click(manager, '.gs-menu [data-testid=request-details]');
    await manager.waitForSelector('[data-testid=request-details-modal]');
    assert.equal(await manager.$eval('[data-testid=request-details-modal] h2', (el) => el.textContent), 'Luka Đurić');
    assert.equal(await manager.$eval('[data-testid=request-details-modal] [data-field=Note] .tog-details-value', (el) => el.textContent), note);
    await manager.keyboard.press('Escape');
    await manager.waitForFunction(() => !document.querySelector('[data-testid=request-details-modal]'));
  });

  step('at 900 to 1040 px every column and the ⋯ fit in the card, without sideways scroll, in the page font and a wider one (CD-587)', async () => {
    await admin.setViewport({ width: 1040, height: 900 });
    await admin.goto(BASE_URL + '/timeoff/approvals', { waitUntil: 'networkidle0' });
    await admin.waitForSelector('[data-testid=requests-row]');
    await pickStatus(admin, 'any');
    for (const font of [null, 'Verdana']) {
      // CI's Linux Chrome falls back to DejaVu Sans, as wide as Verdana.
      if (font) await admin.addStyleTag({ content: `.gs, .gs-tokens { --gs-font: ${font} !important; }` });
      // 1009 px: a 1024 px window with a classic 15 px scrollbar (the card is 641 px).
      for (const width of [900, 960, 1000, 1009, 1024, 1040]) {
        await admin.setViewport({ width, height: 900 });
        await new Promise((r) => setTimeout(r, 100));
        const fit = await admin.evaluate(() => {
          const card = document.querySelector('[data-testid=requests-table]').getBoundingClientRect();
          const scroll = document.querySelector('[data-testid=requests-table] .tog-scroll');
          const out = (el) => el.getBoundingClientRect().width === 0 || el.getBoundingClientRect().right > card.right + 0.5;
          // Text that runs past its own cell (the dates on a 641 to 690 px card in a wide font, before CD-587's review).
          const spills = (td) => {
            const range = document.createRange();
            range.selectNodeContents(td);
            const right = td.getBoundingClientRect().right - parseFloat(getComputedStyle(td).paddingRight);
            return [...range.getClientRects()].some((r) => r.right > right + 0.5);
          };
          return {
            scrolls: scroll.scrollWidth - scroll.clientWidth,
            cut: [...document.querySelectorAll('[data-testid=requests-table] th, [data-testid=requests-table] [data-testid=request-menu]')].filter(out).map((el) => el.textContent.trim() || el.getAttribute('aria-label')),
            spill: [...document.querySelectorAll('[data-testid=requests-table] td.toa-type, [data-testid=requests-table] td.toa-dates, [data-testid=requests-table] td.toa-days, [data-testid=requests-table] td.toa-status')].filter(spills).map((el) => el.textContent.trim()),
          };
        });
        assert.deepEqual(fit, { scrolls: 0, cut: [], spill: [] }, `${width} px${font ? `, ${font}` : ''}: ${JSON.stringify(fit)}`);
        assert.ok((await sideways(admin)) <= 0, 'the page does not scroll sideways');
      }
    }
    await admin.setViewport({ width: 1400, height: 1100 });
  });

  step('at 375 px each row is a block with its ⋯, Export is full width under the list, nothing scrolls sideways', async () => {
    await admin.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await admin.goto(BASE_URL + '/timeoff/approvals', { waitUntil: 'networkidle0' });
    await admin.waitForSelector('[data-testid=requests-row]');
    assert.ok((await sideways(admin)) <= 0, `scrolls sideways by ${await sideways(admin)}px`);
    const box = (sel) => admin.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, width: r.width }; });
    const card = await box('[data-testid=requests-table]');
    const chip = await box('[data-testid=filter-chip-status]');
    const csv = await box('[data-testid=sick-csv]');
    assert.ok(chip.bottom <= card.top, 'the chip above the list');
    assert.ok(Math.abs(csv.width - card.width) <= 2, `Export is full width (${csv.width} vs ${card.width})`);
    assert.ok(csv.top >= card.bottom, 'Export under the list');
    assert.equal(await admin.$eval('[data-testid=requests-table] thead', (el) => getComputedStyle(el).display), 'none');
    assert.match(await admin.$eval('[data-testid=requests-row]', (el) => el.innerText.replace(/\s+/g, ' ')), /working day/);
    await openMenu(admin, (await rowsOf(admin))[0].id);
    assert.ok((await sideways(admin)) <= 0, 'the menu fits');
    await closeMenu(admin);
    await admin.setViewport({ width: 1400, height: 1100 });
  });
});
