// Projects (CD-234, CD-144 TC 1, 5, 16): create from a company page, the company's Projects tab,
// the "+" menu ("Deal task" T, "Project" J), the Projects board and list, the project page (health,
// cancel with a reason, reopen, another company clears the deal), Ctrl/⌘K, the workspace setting
// and delete.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, chooseOption, createReadyCompany, BASE_URL, click, clickButton, confirmGlass, email, eventually, finishOnboarding, newUserWithWorkspace, setValue, signIn, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

const TABS_HIDDEN = "a project's Documents and Communication tabs are hidden since CD-565 (Aleksandar, 6 Dec) until they come back";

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

describe('projects', () => {
  const browser = useBrowser();
  const step = steps(browser, 'projects');
  let page;
  let acme;
  let beta;
  let dealId;
  let projectId;

  step('sets up two companies and a won opportunity of the first', async () => {
    page = await browser.person('pia');
    await newUserWithWorkspace(page, { label: 'projects', name: 'Pia Projects', workspace: 'Projects Co' });
    const [funnel] = await api(page, '/crm/funnels');
    acme = { id: await createReadyCompany(page, 'Acme') };
    beta = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Beta' }) });
    const deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Acme service opportunity', funnelId: funnel.id, companyId: acme.id }) });
    await api(page, `/crm/deals/${deal.id}/move`, { method: 'POST', body: JSON.stringify({ stageId: funnel.stages.find((s) => s.isWon).id }) });
    dealId = deal.id;
  });

  /** Opens one of the company page's tabs (CD-534, 28 Nov boards): Details, Contacts, Opportunities, Meetings, Tasks, Projects, History. */
  const openCompanyTab = async (key) => {
    await click(page, `[data-testid=tab-${key}]`);
    await page.waitForFunction((key) => document.querySelector(`[data-testid=tab-${key}]`)?.getAttribute('aria-selected') === 'true', {}, key);
  };

  step('the company page has an empty Projects tab; "+" → Project starts a project for it (TC 1)', async () => {
    await page.goto(BASE_URL + '/companies/' + acme.id, { waitUntil: 'networkidle0' });
    // Projects are a tab since CD-534 (board C-Company, 28 Nov), with its count; empty, it says where a project comes from.
    await page.waitForFunction(() => /^Projects\s*0$/.test(document.querySelector('[data-testid=tab-projects]')?.innerText ?? ''));
    await openCompanyTab('projects');
    await page.waitForFunction(() => document.querySelector('[data-testid=projects-empty]')?.innerText.includes('No projects yet'));
    assert.match(await page.$eval('[data-testid=projects-empty]', (el) => el.innerText), /A project starts here when an opportunity with Acme is won\./);
    // The tab has no "+" of its own (the board): the header's "+" → Project starts one with the company fixed.
    await click(page, '[data-testid=new-menu]');
    await click(page, '[data-testid=new-project]');
    await page.waitForSelector('[data-testid=project-company-fixed]');
    assert.equal(await page.$eval('[data-testid=project-company-fixed]', (el) => el.value), 'Acme');
    // The opportunity picker (glass since CD-564) offers the won opportunity, marked ", Won".
    await click(page, '[data-testid=project-deal]');
    await page.waitForSelector('.gs-menu [role=option]');
    const deals = await page.$$eval('.gs-menu [role=option]', (els) => els.map((el) => el.textContent.trim()));
    assert.deepEqual(deals, ['No opportunity', 'Acme service opportunity, Won']);
    await page.keyboard.press('Escape');
    await page.type('[data-testid=project-name]', 'Service 2026');
    await page.type('[data-testid=project-code]', 'SRV-26');
    await chooseOption(page, '[data-testid=project-deal]', 'Acme service opportunity, Won');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-type]')?.textContent.trim() === 'Client project');
    await click(page, '[data-testid=create-project-submit]');
    await page.waitForFunction(() => location.pathname.startsWith('/projects/'));
    projectId = page.url().split('/projects/')[1];
    await page.waitForSelector('[data-testid=project-page]');
    const p = await api(page, '/projects/' + projectId);
    assert.equal(p.companyName, 'Acme');
    assert.equal(p.code, 'SRV-26');
    assert.equal(p.dealId, dealId);

    // Back on the company, the Projects tab counts it and lists it: code and name, then its stage, lead and opportunity.
    await page.goto(BASE_URL + '/companies/' + acme.id, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => /^Projects\s*1$/.test(document.querySelector('[data-testid=tab-projects]')?.innerText ?? ''));
    await openCompanyTab('projects');
    await page.waitForFunction(() => document.querySelector('[data-testid=company-project]')?.innerText.includes('SRV-26, Service 2026'));
    const row = await page.$eval('[data-testid=company-project]', (el) => el.innerText);
    assert.match(row, /Pia Projects/);
    assert.match(row, /from Acme service opportunity/);
    assert.match(row, /In progress/);
    assert.equal(await page.$eval('[data-testid=company-project]', (el) => el.getAttribute('href')), '/projects/' + projectId);
  });

  step('the "+" menu has "Opportunity task" (T) and "Project" (J); J opens New project (TC 16)', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=new-menu]');
    const items = await page.$$eval('.new-menu-pop [role=menuitem]', (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
    assert.ok(items.some((t) => /^Opportunity task/.test(t) && /\bT$/.test(t)), items.join(' | '));
    assert.ok(items.some((t) => /^Project/.test(t) && /\bJ$/.test(t)), items.join(' | '));
    await page.keyboard.press('j');
    await page.waitForSelector('[data-testid=project-company]');
    assert.equal(await page.$eval('[data-testid=new-project-dialog] h2', (el) => el.textContent), 'New project');
    await clickButton(page, 'Cancel');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-project-dialog]'));
  });

  step('the Projects module has its own "+" menu, search and Ctrl/⌘K order (CD-229)', async () => {
    // TC 1: the switcher opens the board.
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.keyboard.down('Control');
    await page.keyboard.press('j');
    await page.keyboard.up('Control');
    await click(page, '[data-testid=module-switcher-pop] [data-module=projects]');
    await page.waitForFunction(() => location.pathname === '/projects');
    // Projects is in the glass shell (CD-564): its own sidebar, Projects lit.
    await page.waitForFunction(() => document.querySelector('[data-testid=projects-sidebar] .gs-nav-row.on')?.textContent === 'Projects');
    await page.waitForFunction(() => document.querySelector('.search-trigger-text')?.textContent === 'Search projects, tasks, opportunities');
    // "+" is "Create in Projects": Project, Task (CD-283) and Work order (CD-265).
    await click(page, '[data-testid=new-menu]');
    assert.match(await page.$eval('.new-menu-pop', (el) => el.textContent), /Create in Projects/);
    assert.deepEqual(await page.$$eval('.new-menu-pop [role=menuitem]', (els) => els.map((el) => el.getAttribute('data-testid'))), ['new-project', 'new-project-task', 'new-work-order']);
    await page.keyboard.press('Escape');
    // Ctrl/⌘K: the Create group starts with Project.
    await page.keyboard.down('Control');
    await page.keyboard.press('k');
    await page.keyboard.up('Control');
    await page.waitForSelector('[data-testid=palette-input]');
    assert.equal(await page.$eval('[data-group=Create] .search-item-title', (el) => el.textContent), 'Create project');
    await page.keyboard.press('Escape');
  });

  step('the Projects board shows it in its stage, code first (Kanban only since CD-564)', async () => {
    await page.goto(BASE_URL + '/projects', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=projects-board]');
    await page.waitForFunction(() => document.querySelector('[data-testid=projects-column][data-stage=Planning]')?.innerText.includes('Service 2026'));
    const card = await page.$eval('[data-testid=projects-column][data-stage=Planning] [data-testid=project-card]', (el) => el.innerText);
    assert.match(card, /SRV-26, Service 2026/);
    assert.doesNotMatch(card, /·/);
  });

  step('the lead drags a project to another stage and it stays; a member who is not the lead gets the toast (CD-564)', async () => {
    const column = (stage) => `[data-testid=projects-column][data-stage="${stage}"]`;
    const inColumn = (p, stage) => p.waitForFunction((sel) => document.querySelector(sel)?.innerText.includes('Service 2026'), {}, column(stage));
    await waitForToastToClear(page).catch(() => {});
    await htmlDrag(page, `${column('Planning')} [data-testid=project-card]`, column('In progress'));
    await page.waitForFunction(() => /Service 2026 moved to In progress/.test(document.querySelector('.toast')?.textContent ?? ''));
    await page.reload({ waitUntil: 'networkidle0' });
    await inColumn(page, 'In progress');
    assert.equal((await api(page, '/projects/' + projectId)).stageName, 'In progress');

    // A member who isn't the lead: the card stays and the toast says who may move it.
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('projects-member'), role: 'member' }) });
    const member = await browser.person('projects-member');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('projects-member'), 'Milo Member');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    await member.goto(BASE_URL + '/projects', { waitUntil: 'networkidle0' });
    await inColumn(member, 'In progress');
    // An open project can be dragged by anyone (the toast says who may move it, CD-564), so it grabs (CD-568).
    assert.deepEqual(await member.$eval(`${column('In progress')} [data-testid=project-card]`, (el) => [el.getAttribute('draggable'), getComputedStyle(el).cursor]), ['true', 'grab']);
    await htmlDrag(member, `${column('In progress')} [data-testid=project-card]`, column('Planning'));
    await member.waitForFunction(() => /Only the project lead, owners and admins can move this project/.test(document.querySelector('.toast')?.textContent ?? ''));
    await inColumn(member, 'In progress');
    assert.equal((await api(page, '/projects/' + projectId)).stageName, 'In progress');

    // Back to Planning for the steps after.
    await waitForToastToClear(page).catch(() => {});
    await htmlDrag(page, `${column('In progress')} [data-testid=project-card]`, column('Planning'));
    assert.ok(await eventually(async () => (await api(page, '/projects/' + projectId)).stageName === 'Planning'));
  });

  step('a won opportunity without a project gets the hint; its button opens New project from that opportunity (CD-564)', async () => {
    const [funnel] = await api(page, '/crm/funnels');
    const deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Acme maintenance', funnelId: funnel.id, companyId: acme.id }) });
    await api(page, `/crm/deals/${deal.id}/move`, { method: 'POST', body: JSON.stringify({ stageId: funnel.stages.find((s) => s.isWon).id }) });
    await page.goto(BASE_URL + '/projects', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=won-without-project]');
    assert.match(await page.$eval('[data-testid=won-without-project]', (el) => el.innerText), /1 won opportunity has no project yet: Acme, Acme maintenance/);
    await click(page, '[data-testid=won-without-project-new]');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-project-dialog] h2')?.textContent === 'New project from opportunity');
    assert.match(await page.$eval('[data-testid=project-deal-summary]', (el) => el.textContent), /^Acme, Acme maintenance/);
    await clickButton(page, 'Cancel');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-project-dialog]'));
  });

  step('Ctrl/⌘K finds the project by its code', async () => {
    await page.keyboard.down('Control');
    await page.keyboard.press('k');
    await page.keyboard.up('Control');
    await page.waitForSelector('[data-testid=palette-input]');
    await page.type('[data-testid=palette-input]', 'srv-26');
    await page.waitForFunction(() => document.querySelector('[data-group=Projects]')?.innerText.includes('Service 2026'));
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => location.pathname === '/projects/' + id, {}, projectId);
  });

  step('the project page (glass, CD-565): breadcrumb, no meta line, right-hand cards, tabs, KPI tiles', async () => {
    await page.waitForSelector('[data-testid=project-page]');
    assert.equal(await page.$eval('.cp-crumb', (el) => el.textContent), 'Projects/Service 2026');
    // No meta line under the name, and the status card is the stage bar only (Aleksandar's local check, CD-565).
    for (const gone of ['project-meta', 'project-progress']) assert.equal(await page.$(`[data-testid=${gone}]`), null, gone);
    // The tabs are Overview, Plan, Team, Report, Activity; Communication and Documents are gone (commented out).
    assert.deepEqual(await page.$$eval('[role=tab]', (els) => els.map((el) => el.getAttribute('data-testid'))), ['project-tab-overview', 'project-tab-plan', 'project-tab-team', 'project-tab-report', 'project-tab-activity']);
    // Details, Company, Opportunity and Contacts on the right; no company select, no Overview drop zone (both commented out).
    for (const card of ['project-details', 'project-company-card', 'project-deal-card', 'project-contacts-card']) assert.ok(await page.$(`aside [data-testid=${card}]`), card);
    for (const gone of ['project-company-field', 'overview-drop']) assert.equal(await page.$(`[data-testid=${gone}]`), null, gone);
    assert.equal(await page.$eval('[data-testid=project-deal-title]', (el) => el.textContent), 'Acme service opportunity');
    assert.equal(await page.$eval('[data-testid=project-deal-tag]', (el) => el.textContent), 'Won');
    // Overview: six KPI tiles instead of Coming up (Aleksandar's local check, CD-565); Health is one of them, in its tag colour.
    assert.deepEqual(await page.$$eval('[data-testid=project-kpis] .cp-kpi-label', (els) => els.map((el) => el.textContent)), ['Health', 'Progress', 'Hours used', 'Open tasks', 'Work orders', 'Days left']);
    assert.equal(await page.$eval('[data-testid=kpi-health] .cp-kpi-value', (el) => `${el.textContent} ${el.className}`), 'On track cp-kpi-value ok');
    assert.equal(await page.$('[data-testid=coming-up]'), null);
    // The open tab is kept in the URL.
    await click(page, '[data-testid=project-tab-plan]');
    await page.waitForFunction(() => location.search === '?tab=plan');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('[data-testid=project-tab-plan]')?.getAttribute('aria-selected') === 'true');
    // Plan (round 3): the Tasks card and the Work orders card each carry their title and the same small secondary
    // button in their head; no "[N] tasks" line, no count in the Work orders title.
    await page.waitForSelector('[data-testid=project-work-orders] [data-testid=project-new-work-order]');
    assert.deepEqual(
      await page.$$eval('[data-testid=project-plan] .cp-card-head, [data-testid=project-work-orders] .cp-card-head', (els) => els.map((el) => [el.querySelector('h2').textContent, el.querySelector('button').className])),
      [['Tasks', 'gs-btn small'], ['Work orders', 'gs-btn small']],
    );
    await click(page, '[data-testid=project-tab-overview]');
  });

  step('the project page: health, cancel with a reason (Other takes a typed one), reopen', async () => {
    await chooseOption(page, '[data-testid=project-health]', 'At risk');
    assert.ok(await eventually(async () => (await api(page, '/projects/' + projectId)).health === 'at_risk'));
    await page.waitForFunction(() => document.querySelector('[data-testid=kpi-health] .cp-kpi-value')?.textContent === 'At risk');
    await waitForToastToClear(page).catch(() => {});
    // Cancel project is in the ⋯ menu (Aleksandar's local check, CD-565): Cancel, a divider, Delete in red; the header keeps Complete.
    assert.equal(await page.$('.cp-head [data-testid=cancel-project]'), null);
    await click(page, '[data-testid=project-menu]');
    await page.waitForSelector('.glm [data-testid=cancel-project]');
    assert.deepEqual(await page.$$eval('.glm > *', (els) => els.map((el) => el.dataset.testid ?? el.getAttribute('role'))), ['cancel-project', 'separator', 'delete-project']);
    assert.ok(await page.$eval('.glm [data-testid=delete-project]', (el) => el.classList.contains('red')));
    await click(page, '[data-testid=cancel-project]');
    await page.waitForSelector('[data-testid=cancel-reasons]');
    assert.ok(await page.$eval('[data-testid=confirm-cancel-project]', (el) => el.disabled), 'needs a reason');
    await click(page, '[data-testid=cancel-reasons] button::-p-text(Other)');
    assert.ok(await page.$eval('[data-testid=confirm-cancel-project]', (el) => el.disabled), 'Other needs its text');
    await page.type('[data-testid=cancel-other]', 'The client merged with another company');
    await click(page, '[data-testid=confirm-cancel-project]');
    await page.waitForSelector('[data-testid=reopen-project]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-cancel-reason]')?.textContent === 'The client merged with another company');
    assert.equal(await page.$eval('[data-testid=project-closed-tag]', (el) => el.textContent), 'Cancelled');
    // A closed project's ⋯ has Delete only; owners see it, Cancel is gone.
    await click(page, '[data-testid=project-menu]');
    assert.deepEqual(await page.$$eval('.glm [role=menuitem]', (els) => els.map((el) => el.dataset.testid)), ['delete-project']);
    await page.keyboard.press('Escape');
    const cancelled = await api(page, '/projects/' + projectId);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.cancelReason, 'The client merged with another company');
    // A closed project: the stage bar is off, and Plan has no New task or New work order.
    assert.ok(await page.$$eval('[data-testid=project-stage-bar] button', (els) => els.every((el) => el.disabled)));
    await click(page, '[data-testid=reopen-project]');
    await page.waitForSelector('[data-testid=complete-project]');
    assert.equal((await api(page, '/projects/' + projectId)).status, 'open');
    await waitForToastToClear(page).catch(() => {});
    await click(page, '[data-testid=project-menu]');
    await click(page, '[data-testid=cancel-project]');
    await clickButton(page, 'Budget cut');
    await click(page, '[data-testid=confirm-cancel-project]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-cancel-reason]')?.textContent === 'Budget cut');
    await click(page, '[data-testid=reopen-project]');
    await page.waitForSelector('[data-testid=complete-project]');
  });

  step('budget and value edit inline; the Activity tab shows the changes (CD-565)', async () => {
    await page.click('[data-testid=project-budget]', { count: 3 });
    await page.keyboard.type('120');
    await page.keyboard.press('Enter');
    await page.click('[data-testid=project-value]', { count: 3 });
    await page.keyboard.type('48000');
    await page.keyboard.press('Enter');
    const p = await eventually(async () => {
      const x = await api(page, '/projects/' + projectId);
      return x.budgetHours === '120.0' && x.value === '48000.00' && x;
    });
    assert.ok(p, 'saved');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-value-text]')?.textContent === '€48,000');
    // The Hours used tile: hours against the budget.
    await page.waitForFunction(() => document.querySelector('[data-testid=kpi-hours] .cp-kpi-value')?.textContent === '0 of 120 h' && document.querySelector('[data-testid=kpi-hours] .cp-kpi-sub')?.textContent === '120 h left');
    // History left Overview: it is the Activity tab, "**Name** changed …".
    assert.equal(await page.$('[data-testid=project-overview] [data-testid=change-row]'), null);
    await click(page, '[data-testid=project-tab-activity]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=change-row] .cp-hist-text')].some((r) => /^Pia Projects changed Health: On track → At risk/.test(r.innerText)));
  });

  step('the Team tab: add people from the org chart, role, hours, load (CD-271)', async () => {
    await click(page, '[data-testid=project-tab-team]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-team]')?.innerText.includes('No one is on this project yet.'));
    await click(page, '[data-testid=add-people]');
    // The owner is an employee too (every member is, CD-226).
    await page.waitForFunction(() => document.querySelector('[data-testid=add-people-list]')?.innerText.includes('Pia Projects'));
    await click(page, '[data-testid=add-people-list] [role=checkbox]');
    await click(page, '[data-testid=add-people-submit]');
    await page.waitForSelector('[data-testid=team-row]');
    await page.click('[data-testid=team-row] input[aria-label="Project role"]');
    await page.keyboard.type('Project manager');
    await page.keyboard.press('Enter');
    await chooseOption(page, '[data-testid=team-row] [data-testid=team-hours]', '24 h');
    const member = await eventually(async () => {
      const [m] = await api(page, `/projects/${projectId}/members`);
      return m?.role === 'Project manager' && m.hoursPerWeek === 24 && m;
    });
    assert.ok(member, 'saved');
    await page.waitForFunction(() => document.querySelector('[data-testid=team-load]')?.textContent.includes('24 h of 40 h, 60%'));
    assert.equal(await page.$eval('[data-testid=project-tab-team]', (el) => el.textContent), 'Team1');
  });

  // CD-565: the Documents and Communication tabs are commented out (Aleksandar, 6 Dec); their steps wait,
  // skipped, for the tabs (CD-575). Take `.skip` off when they are back; the Documents step's folder select
  // is a glass dropdown by then (chooseOption). Two checks of "the project page (glass, CD-565)" step above
  // fail with them and change then too: the tabs' deepEqual at :207 (add Communication and Documents) and
  // 'overview-drop' in the "gone" list at :210 (the Overview drop zone comes back with Documents).
  step.skip('the Documents tab: upload, folders, move, delete (CD-271)', TABS_HIDDEN, async () => {
    const dir = await import('node:os').then((os) => os.tmpdir());
    const path = (await import('node:path')).join(dir, `brief-${Date.now()}.txt`);
    await (await import('node:fs/promises')).writeFile(path, 'project brief');
    await click(page, '[data-testid=project-tab-documents]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-documents]')?.innerText.includes('No files in this folder.'));
    // Uploading with "Brief" selected puts it in Brief.
    await click(page, '[data-testid=document-folders] [data-folder=Brief]');
    const input = await page.waitForSelector('[data-testid=documents-drop-input]');
    await input.uploadFile(path);
    await page.waitForSelector('[data-testid=project-file]');
    const files = await api(page, `/projects/${projectId}/files`);
    assert.equal(files.length, 1);
    assert.equal(files[0].folder, 'Brief');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-tab-documents]')?.textContent === 'Documents · 1');
    // Move it to Design: All shows it, Brief is empty.
    await click(page, '[data-testid=document-folders] [data-folder=all]');
    await setValue(page, '[data-testid=project-file] select[aria-label=Folder]', 'Design');
    assert.ok(await eventually(async () => (await api(page, `/projects/${projectId}/files`))[0]?.folder === 'Design'));
    await click(page, '[data-testid=document-folders] [data-folder=Brief]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-documents]')?.innerText.includes('No files in this folder.'));
    await click(page, '[data-testid=document-folders] [data-folder=Design]');
    await click(page, '[data-testid=project-file] button[aria-label="Delete file"]');
    assert.ok(await eventually(async () => (await api(page, `/projects/${projectId}/files`)).length === 0));
    // The Overview's drop zone adds to the project too.
    await click(page, '[data-testid=project-tab-overview]');
    const overview = await page.waitForSelector('[data-testid=overview-drop-input]');
    await overview.uploadFile(path);
    assert.ok(await eventually(async () => (await api(page, `/projects/${projectId}/files`))[0]?.folder === 'Client material'));
  });

  step.skip('the Communication tab: the opportunity\'s emails, and New email logs one there (CD-271)', TABS_HIDDEN, async () => {
    await click(page, '[data-testid=project-tab-communication]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-comms]')?.innerText.includes('No emails on the opportunity yet.'));
    await click(page, '[data-testid=new-email]');
    await page.type('[data-testid=email-subject]', 'Kickoff dates');
    await page.type('[data-testid=email-body]', 'Hi, can we start on Monday?');
    await click(page, '[data-testid=send-email]');
    await page.waitForFunction(() => document.querySelector('[data-testid=email-thread]')?.innerText.includes('Kickoff dates'));
    await page.waitForFunction(() => document.querySelector('[data-testid=project-tab-communication]')?.textContent === 'Communication · 1');
    const logged = await eventually(async () => (await api(page, `/crm/deals/${dealId}/activities`)).some((a) => a.title === 'Email sent · Kickoff dates'));
    assert.ok(logged, 'logged on the opportunity');
  });

  // The company can't be changed from the page any more (no select, no "Move … to …?" confirmation):
  // the API still clears the opportunity when the company changes.
  step('another company clears the opportunity (the API, TC 5)', async () => {
    await api(page, '/projects/' + projectId, { method: 'PATCH', body: JSON.stringify({ companyId: beta.id }) });
    const moved = await api(page, '/projects/' + projectId);
    assert.equal(moved.companyId, beta.id);
    assert.equal(moved.dealId, null);
  });

  step('Settings → Projects has "Create a project when an opportunity is won"', async () => {
    await page.goto(BASE_URL + '/settings/projects', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=auto-create-projects] [role=switch]');
    assert.ok(await eventually(async () => (await api(page, '/workspace')).autoCreateProjects === true));
  });

  step('an owner deletes the project', async () => {
    await page.goto(BASE_URL + '/projects/' + projectId, { waitUntil: 'networkidle0' });
    await click(page, 'button[aria-label="More actions"]');
    await click(page, '[data-testid=delete-project]');
    assert.equal(await confirmGlass(page), 'Delete Service 2026?');
    await page.waitForFunction(() => location.pathname === '/projects');
    assert.deepEqual(await api(page, '/projects'), []);
  });
});
