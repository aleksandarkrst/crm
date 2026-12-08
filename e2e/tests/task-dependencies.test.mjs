// Task dependencies (CD-269): hidden in the UI since CD-565 and CD-566 (Aleksandar, 6 Dec) until they
// are built; the API keeps them. This checks they stay hidden and the data stays.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, setValue, steps, useBrowser, newUserWithWorkspace, testPib, waitForToastToClear } from '../lib/harness.mjs';

// The UI steps wait, skipped, for the dependencies to come back (CD-575): take `.skip` off then, and the two
// "hidden" steps above them go.
const DEPS_HIDDEN = 'task dependencies are hidden since CD-565/CD-566 (Aleksandar, 6 Dec) until they are built';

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
  // steps that drove the UI (the select, both sides of the card, the amber card line) wait below, skipped,
  // for the UI to come back; these check that it is hidden and the API still answers.
  step('the API still links the tasks; the task page and the Tasks board show no dependency', async () => {
    await api(page, '/tasks/' + install.id, { method: 'PATCH', body: JSON.stringify({ waitsForTaskId: survey.id }) });
    const t = await api(page, '/tasks/' + install.id);
    assert.equal(t.waitsForTaskId, survey.id);
    assert.equal(t.dependencies.waitsFor.id, survey.id);
    await page.goto(BASE_URL + '/tasks/' + install.id, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=task-details]');
    // By what the page says, not by test ids the app no longer renders (CD-575).
    assert.doesNotMatch(await page.$eval('[data-testid=task-page]', (el) => el.innerText), /Waits for|Dependencies|Blocks/);
    await click(page, '[data-testid=task-tab-activity]');
    await page.waitForSelector('[data-testid=change-history]');
    assert.ok(await page.$$eval('[data-testid=change-row]', (rows) => rows.every((r) => !r.textContent.includes('Waits for'))), 'no Waits for rows');
    await page.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-task="T-2"]');
    assert.doesNotMatch(await page.$eval('[data-task="T-2"]', (el) => el.innerText), /waits for/i);
  });

  // CD-565: dependencies are hidden on the Plan (no Depends on column) and the Gantt is commented out
  // (Aleksandar, 6 Dec); its arrow and early-start warning come back with it.
  step('the Plan table has no Depends on column and no Gantt', async () => {
    await page.goto(BASE_URL + '/projects/' + project.id, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=project-tab-plan]');
    await page.waitForSelector('[data-testid=plan-row]');
    assert.equal((await page.$$('[data-testid=plan-row]')).length, 2);
    const plan = await page.$eval('[data-testid=project-plan]', (el) => el.innerText);
    assert.doesNotMatch(plan, /Depends on|Gantt/);
  });

  // The steps that drove the dependency UI before it was hidden (CD-269), kept for when it comes back.
  step.skip('"Waits for" in Details fills both sides of the Dependencies card', DEPS_HIDDEN, async () => {
    await page.goto(BASE_URL + '/tasks/' + install.id, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('[data-testid=deps-waits-for]')?.textContent === 'Nothing. This task can start any time.');
    await page.waitForSelector(`[data-testid=task-waits-for] option[value="${survey.id}"]`);
    await setValue(page, '[data-testid=task-waits-for]', survey.id);
    await page.waitForFunction(() => document.querySelector('[data-testid=deps-waits-for]')?.textContent.includes('T-1Survey'));
    assert.equal((await api(page, '/tasks/' + install.id)).waitsForTaskId, survey.id);
    // The other side: Survey blocks Install; a row opens it.
    await click(page, '[data-testid=deps-waits-for] [data-testid=dep-row]');
    await page.waitForFunction((id) => location.pathname === '/tasks/' + id, {}, survey.id);
    await page.waitForFunction(() => document.querySelector('[data-testid=deps-blocks]')?.textContent.includes('T-2Install units'));
    assert.equal(await page.$eval('[data-testid=deps-waits-for]', (el) => el.textContent), 'Nothing. This task can start any time.');
  });

  step.skip('the kanban card says "waits for T-1" in amber while it is open', DEPS_HIDDEN, async () => {
    await page.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-task="T-2"] [data-testid=card-waits]');
    assert.match(await page.$eval('[data-task="T-2"] [data-testid=card-waits]', (el) => el.textContent), /waits for T-1$/);
    assert.equal(await page.$eval('[data-task="T-2"] [data-testid=card-waits]', (el) => getComputedStyle(el).color), 'rgb(180, 83, 27)');
  });

  step.skip('the Plan table shows Depends on; the Gantt draws the arrow and the early start', DEPS_HIDDEN, async () => {
    await page.goto(BASE_URL + '/projects/' + project.id, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=project-tab-plan]');
    await page.waitForSelector('[data-testid=plan-row]');
    assert.deepEqual(await page.$$eval('[data-testid=plan-depends]', (els) => els.map((el) => el.textContent.trim())), ['—', 'T-1']);
    await waitForToastToClear(page);
    await click(page, '[data-testid=plan-view-gantt]');
    await page.waitForSelector('[data-testid=plan-gantt]');
    assert.equal((await page.$$('[data-testid=gantt-bar]')).length, 2);
    assert.equal((await page.$$('[data-testid=gantt-arrow]')).length, 1);
    assert.equal(await page.$eval('[data-task="T-2"] [data-testid=gantt-warning]', (el) => el.textContent), 'Starts before T-1 is due (12 Oct)');
    assert.equal(await page.$('[data-task="T-1"] [data-testid=gantt-warning]'), null);
  });
});
