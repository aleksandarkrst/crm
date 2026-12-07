// A task's checklist, files and comments (CD-270, design v2 §4): items added with Add and Enter,
// "N of M", ticking and removing; "New file" on the task, shown in the project's Documents tab as
// "Linked to: T-1"; a comment posted and deleted, with the empty texts.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api, BASE_URL, click, newUserWithWorkspace, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

const FILES_HIDDEN = "a task's Files tab is hidden since CD-566 (Aleksandar, 6 Dec) until it comes back";

describe('task notes', () => {
  const browser = useBrowser();
  const step = steps(browser, 'task-notes');
  let page;
  let project;
  let task;

  step('sets up a task', async () => {
    page = await browser.person('nora');
    await newUserWithWorkspace(page, { label: 'notes', name: 'Nora Notes', workspace: 'Notes Co' });
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Northwind' }) });
    const [type] = await api(page, '/project-types');
    project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Fit-out', projectTypeId: type.id, companyId: company.id }) });
    task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Survey' }) });
    await page.goto(BASE_URL + '/tasks/' + task.id, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=checklist]');
  });

  step('the checklist: Enter adds, "N of M done", tick, remove (glass since CD-566)', async () => {
    await page.type('[data-testid=checklist-input]', 'Measure the roof');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=checklist-item]').length === 1);
    await page.type('[data-testid=checklist-input]', 'Photograph the units');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=checklist-count]')?.textContent === '0 of 2 done');
    await click(page, '[data-testid=checklist-item] [role=checkbox]');
    await page.waitForFunction(() => document.querySelector('[data-testid=checklist-count]')?.textContent === '1 of 2 done');
    assert.equal(await page.$eval('[data-testid=checklist-item] input', (el) => getComputedStyle(el).textDecorationLine), 'line-through');
    // The "Add an item" row comes after the items: remove the last item by its own button.
    await (await page.$$('[data-testid=checklist-item] button[aria-label^=Remove]')).at(-1).click();
    await page.waitForFunction(() => document.querySelector('[data-testid=checklist-count]')?.textContent === '1 of 1 done');
    assert.deepEqual((await api(page, `/tasks/${task.id}/checklist`)).map((i) => [i.text, i.done]), [['Measure the roof', true]]);
  });

  step('the Files tab is hidden (CD-566, round 3): no tab, and ?tab=files opens Overview', async () => {
    await page.goto(BASE_URL + '/tasks/' + task.id + '?tab=files', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=checklist]');
    assert.equal(await page.$('[data-testid=task-tab-files]'), null);
    assert.equal(await page.$('[data-testid=task-files]'), null);
  });

  // The Files tab is commented out (Aleksandar's local check of CD-566, round 3); this step waits, skipped, for it.
  step.skip('"New file" adds a file to the task, and the Documents tab links it to T-1', FILES_HIDDEN, async () => {
    await click(page, '[data-testid=task-tab-files]');
    await page.waitForSelector('[data-testid=task-files]');
    assert.match(await page.$eval('[data-testid=task-files]', (el) => el.textContent), /No files yet\. Files you add here also appear in the project's Documents\./);
    const path = join(tmpdir(), `survey-${Date.now()}.pdf`);
    await writeFile(path, '%PDF-1.4 survey');
    await waitForToastToClear(page);
    const input = await page.waitForSelector('[data-testid=task-file-input]');
    await input.uploadFile(path);
    await page.waitForSelector('[data-testid=task-file]');
    assert.match(await page.$eval('[data-testid=task-file] .file-tile', (el) => el.textContent), /PDF/);
    // The project's Documents tab is commented out (CD-565): the file is the project's, linked to T-1.
    const files = await api(page, '/projects/' + project.id + '/files');
    assert.equal(files.length, 1);
    assert.equal(files[0].taskId, task.id);
  });

  step('comments: the empty text, post one, delete it', async () => {
    await page.goto(BASE_URL + '/tasks/' + task.id, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=task-tab-comments]');
    await page.waitForFunction(() => document.querySelector('[data-testid=task-comments]')?.textContent.includes('No comments yet.'));
    await page.type('[data-testid=comment-input]', 'Roof access is booked for Tuesday.');
    await click(page, '[data-testid=comment-send]');
    await page.waitForSelector('[data-testid=task-comment]');
    assert.match(await page.$eval('[data-testid=task-comment]', (el) => el.textContent), /Nora Notes.*Roof access is booked for Tuesday\./);
    await click(page, '[data-testid=task-comment] button[aria-label="Delete comment"]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=task-comment]'));
  });
});
