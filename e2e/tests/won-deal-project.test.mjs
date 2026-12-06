// Won deal → project (CD-275): a won deal offers "Create project"; the "New project from deal"
// dialog is prefilled from the deal; creating opens the project, whose stage bar and Complete work;
// the deal then offers "Open project" and its Summary lists the project with its status. On the
// Opportunity page (CD-536): Reopen takes a won one back to the last stage before Won, its project
// kept; Mark as won at a value of 0 asks first.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, createReadyCompany, BASE_URL, click, eventually, newUserWithWorkspace, setValue, steps, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

describe('won opportunity → project', () => {
  const browser = useBrowser();
  const step = steps(browser, 'won-deal-project');
  let page;
  let dealId;
  let projectId;

  step('sets up a won opportunity of a company, and an open one', async () => {
    page = await browser.person('wes');
    await newUserWithWorkspace(page, { label: 'wonproj', name: 'Wes Winner', workspace: 'Won Co' });
    const [funnel] = await api(page, '/crm/funnels');
    const company = { id: await createReadyCompany(page, 'Northwind Logistics') };
    const deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Website and CRM rollout', funnelId: funnel.id, companyId: company.id }) });
    await api(page, `/crm/deals/${deal.id}/move`, { method: 'POST', body: JSON.stringify({ stageId: funnel.stages.find((s) => s.isWon).id }) });
    dealId = deal.id;
  });

  step('a won opportunity offers "Create project"; an open opportunity does not', async () => {
    await page.goto(BASE_URL + '/deals/' + dealId, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=won-state]');
    await page.waitForSelector('[data-testid=create-project]');
    assert.equal(await page.$('[data-testid=open-project]'), null);
    assert.equal(await page.$('[data-testid=deal-projects]'), null, 'no Project row yet');
  });

  step('the dialog is prefilled from the opportunity', async () => {
    await click(page, '[data-testid=create-project]');
    // The glass sheet since CD-564 (board P-New).
    await page.waitForSelector('[data-testid=new-project-dialog] [data-testid=project-name]');
    assert.equal(await page.$eval('[data-testid=new-project-dialog] h2', (el) => el.textContent), 'New project from opportunity');
    const summary = await page.$eval('[data-testid=project-deal-summary]', (el) => el.textContent.replace(/\s+/g, ' '));
    assert.match(summary, /^Northwind Logistics, Website and CRM rollout/);
    assert.doesNotMatch(summary, /·/);
    assert.equal(await page.$eval('[data-testid=project-name]', (el) => el.value), 'Website and CRM rollout');
    // The project types load with the dialog.
    await page.waitForFunction(() => document.querySelector('[data-testid=project-type]')?.textContent.trim() === 'Client project');
    assert.equal(await page.$eval('[data-testid=project-lead]', (el) => el.textContent.trim()), 'Wes Winner');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-stages]')?.textContent === 'Planning → In progress → Review');
  });

  step('creating opens the project, linked to the company and the opportunity', async () => {
    await setValue(page, '[data-testid=project-name]', 'Northwind rollout');
    await click(page, '[data-testid=create-project-submit]');
    await page.waitForFunction(() => location.pathname.startsWith('/projects/'));
    projectId = page.url().split('/projects/')[1];
    await page.waitForFunction(() => document.body.innerText.includes('Project created from Website and CRM rollout'));
    await page.waitForSelector('[data-testid=project-page]');
    assert.equal(await page.$eval('[data-testid=project-title]', (el) => el.value), 'Northwind rollout');
    assert.equal(await page.$eval('[data-testid=project-type-field]', (el) => el.textContent.trim()), 'Client project');
    // The Company and Opportunity cards (CD-565): the opportunity's company and the opportunity, won.
    assert.match(await page.$eval('[data-testid=project-company-card]', (el) => el.innerText), /Northwind Logistics/);
    assert.equal(await page.$eval('[data-testid=project-deal-title]', (el) => el.textContent), 'Website and CRM rollout');
    assert.equal(await page.$eval('[data-testid=project-deal-tag]', (el) => el.textContent), 'Won');
    const project = await api(page, '/projects/' + projectId);
    assert.equal(project.dealId, dealId);
    assert.equal(project.stageName, 'Planning');
  });

  step('the stage bar moves the project; Complete closes it on the last stage', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=project-stage-bar] button[title="Move to In progress"]');
    await page.waitForFunction(() => document.querySelector('[data-testid=project-stage-bar] .current')?.textContent === 'In progress');
    await waitForToastToClear(page);
    await click(page, '[data-testid=complete-project]');
    const done = await eventually(async () => (await api(page, '/projects/' + projectId)).status === 'completed');
    assert.ok(done, 'completed');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Reopen'));
    // Like a won deal on the Won stage (CD-282).
    await page.waitForFunction(() => document.querySelector('[data-testid=project-stage-bar] .current')?.textContent === 'Review');
  });

  step('the opportunity now offers "Open project" and lists it in the Summary', async () => {
    await click(page, '[data-testid=project-deal-link]');
    await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
    await page.waitForSelector('[data-testid=open-project]');
    assert.equal(await page.$('[data-testid=create-project]'), null);
    const row = await page.waitForSelector('[data-testid=deal-projects]');
    // Summary's Project row (CD-536): the project and its glass status tag.
    assert.match(await row.evaluate((el) => el.innerText), /Northwind rollout\s*Complete/);
    await click(page, '[data-testid=open-project]');
    await page.waitForFunction((id) => location.pathname === '/projects/' + id, {}, projectId);
  });

  step('Reopen takes the won opportunity back to the last stage before Won, and its project stays', async () => {
    const [funnel] = await api(page, '/crm/funnels');
    const lastWorking = funnel.stages.filter((st) => !st.isWon).sort((a, b) => a.position - b.position).at(-1);
    await page.goto(BASE_URL + '/deals/' + dealId, { waitUntil: 'networkidle0' });
    await waitForToastToClear(page);
    await click(page, '[data-testid=reopen-deal]');
    const toast = await page.waitForSelector('.toast');
    assert.match(await toast.evaluate((el) => el.textContent), new RegExp(`Reopened in ${lastWorking.name}\\.`));
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.outcome === 'open' && d;
    });
    assert.ok(deal, 'open again in the API');
    assert.equal(deal.stageId, lastWorking.id);
    await page.waitForSelector('[data-testid=mark-won]');
    assert.equal(await page.$('[data-testid=won-state]'), null);
    assert.ok((await api(page, '/projects/' + projectId)).id, 'the project is kept');
    await page.waitForSelector('[data-testid=deal-projects]');
  });

  step("a colleague's change to the company right after Reopen does not put Won back on the page", async () => {
    // The promote's e2e (5 Dec) caught the page back on "Won today" after Reopen while the API had it
    // open: a live hint that re-reads only other lists (here the company, as a worker job's status
    // change does) rebuilt the opportunity from the last load's deal row, from before the Reopen.
    // api() sends no X-Client-Id, so the page takes this edit as a colleague's.
    const deal = await api(page, '/crm/deals/' + dealId);
    await api(page, '/crm/companies/' + deal.companyId, { method: 'PATCH', body: JSON.stringify({ hq: 'Subotica' }) });
    await page.waitForFunction(() => document.querySelector('[data-testid=opportunity-company-hq]')?.value === 'Subotica');
    assert.ok(await page.$('[data-testid=mark-won]'), 'still open after the refresh');
    assert.equal(await page.$('[data-testid=won-state]'), null, 'no Won tag');
    const current = await page.$eval('[data-testid=stage-bar] [aria-current=step]', (el) => el.textContent);
    const [funnel] = await api(page, '/crm/funnels');
    assert.equal(current, funnel.stages.find((st) => st.id === deal.stageId).name, 'the stage bar shows the stage it was reopened in');
  });

  step('Mark as won at a value of 0 asks first: Cancel keeps it open, Mark as won wins it', async () => {
    const [funnel] = await api(page, '/crm/funnels');
    const lastWorking = funnel.stages.filter((st) => !st.isWon).sort((a, b) => a.position - b.position).at(-1);
    const company = await createReadyCompany(page, 'Zero Value d.o.o.', 'Zoran Zero');
    const zero = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Nothing priced yet', funnelId: funnel.id, companyId: company }) });
    await api(page, `/crm/deals/${zero.id}/move`, { method: 'POST', body: JSON.stringify({ stageId: lastWorking.id }) });
    await page.goto(BASE_URL + '/deals/' + zero.id, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=mark-won]');
    const sheet = await page.waitForSelector('[data-testid=won-zero]');
    assert.match(await sheet.evaluate((el) => el.innerText), /Mark Nothing priced yet as won\?/);
    // Winning doesn't create the project (Create project does), so the sheet doesn't promise one (Bugbot on #261).
    assert.doesNotMatch(await sheet.evaluate((el) => el.innerText), /a project is created/);
    await click(page, '[data-testid=won-zero] .gs-sheet-actions .gs-btn:not(.primary)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=won-zero]'));
    assert.equal((await api(page, '/crm/deals/' + zero.id)).outcome, 'open', 'Cancel keeps it open');
    await click(page, '[data-testid=mark-won]');
    await click(page, '[data-testid=won-zero-confirm]');
    await page.waitForSelector('[data-testid=won-state]');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + zero.id)).outcome === 'won'), 'won in the API');
    // Won is now its current stage: not a move (Bugbot on #261).
    const won = await page.$eval('[data-testid=stage-bar] .op-stg.won', (el) => ({ disabled: el.disabled, current: el.getAttribute('aria-current'), title: el.title }));
    assert.deepEqual(won, { disabled: true, current: 'step', title: `${funnel.stages.find((st) => st.isWon).name} (current stage)` });
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
