// Projects (CD-234, CD-144 TC 1, 5, 16): create from a company page, the company's Projects tab,
// the "+" menu ("Deal task" T, "Project" J), the Projects board and list, the project page (health,
// cancel with a reason, reopen, another company clears the deal), Ctrl/⌘K, the workspace setting
// and delete.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, chooseOption, createReadyCompany, BASE_URL, click, clickButton, confirmInApp, email, eventually, finishOnboarding, newUserWithWorkspace, setValue, signIn, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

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
    assert.equal(await page.$('[data-testid=projects-view-list]'), null);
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

  step('the project page: health, cancel with a reason, reopen', async () => {
    await page.waitForSelector('[data-testid=project-health]');
    await setValue(page, '[data-testid=project-health]', 'at_risk');
    assert.ok(await eventually(async () => (await api(page, '/projects/' + projectId)).health === 'at_risk'));
    await waitForToastToClear(page).catch(() => {});
    await click(page, '[data-testid=cancel-project]');
    await page.waitForSelector('[data-testid=cancel-reasons]');
    assert.ok(await page.$eval('[data-testid=confirm-cancel-project]', (el) => el.disabled), 'needs a reason');
    await clickButton(page, 'Budget cut');
    await click(page, '[data-testid=confirm-cancel-project]');
    await page.waitForSelector('[data-testid=reopen-project]');
    const cancelled = await api(page, '/projects/' + projectId);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.cancelReason, 'Budget cut');
    await click(page, '[data-testid=reopen-project]');
    await page.waitForSelector('[data-testid=complete-project]');
    assert.equal((await api(page, '/projects/' + projectId)).status, 'open');
  });

  step('budget and value edit inline; the Overview tab shows the history (design v2 §2)', async () => {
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
    await page.waitForFunction(() => document.querySelector('[data-testid=project-overview]')?.innerText.includes('Health'));
  });

  step('the Team tab: add people from the org chart, role, hours, load (CD-271)', async () => {
    await click(page, '[data-testid=project-tab-team]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-team]')?.innerText.includes('No one is on this project yet.'));
    await click(page, '[data-testid=add-people]');
    // The owner is an employee too (every member is, CD-226).
    await page.waitForFunction(() => document.querySelector('[data-testid=add-people-list]')?.innerText.includes('Pia Projects'));
    await click(page, '[data-testid=add-people-list] label input[type=checkbox]');
    await click(page, '[data-testid=add-people-submit]');
    await page.waitForSelector('[data-testid=team-row]');
    await page.click('[data-testid=team-row] input[aria-label="Project role"]');
    await page.keyboard.type('Project manager');
    await page.keyboard.press('Enter');
    await setValue(page, '[data-testid=team-row] select[aria-label="Hours per week"]', '24');
    const member = await eventually(async () => {
      const [m] = await api(page, `/projects/${projectId}/members`);
      return m?.role === 'Project manager' && m.hoursPerWeek === 24 && m;
    });
    assert.ok(member, 'saved');
    await page.waitForFunction(() => document.querySelector('[data-testid=team-load]')?.textContent.includes('24 h of 40 h · 60%'));
    assert.equal(await page.$eval('[data-testid=project-tab-team]', (el) => el.textContent), 'Team · 1');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-team-card]')?.innerText.includes('Project manager'));
  });

  step('the Documents tab: upload, folders, move, delete (CD-271)', async () => {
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

  step('the Communication tab: the opportunity\'s emails, and New email logs one there (CD-271)', async () => {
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

  step('another company clears the opportunity, after a confirmation (TC 5)', async () => {
    await setValue(page, '[data-testid=project-company-field]', beta.id);
    assert.equal(await confirmInApp(page), 'Move Service 2026 to Beta?');
    const moved = await eventually(async () => {
      const p = await api(page, '/projects/' + projectId);
      return p.companyId === beta.id && p;
    });
    assert.ok(moved, 'moved');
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
    assert.equal(await confirmInApp(page), 'Delete Service 2026?');
    await page.waitForFunction(() => location.pathname === '/projects');
    assert.deepEqual(await api(page, '/projects'), []);
  });
});
