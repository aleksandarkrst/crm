// Approvals (CD-157): a manager sees their report's submitted week on Workforce → Approvals,
// approves it from the list (confirmation first), and on another person's week rejects it with a
// required comment; the employee then sees the comment on the rejected day.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, clearPreloadedHolidays, click, clickButton, email, eventually, finishOnboarding, newUserWithWorkspace, signIn, steps, useBrowser, testPib } from '../lib/harness.mjs';
import { chipText, closePopover, pickOption } from '../lib/filters.mjs';

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('approvals', () => {
  const browser = useBrowser();
  const step = steps(browser, 'approvals');
  let manager;
  const people = {};
  let monday;

  /** Opens a list row's ⋯ (CD-572) and returns its items, in order; the menu stays open. */
  async function rowMenu(row) {
    await click(manager, `${row} [data-testid=ap-row-menu]`);
    await manager.waitForSelector('.gs-float[role=menu]');
    return manager.$$eval('.gs-float[role=menu] [role=menuitem]', (els) => els.map((el) => el.textContent.trim()));
  }

  /** Invites `label`, who joins, becomes the manager's report and submits a week of hours. */
  async function report(label, name) {
    const { token } = await api(manager, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(label), role: 'member' }) });
    const page = await browser.person(label);
    await page.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(page, email(label), name);
    await clickButton(page, 'Accept and join');
    await finishOnboarding(page);
    const me = (await api(page, '/people/access')).employeeId;
    const boss = (await api(manager, '/people/access')).employeeId;
    await api(manager, `/people/employees/${me}`, { method: 'PATCH', body: JSON.stringify({ managerId: boss }) });
    const company = await api(manager, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: `Client of ${name}` }) });
    const [type] = await api(manager, '/project-types');
    const project = await api(manager, '/projects', { method: 'POST', body: JSON.stringify({ name: `Project of ${name}`, projectTypeId: type.id, companyId: company.id }) });
    const task = await api(manager, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Inspect engine', assigneeIds: [me] }) });
    monday = (await api(page, '/timesheet/week')).thisWeek;
    for (let i = 0; i < 5; i++) await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: addDays(monday, i), taskId: task.id, minutes: 480, ...(i === 2 ? { note: 'Customer signed 5 h' } : {}) }) });
    await api(page, '/timesheet/submit', { method: 'POST', body: JSON.stringify({ weekStart: monday }) });
    people[label] = { page, id: me, name };
  }

  step('a manager with two reports who submitted this week', async () => {
    manager = await browser.person('ap-manager');
    await newUserWithWorkspace(manager, { label: 'ap-manager', name: 'Marko Ilić', workspace: 'Approvals Co' });
    // Expected hours ("at approval 8 of 8 h") on the real current week, whatever holidays it has (CD-513).
    await clearPreloadedHolidays(manager);
    // The default deadline, Friday 17:00, has passed on Friday evenings and at weekends, which makes
    // this week's submissions late (CD-526). Sunday 23:59 of the next week is ahead whenever this runs,
    // Sunday evenings included.
    await api(manager, '/workspace', { method: 'PATCH', body: JSON.stringify({ timesheet: { deadlineWeekday: 7, deadlineTime: '23:59', deadlineWeek: 'next' } }) });
    await report('ap-dragan', 'Dragan Milić');
    await report('ap-bojan', 'Bojan Đurić');
  });

  step('Approvals lists both as Submitted with five blue squares; Approve week approves Dragan after a confirmation', async () => {
    await manager.goto(`${BASE_URL}/approvals?week=${monday}`, { waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=ap-row]');
    const rows = await manager.$$eval('[data-testid=ap-row]', (els) => els.map((el) => ({ status: el.dataset.status, text: el.textContent })));
    // The manager is an Admin, who sees every employee with a timesheet, their own row too, read only (CD-157).
    const own = rows.filter((r) => r.text.includes('Marko Ilić'));
    const reports = rows.filter((r) => !r.text.includes('Marko Ilić'));
    assert.equal(own.length, 1, JSON.stringify(rows));
    assert.match(own[0].text, /Read only/);
    assert.equal(reports.length, 2);
    assert.ok(reports.every((r) => r.status === 'submitted'), JSON.stringify(rows));
    // One row above the list (CD-572): the week, its deadline and the Status chip; the cards are gone.
    assert.match(await manager.$eval('[data-testid=ap-week-label]', (el) => el.textContent), /^Week \d+, \d+( \w+)? to \d+ \w+ \d{4}$/);
    assert.equal(await manager.$('[data-testid=ap-not-submitted], [data-testid=ap-late], [data-testid=ap-returned], [data-testid=ap-all-good]'), null);
    assert.equal(await chipText(manager, 'status'), 'Status Any');
    const shown = () => manager.$$eval('[data-testid=ap-row]', (els) => els.map((el) => el.querySelector('a').textContent).sort());
    // Both reports submitted on time: only the manager's own (empty) week is not yet submitted.
    await pickOption(manager, 'status', 'not_submitted');
    await closePopover(manager);
    await manager.waitForFunction(() => document.querySelectorAll('[data-testid=ap-row]').length === 1);
    assert.deepEqual(await shown(), ['Marko Ilić']);
    assert.equal(await chipText(manager, 'status'), 'Status Not submitted');
    // The chip is remembered (CD-572).
    await manager.reload({ waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=ap-row]');
    assert.equal(await chipText(manager, 'status'), 'Status Not submitted');
    assert.deepEqual(await shown(), ['Marko Ilić']);
    // Waiting for me: the reports' days, which the manager approves; not his own row.
    await pickOption(manager, 'status', 'waiting');
    await closePopover(manager);
    await manager.waitForFunction(() => document.querySelectorAll('[data-testid=ap-row]').length === 2);
    assert.deepEqual(await shown(), ['Bojan Đurić', 'Dragan Milić']);
    // Nobody was late: the filter row's empty state, and Clear filters goes back to Any.
    await pickOption(manager, 'status', 'late');
    await closePopover(manager);
    await manager.waitForSelector('[data-testid=filter-empty]');
    assert.match(await manager.$eval('[data-testid=filter-empty]', (el) => el.textContent), /No people match these filters/);
    // No rows, no day-squares legend.
    assert.ok(!(await manager.$eval('.gs-main', (el) => el.textContent)).includes('Day squares:'));
    await click(manager, '[data-testid=filter-empty] button');
    await manager.waitForFunction(() => document.querySelectorAll('[data-testid=ap-row]').length === 3);
    assert.equal(await chipText(manager, 'status'), 'Status Any');
    const dragan = `[data-testid=ap-row][data-employee="${people['ap-dragan'].id}"]`;
    assert.equal(await manager.$eval(`${dragan} [data-testid=ap-squares]`, (el) => el.querySelectorAll('[data-status=submitted]').length), 5);
    assert.match(await manager.$eval(`${dragan} [data-testid=ap-squares] [data-status=submitted]`, (el) => el.title), /^Mon \d+ \w+: Submitted$/);
    // Row actions live in a plain ⋯ (Aleksandar, 7 Dec): no buttons in the rows, no primary button on the page.
    assert.equal(await manager.$('.gs-main .gs-btn.primary, .gs-main .btn-primary'), null);
    assert.equal(await manager.$('[data-testid=ap-row] .gs-btn, [data-testid=ap-row] button:not([data-testid=ap-row-menu])'), null);
    const bojanRow = `[data-testid=ap-row][data-employee="${people['ap-bojan'].id}"]`;
    assert.deepEqual(await rowMenu(bojanRow), ['Details', 'Approve', 'Reject']);
    assert.match(await manager.$eval(`${bojanRow} [data-testid=ap-row-menu]`, (el) => el.getAttribute('aria-label')), /^Actions for Bojan Đurić, week \d+$/);
    // Reject (Whole week mode) opens the reject-week dialog with its required comment; Cancel leaves the week as it was.
    await click(manager, '[data-testid=ap-reject]');
    // CD-573's glass Reject week dialog: no "(required)" in the title, Reject week off until there is a comment.
    await manager.waitForSelector('[data-testid=ap-reject-dialog]');
    assert.match(await manager.$eval('[data-testid=ap-reject-dialog] h2', (el) => el.textContent), /^Reject week \d+\?$/);
    assert.deepEqual(await manager.$eval('[data-testid=ap-reject-confirm]', (el) => ({ disabled: el.disabled, title: el.title, text: el.textContent })), { disabled: true, title: 'Write a comment', text: 'Reject week' });
    await clickButton(manager, 'Cancel');
    await manager.waitForFunction(() => !document.querySelector('[data-testid=ap-reject-dialog]'));
    // The manager's own row: Read only, and the ⋯ has Details only.
    const ownRow = `[data-testid=ap-row][data-employee="${await manager.$$eval('[data-testid=ap-row]', (els) => els.find((el) => el.textContent.includes('Marko Ilić')).dataset.employee)}"]`;
    assert.deepEqual(await rowMenu(ownRow), ['Details']);
    await manager.keyboard.press('Escape');
    assert.deepEqual(await rowMenu(dragan), ['Details', 'Approve', 'Reject']);
    await click(manager, '[data-testid=ap-approve]');
    // The Timesheet's shared glass confirm (CD-571): a plain sheet with the amber Approve.
    await manager.waitForSelector('[data-testid=glass-confirm]');
    assert.match(await manager.$eval('[data-testid=glass-confirm]', (el) => el.textContent), /Approve week \d+ for Dragan Milić\?5 days, 40 h entered/);
    await click(manager, '[data-testid=gs-confirm]');
    await manager.waitForFunction((sel) => document.querySelector(sel)?.dataset.status === 'approved', {}, dragan);
    assert.match(await manager.$eval('.toast', (el) => el.textContent), /Week \d+ approved for Dragan Milić/);
    assert.equal(await manager.$eval(`${dragan} [data-testid=ap-squares]`, (el) => el.querySelectorAll('[data-status=approved]').length), 5);
    // Approved: Details only.
    assert.deepEqual(await rowMenu(dragan), ['Details']);
    await manager.keyboard.press('Escape');
  });

  step("Bojan's week: every entry with its project, task, hours and note; Reject week needs a comment", async () => {
    await manager.goto(`${BASE_URL}/approvals/${people['ap-bojan'].id}?week=${monday}`, { waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=ap-day]');
    assert.equal((await manager.$$('[data-testid=ap-day]')).length, 5);
    assert.match(await manager.$eval('[data-testid=ap-week-summary]', (el) => el.textContent), /^40 h entered · 5 days waiting for you$/);
    const wednesday = await manager.$eval(`[data-testid=ap-day][data-date="${addDays(monday, 2)}"]`, (el) => el.textContent);
    assert.match(wednesday, /Client of Bojan Đurić › Project of Bojan Đurić/);
    assert.match(wednesday, /T-\d+ Inspect engine/);
    assert.match(wednesday, /Customer signed 5 h/);
    await click(manager, '[data-testid=ap-reject-week]');
    await manager.waitForSelector('[data-testid=ap-reject-dialog]');
    assert.match(await manager.$eval('[data-testid=ap-reject-dialog] h2', (el) => el.textContent), /^Reject week \d+\?$/);
    assert.equal(await manager.$('[data-testid=ap-reject-day-option]'), null);
    assert.deepEqual(await manager.$eval('[data-testid=ap-reject-confirm]', (el) => ({ disabled: el.disabled, title: el.title, text: el.textContent })), { disabled: true, title: 'Write a comment', text: 'Reject week' });
    await manager.type('[data-testid=ap-reject-comment]', 'The Agrokop inspection is missing.');
    await click(manager, '[data-testid=ap-reject-confirm]');
    await manager.waitForFunction(() => document.querySelector('[data-testid=ap-week-status]')?.textContent === 'Rejected (5 days)');
    assert.match(await manager.$eval('[data-testid=ap-day-comment]', (el) => el.textContent), /Rejected by Marko Ilić · .*: The Agrokop inspection is missing\./);
  });

  step('Bojan sees the rejected week and can edit again; the list shows him under Rejected', async () => {
    const week = await eventually(async () => {
      const w = await api(people['ap-bojan'].page, `/timesheet/week?week=${monday}`);
      return w.status === 'rejected' && w;
    });
    assert.equal(week.days[0].comment, 'The Agrokop inspection is missing.');
    assert.equal(week.days[0].returnedBy, 'Marko Ilić');
    assert.ok(week.days[0].editable);
    await manager.goto(`${BASE_URL}/approvals?week=${monday}`, { waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=ap-row]');
    // Status: Rejected shows only Bojan, with the tag and five amber squares (CD-572).
    await pickOption(manager, 'status', 'rejected');
    await closePopover(manager);
    await manager.waitForFunction(() => document.querySelectorAll('[data-testid=ap-row]').length === 1);
    const bojan = `[data-testid=ap-row][data-employee="${people['ap-bojan'].id}"]`;
    assert.equal(await manager.$eval(`${bojan} [data-testid=ap-week-tag]`, (el) => el.textContent), 'Rejected (5 days)');
    assert.equal(await manager.$eval(`${bojan} [data-testid=ap-squares]`, (el) => el.querySelectorAll('[data-status=rejected]').length), 5);
    // The days are back with him: his ⋯ has Details only, which opens his week.
    assert.deepEqual(await rowMenu(bojan), ['Details']);
    await manager.keyboard.press('Escape');
    assert.ok(!(await manager.$eval('.gs-main', (el) => el.textContent)).includes('·'));
    await pickOption(manager, 'status', 'any');
    await closePopover(manager);
    await rowMenu(bojan);
    await click(manager, '[data-testid=ap-details]');
    await manager.waitForFunction((path) => location.pathname + location.search === path, {}, `/approvals/${people['ap-bojan'].id}?week=${monday}`);
  });

  step('Bojan sees the comment on his timesheet and resubmits the rejected days with a reply (CD-158)', async () => {
    const bojan = people['ap-bojan'].page;
    await bojan.goto(`${BASE_URL}/timesheet?week=${monday}`, { waitUntil: 'networkidle0' });
    await bojan.waitForSelector('[data-testid=ts-rejected-note]');
    assert.equal((await bojan.$$('[data-testid=ts-rejected-note]')).length, 5);
    assert.match(await bojan.$eval('[data-testid=ts-rejected-note]', (el) => el.textContent), /^Monday \d+ \w+ was rejected by Marko Ilić, .*The Agrokop inspection is missing\.$/);
    assert.equal(await bojan.$('[data-testid=ts-submit]'), null);
    assert.equal(await bojan.$eval('[data-testid=ts-resubmit]', (el) => el.textContent), 'Resubmit rejected days (5)');
    await click(bojan, '[data-testid=ts-resubmit]');
    await bojan.waitForSelector('[data-testid=ts-resubmit-reply]');
    await bojan.type('[data-testid=ts-resubmit-reply]', 'Added the Agrokop inspection on Thursday.');
    await click(bojan, '[data-testid=ts-resubmit-confirm]');
    await bojan.waitForFunction(() => document.querySelector('[data-testid=ts-status]')?.textContent === 'Submitted');
    assert.equal(await bojan.$('[data-testid=ts-rejected-note]'), null);
  });

  step('the approver sees the days as Resubmitted with the reply', async () => {
    await manager.goto(`${BASE_URL}/approvals/${people['ap-bojan'].id}?week=${monday}`, { waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=ap-day-resubmitted]');
    assert.equal((await manager.$$('[data-testid=ap-day-resubmitted]')).length, 5);
    assert.match(await manager.$eval('[data-testid=ap-day-resubmitted]', (el) => el.textContent), /Resubmitted · .* · was rejected by Marko Ilić: The Agrokop inspection is missing\. · reply: Added the Agrokop inspection on Thursday\./);
    assert.match(await manager.$eval('[data-testid=ap-week-summary]', (el) => el.textContent), /5 days waiting for you/);
  });

  step("an Admin unlocks Dragan's approved Monday with a reason; the day is Rejected and the history shows it (CD-159)", async () => {
    await manager.goto(`${BASE_URL}/approvals/${people['ap-dragan'].id}?week=${monday}`, { waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=ap-day-approved]');
    assert.match(await manager.$eval('[data-testid=ap-day-approved]', (el) => el.textContent), /Approved by Marko Ilić on .* · at approval 8 of 8 h · locked/);
    const mondayCard = `[data-testid=ap-day][data-date="${monday}"]`;
    await click(manager, `${mondayCard} [data-testid=ap-unlock-day]`);
    await manager.waitForSelector('[data-testid=ap-unlock-reason]');
    await manager.type('[data-testid=ap-unlock-reason]', 'Short');
    await click(manager, '[data-testid=ap-unlock-confirm]');
    assert.match(await manager.$eval('.modal', (el) => el.textContent), /at least 10 characters/);
    await manager.type('[data-testid=ap-unlock-reason]', ' · payroll found 2 h on the wrong work order');
    await click(manager, '[data-testid=ap-unlock-confirm]');
    await manager.waitForFunction((sel) => document.querySelector(sel)?.dataset.status === 'rejected', {}, mondayCard);
    assert.match(await manager.$eval(`${mondayCard} [data-testid=ap-day-comment]`, (el) => el.textContent), /Rejected by Marko Ilić · .*payroll found 2 h on the wrong work order/);
    await click(manager, '[data-testid=ap-history]');
    await manager.waitForSelector('[data-testid=week-history]');
    const historyText = await manager.$eval('[data-testid=week-history]', (el) => el.textContent);
    assert.match(historyText, /Unlocked: “Short · payroll found 2 h on the wrong work order”/);
    assert.match(historyText, /T-\d+ Inspect engine: added, 8 h/);
  });

  step("the Admin fixes and resubmits Dragan's unlocked Monday on his behalf; the week is marked and Approve is withheld from the Admin (CD-317)", async () => {
    await click(manager, '[data-testid=confirm-cancel], .modal .btn-plain');
    await click(manager, '[data-testid=ap-enter-on-behalf]');
    await manager.waitForSelector('[data-testid=ts-on-behalf]');
    assert.match(await manager.$eval('[data-testid=ts-on-behalf]', (el) => el.textContent), /entering time on behalf of Dragan Milić/);
    // In the Timesheet shell (CD-571): the top bar reads Approvals, lit in the sidebar; the breadcrumb names the person.
    assert.equal(await manager.$eval('.gs-topbar h1', (el) => el.textContent), 'Approvals');
    assert.equal(await manager.$eval('[data-testid=timesheet-sidebar] a.gs-nav-row.on .label', (el) => el.textContent), 'Approvals');
    assert.equal(await manager.$eval('nav[aria-label=Breadcrumb]', (el) => el.textContent), 'Approvals/Dragan Milić');
    assert.equal(await manager.$('[data-testid=ts-recall-button]'), null);
    const dragan = people['ap-dragan'];
    await api(manager, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: monday, taskId: (await api(manager, `/timesheet/week?week=${monday}&employeeId=${dragan.id}`)).rows[0].id, minutes: 420, employeeId: dragan.id }) });
    await manager.waitForFunction(() => document.querySelector('[data-testid=ts-resubmit]'));
    await click(manager, '[data-testid=ts-resubmit]');
    await manager.waitForSelector('[data-testid=ts-resubmit-reply]');
    await manager.type('[data-testid=ts-resubmit-reply]', 'Corrected by the office.');
    await click(manager, '[data-testid=ts-resubmit-confirm]');
    await manager.waitForSelector('[data-testid=ts-on-behalf-badge]');
    await manager.goto(`${BASE_URL}/approvals/${dragan.id}?week=${monday}`, { waitUntil: 'networkidle0' });
    await manager.waitForSelector('[data-testid=ap-on-behalf]');
    assert.match(await manager.$eval('[data-testid=ap-entered-by-me]', (el) => el.textContent), /You entered a day of this week on behalf of Dragan; another approver must approve it\./);
    // Approve week stays on screen, disabled, and says why (CD-317).
    assert.deepEqual(await manager.$eval('[data-testid=ap-approve-week]', (el) => ({ disabled: el.disabled, title: el.title })), { disabled: true, title: 'Another approver must approve the days you entered' });
    await click(manager, '[data-testid=ap-history]');
    await manager.waitForSelector('[data-testid=week-history]');
    assert.match(await manager.$eval('[data-testid=week-history]', (el) => el.textContent), /Resubmitted: “Corrected by the office\.”Marko Ilić on behalf of Dragan Milić/);
  });
});
