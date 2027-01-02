// My timesheet (CD-152; the glass redesign CD-571, boards TS-*): the Timesheet shell, adding a task
// with "+ Task or project" and a work order, typing 7,5 and 7:20 (rounded to 7:15), arrows moving
// between cells, the note popover (Shift+Enter) and the amber ⋮, the 12 h daily maximum, the totals,
// Copy last week, Submit week (the "no hours" glass confirmation) with locked days and Recall
// submission, removing a row with hours, one day at a time at 375 px, and the hours on the task page (AC 2).
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, clearPreloadedHolidays, click, confirmGlass, eventually, newUserWithWorkspace, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('timesheet', () => {
  const browser = useBrowser();
  const step = steps(browser, 'timesheet');
  let page;
  let me;
  let task;
  let order;
  let monday;
  const cell = (id, date) => `[data-testid=ts-cell][data-row="${id}"][data-date="${date}"]`;
  const value = (id, date) => page.$eval(cell(id, date), (el) => el.value);
  const week = (start) => api(page, `/timesheet/week${start ? `?week=${start}` : ''}`);
  const typeInto = async (selector, text) => {
    await page.$eval(selector, (el) => el.focus());
    await page.keyboard.type(text);
  };

  step('sets up a task and a work order to log time on', async () => {
    page = await browser.person('tess');
    await newUserWithWorkspace(page, { label: 'timesheet', name: 'Tess Hours', workspace: 'Hours Co' });
    // The real current week: without the preloaded holidays every weekday takes hours and the deadline is Friday, whatever
    // the date (CD-600: on the week of 1 January 2027 a holiday row added 8 h and the deadline moved to Monday).
    await clearPreloadedHolidays(page);
    const access = await api(page, '/people/access');
    me = access.employeeId;
    await api(page, '/people/employees/' + me, { method: 'PATCH', body: JSON.stringify({ workType: 'both' }) });
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Kovin Pančevo' }) });
    const [type] = await api(page, '/project-types');
    const project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Service contract 2026', projectTypeId: type.id, companyId: company.id }) });
    task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Update the spare parts price list', assigneeIds: [me] }) });
    order = await api(page, '/work-orders', { method: 'POST', body: JSON.stringify({ title: 'Hydraulic leak, CAT 320', companyId: company.id, projectId: project.id, technicianIds: [me] }) });
    monday = (await week()).thisWeek;
  });

  step('opens from the Timesheet sidebar in the amber glass shell: this week, no tag, due Friday 17:00', async () => {
    // Timesheet is its own module since CD-521, in the glass shell since CD-571: Timesheet and, for the owner, Approvals.
    await page.goto(BASE_URL + '/approvals', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=timesheet-sidebar] a[href="/timesheet"]');
    await page.waitForSelector('[data-testid=ts-grid]');
    assert.ok(await page.evaluate(() => document.body.classList.contains('ts-mod')), 'the amber module class');
    assert.equal(await page.$eval('.gs-topbar h1', (el) => el.textContent), 'Timesheet');
    assert.equal(await page.$eval('[data-testid=timesheet-sidebar] a.gs-nav-row.on .label', (el) => el.textContent), 'Timesheet');
    // No + in the top bar, no ⋯ menu and no History (CD-571).
    assert.equal(await page.$('[data-testid=new-menu]'), null);
    assert.equal(await page.$('[data-testid=ts-menu]'), null);
    assert.equal(await page.$('[data-testid=ts-history]'), null);
    assert.match(await page.$eval('[data-testid=global-search]', (el) => el.textContent), /Search tasks, work orders, people/);
    assert.match(await page.$eval('[data-testid=ts-week-label]', (el) => el.textContent), /^Week \d+, \d+/);
    // A week with nothing entered has no Not submitted tag.
    assert.equal(await page.$('[data-testid=ts-status]'), null);
    // From Friday 17:00 to Sunday the week's deadline has passed (CD-155), so the toolbar says so instead.
    assert.match(await page.$eval('.tsg-toolbar', (el) => el.textContent), /Submit by Fri \d+ \w{3}, 17:00|Deadline passed/);
    assert.equal((await page.$$('[data-testid=ts-row]')).length, 0);
  });

  step('+ Task or project: search, then pick the task under its company and project (CD-354, CD-571)', async () => {
    assert.match(await page.$eval('[data-testid=ts-add-row]', (el) => el.textContent), /^Task or project$/);
    await click(page, '[data-testid=ts-add-row]');
    await page.waitForSelector('[data-testid=ts-picker-search]');
    await page.type('[data-testid=ts-picker-search]', 'spare');
    await click(page, `[data-testid=ts-picker-task][data-id="${task.id}"]`);
    await page.waitForSelector(cell(task.id, monday));
    assert.match(await page.$eval(`[data-testid=ts-row][data-row="${task.id}"] [data-testid=ts-row-sub]`, (el) => el.textContent), /^Service contract 2026, no limit$/);
  });

  step('typing 7,5 and 7:20 saves 7.5 and 7.25 h; arrows move between cells', async () => {
    await typeInto(cell(task.id, monday), '7,5');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.date), addDays(monday, 1));
    await page.keyboard.type('7:20');
    await page.keyboard.press('Tab');
    await eventually(async () => (await week()).rows[0]?.cells[addDays(monday, 1)]?.minutes === 435);
    const w = await week();
    assert.equal(w.rows[0].cells[monday].minutes, 450);
    assert.equal(await value(task.id, monday), '7.5');
    assert.equal(await value(task.id, addDays(monday, 1)), '7.25');
    await page.waitForFunction(() => document.querySelector('[data-testid=ts-week-total]')?.textContent === '14.75');
    assert.equal(await page.$eval(`[data-testid=ts-row][data-row="${task.id}"] [data-testid=ts-row-total]`, (el) => el.textContent), '14.75');
    // An open week with hours has no Draft tag (CD-571); hours are centred.
    assert.equal(await page.$('[data-testid=ts-status]'), null);
    assert.equal(await page.$eval(cell(task.id, monday), (el) => getComputedStyle(el).textAlign), 'center');
  });

  step('Shift+Enter opens the note: hours and a note for the approver', async () => {
    await page.$eval(cell(task.id, monday), (el) => el.focus());
    await page.keyboard.down('Shift');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Shift');
    await page.waitForSelector('[data-testid=ts-note]');
    assert.match(await page.$eval('[data-testid=ts-note]', (el) => el.textContent), /^T-\d+, Mon \d+ \w{3}/);
    assert.equal(await page.$eval('[data-testid=ts-note-hours]', (el) => el.value), '7.5');
    await page.type('[data-testid=ts-note-text]', 'Waited for the seal kit');
    await click(page, '[data-testid=ts-note-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=ts-note]'));
    assert.equal((await week()).rows[0].cells[monday].note, 'Waited for the seal kit');
    // A cell with a note shows the amber ⋮ at all times, the note as its hover text (CD-571).
    const marker = await page.waitForSelector(`${cell(task.id, monday)} ~ [data-testid=ts-note-open].has`);
    assert.equal(await marker.evaluate((el) => el.title), 'Waited for the seal kit');
    await page.waitForFunction((el) => getComputedStyle(el).opacity === '1', {}, marker);
    // A cell without a note shows none until hovered or focused.
    await page.mouse.move(0, 0);
    await page.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).opacity === '0', {}, `${cell(task.id, addDays(monday, 2))} ~ [data-testid=ts-note-open]`);
  });

  step('more than 12 h on one day is refused', async () => {
    await api(page, '/timesheet/rows', { method: 'POST', body: JSON.stringify({ weekStart: monday, workOrderId: order.id }) });
    await page.waitForSelector(cell(order.id, monday));
    await typeInto(cell(order.id, monday), '5');
    await page.keyboard.press('Tab');
    await page.waitForSelector('.toast::-p-text(Maximum 12 h per day)');
    // Refused: the cell goes back to the saved hours, here none (CD-336).
    await page.waitForFunction((sel) => document.querySelector(sel).value === '', {}, cell(order.id, monday));
    assert.equal((await week()).rows.find((r) => r.id === order.id).cells[monday], undefined);
    await waitForToastToClear(page);
    await page.$eval(cell(order.id, monday), (el) => el.focus());
    await page.keyboard.press('Backspace');
    await page.keyboard.type('4.5');
    await page.keyboard.press('Tab');
    await eventually(async () => (await week()).rows.find((r) => r.id === order.id).cells[monday]?.minutes === 270);
  });

  step('Copy last week copies hours into empty cells and never overwrites', async () => {
    const last = addDays(monday, -7);
    await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: addDays(last, 1), taskId: task.id, minutes: 120 }) });
    await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: addDays(last, 2), taskId: task.id, minutes: 180 }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await click(page, '[data-testid=ts-copy]');
    await page.waitForSelector('[data-testid=ts-copy-dialog] h2::-p-text(Copy week)');
    await click(page, '[data-testid=ts-copy-hours]');
    await click(page, '[data-testid=ts-copy-go]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=ts-copy-dialog]'));
    const w = await week();
    const row = w.rows.find((r) => r.id === task.id);
    // Tuesday already had 7.25 h; Wednesday was empty.
    assert.equal(row.cells[addDays(monday, 1)].minutes, 435);
    assert.equal(row.cells[addDays(monday, 2)].minutes, 180);
    await waitForToastToClear(page);
  });

  step('Submit week asks about days without hours, then the days are locked, not blue; Recall submission reopens them', async () => {
    await click(page, '[data-testid=ts-submit]');
    const title = await confirmGlass(page);
    assert.match(title, /has no hours|have no hours/);
    await page.waitForFunction(() => document.querySelector('[data-testid=ts-status]')?.textContent === 'Submitted');
    assert.match(await page.$eval(`[data-testid=ts-day][data-date="${monday}"]`, (el) => el.textContent), /^Mon\d+ \w{3}Submitted$/);
    // Locked: grey, not editable, no colour of its own (CD-571).
    assert.ok(await page.$eval(cell(task.id, monday), (el) => el.readOnly && el.classList.contains('locked') && el.tabIndex === -1));
    // Nothing is left to submit, so the days the API would still take hours on (the weekend) are locked too (CD-571 review).
    assert.ok(await page.$eval(cell(task.id, addDays(monday, 6)), (el) => el.readOnly && el.classList.contains('locked')));
    // The whole week is with the manager: the state line says so.
    assert.match(await page.$eval('[data-testid=ts-state-line]', (el) => el.textContent), /^The whole week is with your manager\./);
    await waitForToastToClear(page);
    // All submitted: Recall submission takes the Submit button's place (CD-336).
    assert.equal(await page.$('[data-testid=ts-submit]'), null);
    await click(page, '[data-testid=ts-recall-button]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=ts-status]'));
    assert.ok(await page.$eval(cell(task.id, monday), (el) => !el.readOnly));
    await waitForToastToClear(page);
  });

  step('removing a row with hours asks in the glass confirm; the row and its hours go (CD-354)', async () => {
    await click(page, `[data-testid=ts-row][data-row="${order.id}"] [data-testid=ts-row-remove]`);
    assert.match(await confirmGlass(page), /^Remove WO-\d+ Hydraulic leak, CAT 320 from this week\?$/);
    await page.waitForFunction((id) => !document.querySelector(`[data-testid=ts-row][data-row="${id}"]`), {}, order.id);
    assert.equal((await week()).rows.find((r) => r.id === order.id), undefined);
    await waitForToastToClear(page);
  });

  step('at 375 px: one day at a time with day chips, the week total and the buttons stacked; nothing scrolls sideways', async () => {
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=ts-day-chip]');
    assert.equal((await page.$$('[data-testid=ts-day-chip]')).length, 7);
    assert.match(await page.$eval('[data-testid=ts-phone-total]', (el) => el.textContent), /^Week total[\d.]+ of [\d.]+ h$/);
    assert.equal(await page.$('[data-testid=ts-this-week]'), null);
    assert.equal(await page.$('[data-testid=ts-row-remove]'), null);
    // Picking Monday shows Monday's cell for the task.
    await click(page, `[data-testid=ts-day-chip][data-date="${monday}"]`);
    assert.equal(await value(task.id, monday), '7.5');
    const sideways = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
    assert.ok(sideways <= 0, `scrolls sideways by ${sideways}px`);
    await page.setViewport({ width: 1400, height: 1100 });
  });

  step("the task page counts the timesheet's hours, last week's too", async () => {
    // People and hours is a tab of the task page since CD-566.
    await page.goto(BASE_URL + '/tasks/' + task.id + '?tab=people', { waitUntil: 'networkidle0' });
    await page.waitForFunction((id) => /22\.75 h/.test(document.querySelector(`[data-testid=hours-row][data-employee="${id}"]`)?.textContent ?? ''), {}, me);
  });

  step('a future week takes hours, but has no Submit until it starts (Aleksandar, 7 Dec)', async () => {
    const next = addDays(monday, 7);
    await page.goto(BASE_URL + '/timesheet', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=ts-next]');
    await page.waitForFunction((d) => new URL(location.href).searchParams.get('week') === d, {}, next);
    // "+ Task or project" is offered and adds the task to next week.
    await click(page, '[data-testid=ts-add-row]');
    await page.waitForSelector('[data-testid=ts-picker-search]');
    await page.type('[data-testid=ts-picker-search]', 'spare');
    // The company alone, and a chevron (no count) opens a project (Aleksandar, 7 Dec).
    await page.waitForSelector(`[data-testid=ts-picker-task][data-id="${task.id}"]`);
    assert.equal(await page.$eval('[data-testid=ts-picker] .tsg-picker-client', (el) => el.textContent), 'Kovin Pančevo');
    assert.equal(await page.$eval('[data-testid=ts-picker-expand]', (el) => el.textContent), '');
    await click(page, `[data-testid=ts-picker-task][data-id="${task.id}"]`);
    await page.waitForSelector(cell(task.id, next));
    await typeInto(cell(task.id, next), '3');
    await page.keyboard.press('Tab');
    await eventually(async () => (await week(next)).rows.find((r) => r.id === task.id)?.cells[next]?.minutes === 180);
    assert.equal(await page.$('[data-testid=ts-future]'), null);
    assert.equal(await page.$('[data-testid=ts-submit]'), null);
  });

  step("at 375 px a save refused on one day never empties the next day's cell (review on #291)", async () => {
    const wk = addDays(monday, 14);
    const tue = addDays(wk, 1);
    // Monday has 10 h on the task; the work order has 8 h on Tuesday.
    await api(page, '/timesheet/rows', { method: 'POST', body: JSON.stringify({ weekStart: wk, workOrderId: order.id }) });
    await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: wk, taskId: task.id, minutes: 600 }) });
    await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: tue, workOrderId: order.id, minutes: 480 }) });
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.goto(`${BASE_URL}/timesheet?week=${wk}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector(`[data-testid=ts-day-chip][data-date="${wk}"][aria-selected=true]`);
    // 5 h more on Monday would pass the 12 h maximum; tapping Tuesday leaves the cell while the save is refused.
    await typeInto(cell(order.id, wk), '5');
    await click(page, `[data-testid=ts-day-chip][data-date="${tue}"]`);
    await page.waitForSelector('.toast::-p-text(Maximum 12 h per day)');
    await page.waitForSelector(`[data-testid=ts-day-chip][data-date="${tue}"][aria-selected=true]`);
    assert.equal(await value(order.id, tue), '8');
    // Leaving Tuesday's cell untouched saves nothing: its 8 h stay.
    await page.$eval(cell(order.id, tue), (el) => el.focus());
    await page.$eval(cell(order.id, tue), (el) => el.blur());
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal((await week(wk)).rows.find((r) => r.id === order.id).cells[tue]?.minutes, 480);
    assert.equal(await value(order.id, tue), '8');
    await waitForToastToClear(page);
    await page.setViewport({ width: 1400, height: 1100 });
  });
});
