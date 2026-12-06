// Logged hours on projects (CD-277, design Timesheet.dc.html#cd-277): logged against the budget on the
// project's Report. The Projects Kanban (CD-564) has no list and its cards no hours (Aleksandar, 6 Dec:
// they are on the Project page). The company page shows no hours since CD-534 (28 Nov 2026).
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, newUserWithWorkspace, steps, useBrowser, testPib } from '../lib/harness.mjs';

describe('project hours', () => {
  const browser = useBrowser();
  const step = steps(browser, 'project-hours');
  let page;
  let company;
  let project;

  step('sets up a project with a 10 h budget and 6 h logged today', async () => {
    page = await browser.person('hana');
    await newUserWithWorkspace(page, { label: 'project-hours', name: 'Hana Hours', workspace: 'Hours Projects' });
    const me = (await api(page, '/people/access')).employeeId;
    company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Kovin Pančevo' }) });
    const [type] = await api(page, '/project-types');
    project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Service contract 2026', projectTypeId: type.id, companyId: company.id, budgetHours: 10 }) });
    const task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Hydraulic leak', assigneeIds: [me] }) });
    const today = (await api(page, '/timesheet/week')).today;
    await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: today, taskId: task.id, minutes: 360 }) });
  });

  step('the board card has no hours; the Report has them against the budget', async () => {
    await page.goto(BASE_URL + '/projects', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=project-card]');
    assert.equal(await page.$('[data-testid=project-card-month]'), null);
    assert.doesNotMatch(await page.$eval('[data-testid=project-card]', (el) => el.innerText), /this month/);
    await page.goto(BASE_URL + '/projects/' + project.id, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=project-tab-report]');
    await page.waitForFunction(() => document.querySelector('[data-testid=report-summary]')?.textContent.includes('6 of 0 hours logged against a budget of 10 hours'));
  });
});
