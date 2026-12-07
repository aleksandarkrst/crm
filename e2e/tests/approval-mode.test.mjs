// Approval mode (CD-156): Settings → Timesheet's two choices. Employees submit the whole week in either
// mode (CD-318: no single-day Submit any more); switching back to Whole week keeps a submitted day Submitted.
// The approver in Day by day mode (CD-573): Reject days with a day list, Approve all waiting days (n), the red
// ring over an hour limit, and the phone's one-day view.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, clickButton, confirmGlass, email, eventually, finishOnboarding, newUserWithWorkspace, signIn, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('approval mode', () => {
  const browser = useBrowser();
  const step = steps(browser, 'approval-mode');
  let page;
  let monday;
  const mode = async () => (await api(page, '/workspace')).timesheet.approvalMode;

  step('sets up a day of hours', async () => {
    page = await browser.person('ada');
    await newUserWithWorkspace(page, { label: 'approval-mode', name: 'Ada Days', workspace: 'Days Co' });
    const me = (await api(page, '/people/access')).employeeId;
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Hidrogradnja' }) });
    const [type] = await api(page, '/project-types');
    const project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Engine overhaul', projectTypeId: type.id, companyId: company.id }) });
    const task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Inspect engine', assigneeIds: [me] }) });
    monday = (await api(page, '/timesheet/week')).thisWeek;
    await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: monday, taskId: task.id, minutes: 480 }) });
  });

  step('Settings → Timesheet: Day by day', async () => {
    await page.goto(BASE_URL + '/settings/timesheet', { waitUntil: 'networkidle0' });
    assert.ok(await page.$eval('[data-testid=approval-mode-week]', (el) => el.classList.contains('on')));
    await click(page, '[data-testid=approval-mode-day]');
    assert.ok(await eventually(async () => (await mode()) === 'day'));
    assert.match(await page.$eval('[data-testid=approval-mode]', (el) => el.textContent), /Changing the mode never changes a day's status/);
  });

  step('Day by day: employees still submit the whole week, never single days (CD-318)', async () => {
    await page.goto(BASE_URL + '/timesheet', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=ts-grid]');
    // No per-day Submit or Resubmit in the day headers (CD-571).
    assert.equal(await page.$('[data-testid=ts-day] button'), null);
    await click(page, '[data-testid=ts-submit]');
    // Only Monday has hours: the rest of the week's working days are empty, so it asks first (CD-152), in the glass confirm (CD-571).
    assert.match(await confirmGlass(page), /no hours\. Submit anyway\?$/);
    await page.waitForFunction((d) => document.querySelector(`[data-testid=ts-day][data-date="${d}"]`)?.dataset.status === 'submitted', {}, monday);
    await waitForToastToClear(page);
  });

  step('back to Whole week: Monday stays Submitted', async () => {
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ timesheet: { approvalMode: 'week' } }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=ts-grid]');
    assert.equal(await page.$eval(`[data-testid=ts-day][data-date="${monday}"]`, (el) => el.dataset.status), 'submitted');
  });

  // ---- The approver in Day by day mode (CD-573). Ivan reports to Ada and submits his week.
  let ivan;
  const ivanWeek = () => `${BASE_URL}/approvals/${ivan.id}?week=${monday}`;

  step("Day by day approver: Ada's report submits a week with hours over his limit on a task", async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('approval-mode-ivan'), role: 'member' }) });
    const member = await browser.person('approval-mode-ivan');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('approval-mode-ivan'), 'Ivan Petrović');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    const id = (await api(member, '/people/access')).employeeId;
    const ada = (await api(page, '/people/access')).employeeId;
    await api(page, `/people/employees/${id}`, { method: 'PATCH', body: JSON.stringify({ managerId: ada }) });
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Termoelektro' }) });
    const [type] = await api(page, '/project-types');
    const project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Boiler service', projectTypeId: type.id, companyId: company.id }) });
    const pump = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Pump check', assigneeIds: [id] }) });
    const valves = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Valve audit' }) });
    // A 6 h limit on the valve audit: Tuesday's hours take him over it.
    await api(page, `/tasks/${valves.id}/assignees`, { method: 'POST', body: JSON.stringify({ employeeIds: [id], hourLimits: { [id]: 6 } }) });
    for (let i = 0; i < 5; i++) {
      const date = addDays(monday, i);
      if (i < 2) await api(member, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date, taskId: valves.id, minutes: 240 }) });
      await api(member, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date, taskId: pump.id, minutes: i < 2 ? 240 : 480, ...(i === 2 ? { note: 'Replaced the seal' } : {}) }) });
    }
    await api(member, '/timesheet/submit', { method: 'POST', body: JSON.stringify({ weekStart: monday }) });
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ timesheet: { approvalMode: 'day' } }) });
    ivan = { page: member, id, valves };
  });

  step('Day by day: Reject days and Approve all waiting days (5) in the header, nothing in the grid; the red ring where he went over', async () => {
    await page.goto(ivanWeek(), { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=ap-grid] [data-testid=ts-grid]');
    assert.equal(await page.$eval('[data-testid=ap-reject-week]', (el) => el.textContent), 'Reject days');
    assert.equal(await page.$eval('[data-testid=ap-approve-week]', (el) => el.textContent), 'Approve all waiting days (5)');
    // No per-day Approve or Reject: the only buttons in the grid are the note markers.
    assert.deepEqual(await page.$$eval('[data-testid=ap-grid] button', (els) => [...new Set(els.map((el) => el.dataset.testid))]), ['ts-note-open']);
    const valves = `[data-testid=ap-grid] [data-testid=ts-cell][data-row="${ivan.valves.id}"]`;
    assert.equal(await page.$(`${valves}[data-date="${monday}"][data-over]`), null);
    assert.ok(await page.$(`${valves}[data-date="${addDays(monday, 1)}"][data-over=true]`));
    assert.equal((await page.$$('[data-testid=ap-grid] [data-over]')).length, 1);
    assert.match(await page.$eval(`${valves}[data-date="${addDays(monday, 1)}"]`, (el) => el.title), /^Over the 6 h limit on T-\d+\. Submitted: waiting for approval$/);
    assert.equal(await page.$eval(`[data-testid=ap-grid] [data-testid=ts-row][data-row="${ivan.valves.id}"] [data-testid=ts-row-sub]`, (el) => el.textContent), 'Boiler service, limit 6 h');
    assert.deepEqual(await page.$eval('[data-testid=ap-legend]', (el) => [...el.querySelectorAll('[data-key]')].map((k) => k.dataset.key)), ['over', 'note']);
  });

  step('Reject days lists the waiting days; only the ticked ones go back, with the comment', async () => {
    await click(page, '[data-testid=ap-reject-week]');
    await page.waitForSelector('[data-testid=ap-reject-dialog]');
    assert.equal(await page.$eval('[data-testid=ap-reject-dialog] h2', (el) => el.textContent), 'Reject days');
    const options = await page.$$eval('[data-testid=ap-reject-day-option]', (els) => els.map((el) => el.textContent));
    assert.equal(options.length, 5);
    assert.match(options[0], /^Mon \d+ \w+, 8 h$/);
    assert.deepEqual(await page.$eval('[data-testid=ap-reject-confirm]', (el) => ({ disabled: el.disabled, text: el.textContent, title: el.title })), { disabled: true, text: 'Reject 0 days', title: 'Tick at least one day and write a comment' });
    await click(page, `[data-testid=ap-reject-day-option][data-date="${addDays(monday, 1)}"]`);
    await click(page, `[data-testid=ap-reject-day-option][data-date="${addDays(monday, 2)}"]`);
    // Ticked but no comment yet: still off.
    assert.deepEqual(await page.$eval('[data-testid=ap-reject-confirm]', (el) => ({ disabled: el.disabled, text: el.textContent })), { disabled: true, text: 'Reject 2 days' });
    await page.type('[data-testid=ap-reject-comment]', 'Tuesday goes over the valve audit limit.');
    await click(page, '[data-testid=ap-reject-confirm]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=ap-reject-dialog]'));
    const status = (d) => page.$eval(`[data-testid=ap-grid] [data-testid=ts-day][data-date="${d}"]`, (el) => el.dataset.status);
    assert.equal(await status(addDays(monday, 1)), 'rejected');
    assert.equal(await status(addDays(monday, 2)), 'rejected');
    assert.equal(await status(monday), 'submitted');
    assert.match(await page.$eval('[data-testid=ap-strip]', (el) => el.textContent), /^Tue \d+ \w+ and Wed \d+ \w+ were rejected by Ada Days, .*: Tuesday goes over the valve audit limit\.$/);
    assert.equal(await page.$eval('[data-testid=ap-approve-week]', (el) => el.textContent), 'Approve all waiting days (3)');
    await waitForToastToClear(page);
  });

  step('Approve all waiting days approves the other three after the glass confirm', async () => {
    await click(page, '[data-testid=ap-approve-week]');
    assert.equal(await confirmGlass(page), 'Approve all 3 waiting days?');
    await page.waitForFunction((d) => document.querySelector(`[data-testid=ap-grid] [data-testid=ts-day][data-date="${d}"]`)?.dataset.status === 'approved', {}, monday);
    assert.equal((await page.$$('[data-testid=ap-grid] [data-testid=ts-day][data-status=approved]')).length, 3);
    assert.equal(await page.$('[data-testid=ap-approve-week]'), null);
    // Ada is the owner: each approved day's header has Unlock.
    assert.equal((await page.$$('[data-testid=ap-grid] [data-testid=ap-unlock-day]')).length, 3);
    await waitForToastToClear(page);
  });

  step('375 px: day chips, one day at a time with its strip line, nothing scrolls sideways', async () => {
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    try {
      await page.goto(ivanWeek(), { waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-testid=ap-day-card]');
      assert.equal(await page.$('[data-testid=ap-grid] [data-testid=ts-grid]'), null);
      assert.equal((await page.$$('[data-testid=ts-day-chip]')).length, 5);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await click(page, `[data-testid=ts-day-chip][data-date="${addDays(monday, 1)}"]`);
      await page.waitForFunction(() => /^Tuesday/.test(document.querySelector('[data-testid=ap-day-card] h2')?.textContent ?? ''));
      assert.match(await page.$eval('[data-testid=ap-strip]', (el) => el.textContent), /^Rejected by Ada Days, .*: Tuesday goes over the valve audit limit\.$/);
      assert.ok(await page.$(`[data-testid=ap-day-card] [data-testid=ts-cell][data-row="${ivan.valves.id}"][data-over=true]`));
      // The chips carry the header tags; a tap on the red cell says why under the row.
      assert.equal(await page.$eval(`[data-testid=ts-day-chip][data-date="${addDays(monday, 1)}"] .tsg-tag`, (el) => el.textContent), 'Rejected');
      await click(page, '[data-testid=ap-cell-tap]');
      assert.match(await page.$eval('[data-testid=ap-cell-why]', (el) => el.textContent), /^Over the 6 h limit on T-\d+\. Rejected: with Ivan$/);
      await click(page, `[data-testid=ts-day-chip][data-date="${monday}"]`);
      await page.waitForSelector('[data-testid=ap-day-card] [data-testid=ap-unlock-day]');
      assert.equal(await page.$('[data-testid=ap-strip]'), null);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    } finally {
      await page.setViewport({ width: 1400, height: 1100 });
    }
  });
});
