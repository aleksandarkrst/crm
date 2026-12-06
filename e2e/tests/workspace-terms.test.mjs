// What a workspace calls projects and tasks (CD-143): Settings → Projects → Names (a modal). An admin
// renames Project and Task; the sidebar, pages, buttons and dialogs use the new names, another tab
// gets them without a reload; invalid names show a field error; "Reset" brings back
// Project and Task.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, eventually, newUserWithWorkspace, steps, testPib, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

const navLabels = (page) => page.$$eval('.nav-item, .gs-nav-row', (els) => els.map((el) => el.textContent.trim()));

/** Settings → Projects → Names: a summary row whose Edit opens the Names modal (CD-524). */
async function openNames(page) {
  await page.goto(BASE_URL + '/settings/projects', { waitUntil: 'networkidle0' });
  await click(page, '[data-testid=names-summary] button');
  await page.waitForSelector('[data-testid=names-modal] [data-testid=term-task]');
}

/** Retypes a name and leaves the field with Enter (each name saves when it is left). */
async function retype(page, key, value) {
  await page.$eval(`[data-testid=term-${key}]`, (el) => el.select());
  await page.type(`[data-testid=term-${key}]`, value);
  await page.keyboard.press('Enter');
}

describe('workspace terms', () => {
  const browser = useBrowser();
  const step = steps(browser, 'workspace-terms');
  let page;
  let other;

  step('sets up a workspace; a second tab shows the Projects module', async () => {
    page = await browser.person('tess');
    await newUserWithWorkspace(page, { label: 'terms', name: 'Tess Terms', workspace: 'Terms Co' });
    other = await page.browserContext().newPage();
    await other.setViewport({ width: 1400, height: 1100 });
    await other.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
    await other.waitForFunction(() => [...document.querySelectorAll('.nav-item, .gs-nav-row')].some((el) => el.textContent.trim() === 'Tasks'));
    // Back to the first tab: a background tab doesn't paint, so waits that poll on animation frames there never end.
    await page.bringToFront();
  });

  step('a task name that repeats a project name shows a field error and saves nothing', async () => {
    await openNames(page);
    await retype(page, 'task', 'project');
    await page.waitForSelector('[data-testid=term-task-error]');
    assert.equal((await api(page, '/workspace')).terms.task, 'Task');
  });

  step('renames Project to Job and Task to Activity; every label follows, in the other tab too', async () => {
    // Each field saves (all four names together) when it is left: wait for one save before the next field.
    for (const [key, value] of [['project', 'Job'], ['projects', 'Jobs'], ['task', 'Activity'], ['tasks', 'Activities']]) {
      await retype(page, key, value);
      assert.ok(await eventually(async () => (await api(page, '/workspace')).terms[key] === value), `${key} saved`);
    }
    const saved = (await api(page, '/workspace')).terms;
    assert.deepEqual(saved, { project: 'Job', projects: 'Jobs', task: 'Activity', tasks: 'Activities' });

    // The other tab, without a reload (the live hint). It is in the background: poll on a timer, not on frames.
    await other.waitForFunction(() => {
      const labels = [...document.querySelectorAll('.nav-item, .gs-nav-row')].map((el) => el.textContent.trim());
      return labels.includes('Jobs') && labels.includes('Activities');
    }, { polling: 250 });
    await other.waitForFunction(() => document.body.innerText.includes('New activity'), { polling: 250 });

    await page.goto(BASE_URL + '/projects', { waitUntil: 'networkidle0' });
    assert.ok((await navLabels(page)).includes('Jobs'));
    await page.waitForFunction(() => document.body.innerText.includes('New job'));
    // The Projects shell and Kanban (CD-564): the sidebar's and top bar's name, the empty columns.
    assert.equal(await page.$eval('[data-testid=projects-sidebar] .gs-side-who b', (el) => el.textContent), 'Jobs');
    assert.equal(await page.$eval('.gs-topbar h1', (el) => el.textContent), 'Jobs');
    await page.waitForFunction(() => document.querySelector('[data-testid=projects-column] .pl-empty')?.textContent === 'No jobs');
    assert.equal(await page.$eval('[data-testid=projects-new]', (el) => el.textContent), 'New job');
  });

  step('the On hold dialog and the limits message use the new words, on the Tasks board and the Task page (CD-567, CD-566)', async () => {
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Terms Works' }) });
    const [type] = await api(page, '/project-types');
    const me = (await api(page, '/people/access')).employeeId;
    const project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Terms fit-out', projectTypeId: type.id, companyId: company.id }) });
    const task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Terms survey', estimateHours: 4 }) });
    await api(page, `/tasks/${task.id}/assignees`, { method: 'POST', body: JSON.stringify({ employeeIds: [me], hourLimits: { [me]: 3 } }) });
    const holdText = () => page.$eval('[data-testid=hold-dialog]', (el) => el.textContent);
    const noTaskWord = (text) => assert.doesNotMatch(text, /\btasks?\b/i, `no "task" in: ${text}`);

    // The Tasks board: a drop on On hold asks why (HTML5 drag and drop, as the browser fires it).
    await page.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
    await page.waitForSelector(`[data-testid=task-card][data-task="T-${task.number}"]`);
    await page.evaluate((id) => {
      const src = document.querySelector(`[data-testid=task-card][data-task="${id}"]`);
      const dst = document.querySelector('[data-testid=task-column][data-column="On hold"]');
      const dataTransfer = new DataTransfer();
      src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
      dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }));
      dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      src.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
    }, `T-${task.number}`);
    await page.waitForSelector('[data-testid=hold-dialog]');
    noTaskWord(await holdText());
    assert.match(await holdText(), /The activity stays with its assignee\./);
    await click(page, '[data-testid=hold-dialog] button::-p-text(Cancel)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=hold-dialog]'));

    // The Task page: the same dialog from the status bar.
    await page.goto(BASE_URL + '/tasks/' + task.id, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=task-status-bar] button[title="Move to On hold"]');
    await page.waitForSelector('[data-testid=hold-dialog]');
    noTaskWord(await holdText());
    await click(page, '[data-testid=hold-reasons] button::-p-text(Waiting for the client)');
    await click(page, '[data-testid=confirm-hold]');
    await page.waitForSelector('[data-testid=hold-box]');

    // An estimate below the limits is refused in the workspace's word, on the Task page (its own check, a toast) and by
    // the API, in the same words (CD-566).
    const limitsText = 'The limits on this activity add up to 3 h. Lower them first, or keep the estimate at 3 h or more.';
    await waitForToastToClear(page);
    await page.$eval('[data-testid=task-estimate]', (el) => el.select());
    await page.type('[data-testid=task-estimate]', '2');
    await page.$eval('[data-testid=task-estimate]', (el) => el.blur());
    await page.waitForFunction((text) => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(text)), {}, limitsText);
    await page.waitForFunction(() => document.querySelector('[data-testid=task-estimate]')?.value === '4');
    await assert.rejects(
      api(page, '/tasks/' + task.id, { method: 'PATCH', body: JSON.stringify({ estimateHours: 2 }) }),
      /400 .*The limits on this activity add up to 3 h\. Lower them first, or keep the estimate at 3 h or more\./,
    );
  });

  step('Reset brings back Project and Task', async () => {
    await openNames(page);
    await click(page, '[data-testid=reset-terms]');
    await page.waitForFunction(() => document.querySelector('[data-testid=term-project]')?.value === 'Project' && document.querySelector('[data-testid=term-task]')?.value === 'Task');
    assert.ok(await eventually(async () => (await api(page, '/workspace')).terms.task === 'Task'), 'reset saved');
    assert.deepEqual((await api(page, '/workspace')).terms, { project: 'Project', projects: 'Projects', task: 'Task', tasks: 'Tasks' });
    await other.waitForFunction(() => [...document.querySelectorAll('.nav-item, .gs-nav-row')].some((el) => el.textContent.trim() === 'Tasks'), { polling: 250 });
  });
});
