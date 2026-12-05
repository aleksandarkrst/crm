// First run (CD-68): a new workspace shows the getting-started checklist (the activation steps of
// CD-115) and helpful empty states; sample data loads and is removed again exactly; the checklist hides per user and is
// not shown to members.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, createReadyCompany, clickButton, email, eventually, newUserWithWorkspace, signIn, steps, text, useBrowser, waitForToastToClear, finishOnboarding } from '../lib/harness.mjs';

describe('first-run onboarding', () => {
  const browser = useBrowser();
  const step = steps(browser, 'onboarding');
  let page;

  const emptyTitle = () => page.evaluate(() => document.querySelector('[data-testid=empty-state] .empty-block-title')?.textContent ?? null);
  const stepsDone = () => page.$$eval('[data-testid=getting-started] li', (lis) => Object.fromEntries(lis.map((li) => [li.dataset.step, li.dataset.done === 'true'])));
  const partsDone = () => page.$$eval('[data-testid=getting-started] [data-part]', (els) => Object.fromEntries(els.map((el) => [el.dataset.part, el.dataset.done === 'true'])));
  const nothingDone = { invite: false, records: false, template: false, funnel: false };

  step('a new workspace shows the checklist with nothing done', async () => {
    page = await browser.person('nora');
    // Gated: switching the to-do gate off (CD-363) changes the stages, which would tick "Set up your funnel".
    await newUserWithWorkspace(page, { label: 'onboard', name: 'Nora Owner', workspace: 'Fresh Co', gated: true });
    // A new workspace opens on Home (CD-288); the checklist is on the CRM pages.
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=getting-started]');
    assert.deepEqual(await stepsDone(), nothingDone);
    assert.deepEqual(await partsDone(), { contact: false, company: false, product: false, deal: false });
    assert.match(await text(page), /0 of 4 done/);
  });

  step('each main screen has an empty state with the action that fills it', async () => {
    const screens = [
      ['/today', 'Nothing to do yet', 'New opportunity'],
      ['/overview', 'Nothing to measure yet', 'New opportunity'],
    ];
    for (const [path, title, action] of screens) {
      await page.goto(BASE_URL + path, { waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-testid=empty-state]');
      assert.equal(await emptyTitle(), title, path);
      const hasAction = await page.$$eval('[data-testid=empty-state] button', (bs, action) => bs.some((b) => b.textContent.trim() === action), action);
      assert.ok(hasAction, `${path}: ${action}`);
    }
    // The Pipeline, Contacts and Companies have the glass list's own empty line and button (CD-535, CD-537, CD-533).
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    assert.match(await page.$eval('[data-testid=pipeline-empty]', (el) => el.innerText), /No opportunities yet\. Add the first one\.\s+New opportunity/);
    await page.goto(BASE_URL + '/contacts', { waitUntil: 'networkidle0' });
    assert.match(await page.$eval('[data-testid=contacts-empty]', (el) => el.innerText), /No contacts yet\. Add the first one\.\s+New contact/);
    await page.goto(BASE_URL + '/companies', { waitUntil: 'networkidle0' });
    assert.match(await page.$eval('[data-testid=companies-empty]', (el) => el.innerText), /No companies yet\. Add the first one\.\s+Add company/);
    // Products too (CD-539); its action works: "New product" from the empty card opens the dialog.
    await page.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
    assert.match(await page.$eval('[data-testid=products-empty]', (el) => el.innerText), /No products yet\. Add what you sell so opportunities can use it\.\s+New product/);
    await click(page, '[data-testid=products-empty] button');
    await page.waitForSelector('[data-testid=product-dialog]');
    await clickButton(page, 'Cancel');
  });

  step('loads sample data from the checklist', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=getting-started] [data-testid=load-sample-data]');
    await page.waitForSelector('[data-testid=remove-sample-data]', { timeout: 15_000 });
    await page.waitForFunction(() => document.body.innerText.includes('Kestrel Logistics'));
    assert.equal(await page.$('[data-testid=pipeline-empty]'), null, 'the pipeline is no longer empty');
    // Sample records don't tick the checklist: it is about the workspace's own setup.
    assert.deepEqual(await stepsDone(), nothingDone);
    const deals = await api(page, '/crm/deals');
    assert.equal(deals.length, 6);
    await page.goto(BASE_URL + '/today', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('Send pricing for three depots'));
  });

  step('real work ticks the checklist, and removing sample data keeps it', async () => {
    await waitForToastToClear(page);
    const funnels = await api(page, '/crm/funnels');
    // An opportunity needs a complete company with a qualified contact (CD-360): those tick too.
    const companyId = await createReadyCompany(page, 'My Own Customer');
    await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'My own opportunity', funnelId: funnels[0].id, companyId }) });
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=getting-started] [data-part=deal][data-done=true]');
    assert.deepEqual(await partsDone(), { contact: true, company: true, product: false, deal: true });
    assert.equal((await stepsDone()).records, false);

    await click(page, '[data-testid=getting-started] [data-testid=remove-sample-data]');
    await page.waitForSelector('[data-testid=load-sample-data]', { timeout: 15_000 });
    const left = await eventually(async () => {
      const d = await api(page, '/crm/deals');
      return d.length === 1 && d;
    });
    assert.ok(left, 'only the real opportunity is left');
    assert.equal(left[0].deal.title, 'My own opportunity');
    assert.deepEqual((await api(page, '/crm/companies')).map((c) => c.id), [companyId]);
    assert.equal((await api(page, '/crm/contacts')).length, 1);
  });

  step('hiding the checklist is remembered, and it can be shown again', async () => {
    await clickButton(page, 'Hide');
    await page.waitForFunction(() => !document.querySelector('[data-testid=getting-started]'));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=new-menu]');
    assert.equal(await page.$('[data-testid=getting-started]'), null);
    // Settings' Getting started card is commented out (CD-524): the checklist is shown again through the API.
    await api(page, '/onboarding/dismissed', { method: 'PUT', body: JSON.stringify({ dismissed: false }) });
    await eventually(async () => !(await api(page, '/onboarding')).dismissed);
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=getting-started]');
  });

  step('members see neither the checklist nor sample data buttons', async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('onboard-member'), role: 'member' }) });
    const member = await browser.person('mo');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('onboard-member'), 'Mo Member');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    // Products is still empty (the owner's opportunity brought a company since CD-360), so its empty state shows.
    await member.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
    await member.waitForSelector('[data-testid=products-empty]');
    assert.equal(await member.$('[data-testid=getting-started]'), null);
    assert.equal(await member.$('button::-p-text(load sample data)'), null);
  });
});
