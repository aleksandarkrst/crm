// Tasks (CD-283, design v2 §2–4; glass since CD-566 and CD-567): the Tasks sidebar item, New task from the
// Tasks page, "+" and a project's Plan tab, the Kanban (drag to change the status; On hold asks why; no
// table since CD-567), the task page (name, status bar, Mark done / Reopen, the On hold box, People and
// hours, Activity), the project's Plan tab and its Open tasks tile, Ctrl/⌘K, the "Task assignments"
// setting and the task page at 375 px.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, clickButton, email, eventually, finishOnboarding, newUserWithWorkspace, pickGlassDate, signIn, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

/** HTML5 drag and drop, as the browser fires it (Puppeteer's mouse doesn't start a native drag). */
async function htmlDrag(page, from, to) {
  await page.evaluate(
    (f, t) => {
      const src = document.querySelector(f);
      const dst = document.querySelector(t);
      const dataTransfer = new DataTransfer();
      src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
      dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }));
      dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      src.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
    },
    from,
    to,
  );
}
const card = (id) => `[data-testid=task-card][data-task="${id}"]`;
const column = (name) => `[data-testid=task-column][data-column="${name}"]`;
const inColumn = (page, name, id) => page.waitForFunction((c, k) => !!document.querySelector(c)?.querySelector(k), {}, column(name), card(id));

