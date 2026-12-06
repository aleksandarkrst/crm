// Task dependencies (CD-269): hidden in the UI since CD-565 and CD-566 (Aleksandar, 6 Dec) until they
// are built; the API keeps them. This checks they stay hidden and the data stays.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, steps, useBrowser, newUserWithWorkspace, testPib } from '../lib/harness.mjs';

describe('task dependencies', () => {
  const browser = useBrowser();
  const step = steps(browser, 'task-dependencies');
  let page;
  let project;
  let survey;
  let install;

  step('sets up two dated tasks of a project', async () => {
    page = await browser.person('dora');
    await newUserWithWorkspace(page, { label: 'deps', name: 'Dora Deps', workspace: 'Deps Co' });
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Warehouse Co' }) });
    const [type] = await api(page, '/project-types');
    project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'AC fit-out', projectTypeId: type.id, companyId: company.id }) });
    const task = (body) => api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, ...body }) });
    survey = await task({ name: 'Survey', startDate: '2026-10-10', dueDate: '2026-10-12' });
    install = await task({ name: 'Install units', startDate: '2026-10-11', dueDate: '2026-10-15' });
  });

  // CD-566: task dependencies are hidden until they are built (Aleksandar, 6 Dec): no "Waits for" in
  // Details, no Dependencies card, no "waits for" line on cards. The data and the API stay, so the
  // steps that drove the UI (the select, both sides of the card, the amber card line) wait in git for
  // the UI to come back; these check that it is hidden and the API still answers.
  step('the API still links the tasks; the task page and the Tasks board show no dependency', async () => {
    await api(page, '/tasks/' + install.id, { method: 'PATCH', body: JSON.stringify({ waitsForTaskId: survey.id }) });
    const t = await api(page, '/tasks/' + install.id);
    assert.equal(t.waitsForTaskId, survey.id);
    assert.equal(t.dependencies.waitsFor.id, survey.id);
    await page.goto(BASE_URL + '/tasks/' + install.id, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=task-details]');
    for (const gone of ['task-waits-for', 'task-dependencies', 'deps-waits-for', 'deps-blocks']) assert.equal(await page.$(`[data-testid=${gone}]`), null, gone);
    await click(page, '[data-testid=task-tab-activity]');
    await page.waitForSelector('[data-testid=change-history]');
    assert.ok(await page.$$eval('[data-testid=change-row]', (rows) => rows.every((r) => !r.textContent.includes('Waits for'))), 'no Waits for rows');
    await page.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-task="T-2"]');
    assert.equal(await page.$('[data-task="T-2"] [data-testid=card-waits]'), null);
  });

  // CD-565: dependencies are hidden on the Plan (no Depends on column) and the Gantt is commented out
  // (Aleksandar, 6 Dec); its arrow and early-start warning come back with it.
  step('the Plan table has no Depends on column and no Gantt', async () => {
    await page.goto(BASE_URL + '/projects/' + project.id, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=project-tab-plan]');
    await page.waitForSelector('[data-testid=plan-row]');
    assert.equal((await page.$$('[data-testid=plan-row]')).length, 2);
    assert.equal(await page.$('[data-testid=plan-depends]'), null);
    assert.equal(await page.$('[data-testid=plan-view-gantt]'), null);
  });
});