describe('tasks', () => {
  const browser = useBrowser();
  const step = steps(browser, 'tasks');
  let page;
  let project;
  let firstId;
  let me;

  step('sets up a project of a company', async () => {
    page = await browser.person('tara');
    await newUserWithWorkspace(page, { label: 'tasks', name: 'Tara Tasks', workspace: 'Tasks Co' });
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Northwind' }) });
    const [type] = await api(page, '/project-types');
    me = (await api(page, '/people/access')).employeeId;
    project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Warehouse fit-out', projectTypeId: type.id, companyId: company.id }) });
  });

  step('the Projects sidebar has Tasks; New task adds one to the To do column', async () => {
    await page.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
    await page.waitForSelector('a[href="/tasks"]');
    await page.waitForSelector('[data-testid=task-board]');
    assert.deepEqual(await page.$$eval('[data-testid=task-column]', (els) => els.map((el) => el.getAttribute('data-column'))), ['To do', 'In progress', 'On hold', 'Done']);
    // Kanban only (CD-567): no view switch.
    assert.equal(await page.$('[data-testid=tasks-view-table]'), null);
    await click(page, '[data-testid=tasks-new]');
    await page.waitForSelector('[data-testid=task-name]');
    await page.type('[data-testid=task-name]', 'Survey report');
    // The glass sheet (board T-New): "[project], [company]".
    await chooseOption(page, '[data-testid=task-project]', 'Warehouse fit-out, Northwind');
    // The picker: the project team first (empty), then others; Tara is one of the others, ticked to start with, "(you)".
    await page.waitForSelector(`[data-testid=assign-list] label[data-employee="${me}"] input:checked`);
    assert.match(await page.$eval(`[data-testid=assign-list] label[data-employee="${me}"]`, (el) => el.textContent), /Tara Tasks \(you\)/);
    await pickGlassDate(page, 'task-due-input', '2026-10-20');
    // The Start is typed as dd.mm.yyyy (CD-568: the shared glass date field takes typing, not only the calendar).
    await page.click('[data-testid=task-start-input-input]');
    await page.keyboard.type('05.10.2026');
    await page.keyboard.press('Tab');
    assert.equal(await page.$eval('[data-testid=task-start-input-input]', (el) => el.value), '05.10.2026');
    await page.type('[data-testid=task-estimate-input]', '7.3');
    await page.waitForFunction(() => document.querySelector('[data-testid=create-task-submit]')?.disabled);
    await page.$eval('[data-testid=task-estimate-input]', (el) => (el.value = ''));
    await page.type('[data-testid=task-estimate-input]', '2.5');
    await click(page, '[data-testid=create-task-submit]');
    await page.waitForSelector(card('T-1'));
    await inColumn(page, 'To do', 'T-1');
    const [task] = await api(page, '/tasks');
    firstId = task.id;
    assert.equal(task.estimateHours, 2.5);
    assert.equal(task.startDate, '2026-10-05');
    assert.deepEqual(
      task.assignees.map((a) => a.name),
      ['Tara Tasks'],
    );
  });

  step('dragging a card changes its status; On hold asks why first', async () => {
    await waitForToastToClear(page);
    // A card that can be dragged grabs (CD-568: only those do).
    assert.deepEqual(await page.$eval(card('T-1'), (el) => [el.getAttribute('draggable'), getComputedStyle(el).cursor]), ['true', 'grab']);
    await htmlDrag(page, card('T-1'), column('In progress'));
    await inColumn(page, 'In progress', 'T-1');
    assert.equal((await api(page, '/tasks/' + firstId)).status, 'in_progress');
    await htmlDrag(page, card('T-1'), column('On hold'));
    await page.waitForSelector('[data-testid=hold-reasons]');
    assert.ok(await page.$eval('[data-testid=confirm-hold]', (el) => el.disabled), 'Put on hold waits for a reason');
    await click(page, '[data-testid=hold-reasons] button::-p-text(Waiting for the client)');
    await click(page, '[data-testid=confirm-hold]');
    await inColumn(page, 'On hold', 'T-1');
    await page.waitForFunction((c) => document.querySelector(c)?.textContent.includes('Waiting for the client'), {}, card('T-1'));
    assert.equal((await api(page, '/tasks/' + firstId)).onHoldReason, 'Waiting for the client');
  });

  // The Table view went with CD-567 (Kanban only); its status change is the Task page's status bar (CD-566 took the
  // Status select out of Details).
  step('the Task page sets the status from its status bar', async () => {
    await page.goto(BASE_URL + '/tasks/' + firstId, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=task-status-bar] button[title="Move to In progress"]');
    await eventually(async () => (await api(page, '/tasks/' + firstId)).status === 'in_progress');
  });

  step('the task page: name, status bar, Mark done / Reopen, On hold box, history', async () => {
    await page.goto(BASE_URL + '/tasks/' + firstId, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=task-page]');
    // The glass page (CD-566): "Tasks / T-1" and the name, no meta line under it (Aleksandar's local check): the
    // project is on the Project card, the status in the status bar, the due date in Details.
    assert.equal(await page.$eval('.cp-crumb', (el) => el.textContent), 'Tasks/T-1');
    assert.equal(await page.$('[data-testid=task-meta]'), null);
    assert.match(await page.$eval('[data-testid=task-project-card]', (el) => el.textContent), /Warehouse fit-out/);
    // ⋯ is the glass dropdown: Move to another project, a divider, Delete task in red; Escape closes it.
    await click(page, '[data-testid=task-menu]');
    await page.waitForSelector('[data-testid=task-menu-sheet]');
    assert.deepEqual(await page.$$eval('[data-testid=task-menu-sheet] > *', (els) => els.map((el) => el.dataset.testid ?? el.className)), ['move-task', 'glm-sep', 'delete-task']);
    assert.match(await page.$eval('[data-testid=delete-task]', (el) => el.className), /\bred\b/);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=task-menu-sheet]'));
    // The tabs, and Details, Project and Company on the right.
    // Files is hidden (round 3).
    assert.deepEqual(await page.$$eval('[role=tab]', (els) => els.map((el) => el.textContent)), ['Overview', 'People and hours', 'Time', 'Comments', 'Activity']);
    // Details has no Status select (the status bar) and no Assignees (People and hours), round 3.
    assert.equal(await page.$('[data-testid=task-details] [data-testid=task-status-select]'), null);
    assert.equal(await page.$('[data-testid=task-assignees]'), null);
    // Nor Stage (CD-566): Details is Start, Due and Estimate.
    assert.equal(await page.$('[data-testid=task-stage]'), null);
    assert.deepEqual(await page.$$eval('[data-testid=task-details] .pj-slabel', (els) => els.map((el) => el.textContent)), ['Start', 'Due', 'Estimate, h']);
    for (const card of ['task-details', 'task-project-card', 'task-company-card']) assert.ok(await page.$(`aside [data-testid=${card}]`), card);
    await page.$eval('[data-testid=task-title]', (el) => el.select());
    await page.type('[data-testid=task-title]', 'Survey report and unit sizing');
    await page.keyboard.press('Enter');
    await eventually(async () => (await api(page, '/tasks/' + firstId)).name === 'Survey report and unit sizing');

    await waitForToastToClear(page);
    await click(page, '[data-testid=mark-done]');
    await page.waitForSelector('[data-testid=reopen-task]');
    await click(page, '[data-testid=reopen-task]');
    await page.waitForSelector('[data-testid=mark-done]');
    await click(page, '[data-testid=task-status-bar] button[title="Move to On hold"]');
    // The Task page offers the same reasons as the board: "Waiting for another task" is gone (CD-567).
    await page.waitForSelector('[data-testid=hold-reasons]');
    assert.deepEqual(await page.$$eval('[data-testid=hold-reasons] button', (els) => els.map((b) => b.textContent)), ['Waiting for the client', 'Waiting for access or keys', 'Assignee unavailable', 'Other']);
    await click(page, '[data-testid=hold-reasons] button::-p-text(Assignee unavailable)');
    await click(page, '[data-testid=confirm-hold]');
    await page.waitForSelector('[data-testid=hold-box]');
    // History is the Activity tab (CD-566).
    await click(page, '[data-testid=task-tab-activity]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=change-row]')].some((r) => r.textContent.includes('Name: “Survey report” → “Survey report and unit sizing”')));
    await click(page, '[data-testid=task-tab-overview]');
  });

  step('assignees: take someone off and add them back from the picker (People and hours)', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=task-tab-people]');
    await click(page, '[data-testid=people-hours] button[aria-label="Take Tara Tasks off the task"]');
    await page.waitForFunction((id) => !document.querySelector(`[data-testid=hours-row][data-employee="${id}"]`), {}, me);
    await click(page, '[data-testid=people-add]');
    await page.waitForSelector('[data-testid=assign-list] label');
    await click(page, `[data-testid=assign-list] label[data-employee="${me}"] input`);
    await click(page, '[data-testid=assign-submit]');
    await page.waitForSelector(`[data-testid=hours-row][data-employee="${me}"]`);
    await page.waitForFunction(() => document.body.innerText.includes("You're on T-1"));
  });

  step("the project's Plan tab: New task with the project fixed, bands by stage; Overview's Open tasks tile", async () => {
    await page.goto(BASE_URL + '/projects/' + project.id, { waitUntil: 'networkidle0' });
    // Overview's KPIs (CD-565): one open task, none done.
    await page.waitForFunction(() => document.querySelector('[data-testid=kpi-open-tasks]')?.textContent.includes('1'));
    await click(page, '[data-testid=project-tab-plan]');
    await page.waitForSelector('[data-testid=plan-row]');
    await click(page, '[data-testid=plan-new-task]');
    await page.waitForSelector('[data-testid=task-project-fixed]');
    await page.waitForFunction(() => document.querySelector('[data-testid=task-project-fixed]')?.value === 'Warehouse fit-out, Northwind');
    await page.type('[data-testid=task-name]', 'Order units');
    await click(page, '[data-testid=create-task-submit]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=plan-row]').length === 2);
    assert.equal(await page.$eval('[data-testid=project-tab-plan]', (el) => el.textContent), 'Plan2');
    assert.deepEqual(await page.$$eval('[data-testid=plan-band]', (els) => els.map((el) => el.getAttribute('data-stage'))), ['Planning']);
    // The band row is the stage alone, no count (CD-565 approval).
    assert.equal(await page.$eval('[data-testid=plan-band] .pj-band', (el) => el.textContent), 'Planning');
    // The Plan is a table only (CD-565): no view switch, no Kanban or Gantt. A task's stage changes on its
    // page; here through the API, and the plan shows it in its band without a reload.
    assert.equal(await page.$('[data-testid=plan-view-kanban]'), null);
    const [type] = await api(page, '/project-types');
    const t2 = (await api(page, '/tasks?projectId=' + project.id)).find((t) => t.number === 2);
    await api(page, '/tasks/' + t2.id, { method: 'PATCH', body: JSON.stringify({ stageId: type.stages.find((st) => st.name === 'In progress').id }) });
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=plan-band]')].map((el) => el.getAttribute('data-stage')).join() === 'Planning,In progress');
    assert.equal((await api(page, '/tasks/' + t2.id)).stageName, 'In progress');
  });

  step('"+" in Projects offers Task (K); Ctrl/⌘K finds a task by its ID', async () => {
    await page.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=new-menu]');
    assert.deepEqual(await page.$$eval('.new-menu-pop [role=menuitem]', (els) => els.map((el) => el.getAttribute('data-testid'))), ['new-project', 'new-project-task', 'new-work-order']);
    await page.keyboard.press('k');
    await page.waitForSelector('[data-testid=task-project]');
    await click(page, 'button::-p-text(Cancel)');
    await page.keyboard.down('Control');
    await page.keyboard.press('k');
    await page.keyboard.up('Control');
    await page.waitForSelector('[data-testid=palette-input]');
    await page.type('[data-testid=palette-input]', 'T-2');
    await page.waitForFunction(() => document.querySelector('[data-group=Tasks]')?.textContent.includes('T-2 · Order units'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.pathname.startsWith('/tasks/') && !!document.querySelector('[data-testid=task-page]'));
  });

  step('Profile settings → Notifications has "Task assignments"', async () => {
    await page.goto(BASE_URL + '/settings/notifications', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('Task assignments'));
  });

  step('the task page fits a 375 px screen', async () => {
    await page.setViewport({ width: 375, height: 800 });
    await page.goto(BASE_URL + '/tasks/' + firstId, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=task-details]');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scrolling');
    await page.setViewport({ width: 1280, height: 860 });
  });

  // Review of #280 (CD-568): editing a typed date must not save the dates it passes through, and Escape drops the edit.
  step('the task page: editing Due saves only a whole dd.mm.yyyy; Escape puts the saved date back', async () => {
    await api(page, '/tasks/' + firstId, { method: 'PATCH', body: JSON.stringify({ startDate: '2027-03-05', dueDate: '2027-03-20' }) });
    await page.goto(BASE_URL + '/tasks/' + firstId, { waitUntil: 'networkidle0' });
    const due = '[data-testid=task-due-input]';
    await page.waitForFunction((sel) => document.querySelector(sel)?.value === '20.03.2027', {}, due);
    const saved = async () => (await api(page, '/tasks/' + firstId)).dueDate;
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    // Backspace after "20": the text reads 2.03.2027, a real date before the start. Nothing is sent (the API
    // would refuse it, so the saved date alone can't show the attempt).
    const patches = [];
    const onRequest = (r) => r.method() === 'PATCH' && r.url().includes('/api/tasks/') && patches.push(r.postData());
    page.on('request', onRequest);
    await page.click(due);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    assert.equal(await page.$eval(due, (el) => el.value), '2.03.2027');
    await pause(1200);
    assert.deepEqual(patches, [], 'the in-between 2.03.2027 is not sent');
    assert.equal(await saved(), '2027-03-20');
    // Escape drops the edit; leaving the field afterwards saves nothing.
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval(due, (el) => el.value), '20.03.2027');
    await page.click('[data-testid=task-details]');
    await pause(1200);
    assert.equal(await saved(), '2027-03-20', 'Escape kept the saved date');
    page.off('request', onRequest);
    assert.deepEqual(patches, [], 'no save while editing, none after Escape');
    // A whole dd.mm.yyyy saves as it is typed; a short one waits for Enter.
    await page.click(due);
    await page.$eval(due, (el) => el.select());
    await page.keyboard.type('28.03.2027');
    assert.ok(await eventually(async () => (await saved()) === '2027-03-28'), 'a whole date saves while typing');
    await page.$eval(due, (el) => el.select());
    await page.keyboard.type('1.4.2027');
    await pause(800);
    assert.equal(await saved(), '2027-03-28', 'a short date waits');
    await page.keyboard.press('Enter');
    assert.ok(await eventually(async () => (await saved()) === '2027-04-01'), 'saved on Enter');
  });

  // CD-566 QA on staging: a read-only task (an indirect manager of the assignee, task-access.ts) showed Start and
  // Due as ISO ("2026-10-08"); they read dd.mm.yyyy like the fields the others edit.
  step('a read-only task shows Start and Due as dd.mm.yyyy', async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('tasks-boss'), role: 'member' }) });
    const boss = await browser.person('tasks-boss');
    await boss.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(boss, email('tasks-boss'), 'Bora Boss');
    await clickButton(boss, 'Accept and join');
    await finishOnboarding(boss);
    // Bora → Lena → Vuk: Bora is Vuk's indirect manager, so he reads Vuk's task without changing it.
    const invited = async (label, managerId) => {
      const { invitation } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(label), role: 'member' }) });
      await api(page, `/people/employees/${invitation.employeeId}`, { method: 'PATCH', body: JSON.stringify({ managerId }) });
      return invitation.employeeId;
    };
    const lena = await invited('tasks-lena', (await api(boss, '/people/access')).employeeId);
    const vuk = await invited('tasks-vuk', lena);
    const task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Seal the roof vents', assigneeIds: [vuk], startDate: '2026-10-08', dueDate: '2026-10-21' }) });
    await boss.goto(BASE_URL + '/tasks/' + task.id, { waitUntil: 'networkidle0' });
    await boss.waitForSelector('[data-testid=task-details] [data-testid=task-due]');
    assert.equal(await boss.$('[data-testid=task-due-input]'), null, 'no date field to edit');
    assert.equal(await boss.$eval('[data-testid=task-start]', (el) => el.textContent), '08.10.2026');
    assert.equal(await boss.$eval('[data-testid=task-due]', (el) => el.textContent), '21.10.2026');
  });
});
