// New opportunity (CD-360): only an opportunity or a client enters the Pipeline. A lead picked in the
// dialog's searchable company list (or the dialog opened from its contact's page) says what is missing and
// can't be submitted; once the company is complete it can, with the sale type, which then shows in the Summary.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, click, createNew, eventually, newUserWithWorkspace, pickDealCompany, READY_IDENTITY, setValue, steps, testPib, useBrowser } from '../lib/harness.mjs';

describe('new opportunity', () => {
  const browser = useBrowser();
  const step = steps(browser, 'new-opportunity');
  let page;
  let companyId;
  let contactId;

  step('sets up a lead: complete but for its matični broj', async () => {
    page = await browser.person('nora');
    await newUserWithWorkspace(page, { label: 'new-opportunity', name: 'Nora New', workspace: 'Entry Co' });
    const me = (await api(page, '/profile')).userId;
    const { mb: _mb, ...rest } = READY_IDENTITY;
    companyId = (await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ name: 'Vega Logistika', pib: testPib(), ...rest }) })).id;
    contactId = (await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ companyId, fullName: 'Nikola Ilić', jobTitle: 'CEO', buyerRole: 'Decision maker', ownerUserId: me }) })).id;
    assert.equal((await api(page, `/crm/companies/${companyId}`)).status, 'lead');
  });

  step('picked from the searchable company list, a lead shows what it misses and cannot be submitted', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await createNew(page, 'deal');
    await pickDealCompany(page, companyId, 'vega');
    const notice = await page.$eval('[data-testid=new-deal-lead]', (el) => el.innerText);
    assert.match(notice, /Vega Logistika is still a lead/);
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), true);
    await click(page, 'button::-p-text(Cancel)');
  });

  step('opened for the lead, the dialog says what is missing and cannot be submitted', async () => {
    await page.goto(`${BASE_URL}/contacts/${contactId}`, { waitUntil: 'networkidle0' });
    // On the contact page (CD-538) New opportunity is the plus on its Opportunities tab.
    await click(page, '[data-testid=tab-opportunities]');
    await click(page, '[data-testid=record-new-deal]');
    await page.waitForSelector('[data-testid=new-deal-lead]');
    const notice = await page.$eval('[data-testid=new-deal-lead]', (el) => el.innerText);
    assert.match(notice, /Vega Logistika is still a lead/);
    assert.match(notice, /Matični broj/);
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), true);
  });

  step('Complete the company leads to its page; with the matični broj it becomes an opportunity', async () => {
    await click(page, '[data-testid=new-deal-complete-company]');
    await page.waitForFunction((id) => location.pathname === `/companies/${id}`, {}, companyId);
    // The company page is a lazily loaded screen (CD-24): it renders a moment after the URL changes.
    // Until it does, the contact page's own (enabled) + Opportunity is still there: wait for a
    // field only the company page has.
    await page.waitForSelector('[data-testid=company-field-mb]');
    const plus = await page.waitForSelector('[data-testid=record-new-deal]');
    // On a lead the button is dimmed (CD-534): it stays clickable and says what is missing.
    assert.equal(await plus.evaluate((el) => el.getAttribute('aria-disabled')), 'true', '+ Opportunity is off for a lead');
    // The field saves as it is typed (CD-534), once the value is right.
    await page.focus('[data-testid=company-field-mb]');
    await setValue(page, '[data-testid=company-field-mb]', READY_IDENTITY.mb);
    await page.$eval('[data-testid=company-field-mb]', (el) => el.blur());
    assert.ok(await eventually(async () => (await api(page, `/crm/companies/${companyId}`)).status === 'opportunity'), 'the company is an opportunity');
    await page.waitForFunction(() => /^Opportunity/.test(document.querySelector('[data-testid=company-status]')?.innerText ?? ''));
  });

  step('creates the opportunity with its sale type, which the Summary shows', async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid=record-new-deal]')?.disabled === false);
    await click(page, '[data-testid=record-new-deal]');
    await page.waitForSelector('[data-testid=new-deal-create]');
    assert.equal(await page.$eval('[data-testid=new-deal-company]', (el) => el.value), companyId);
    // The sale type is required.
    await click(page, '[data-testid=new-deal-create]');
    await page.waitForFunction(() => document.body.innerText.includes('Pick the sale type.'));
    await click(page, '[data-testid=new-deal-sale-transactional]');
    await click(page, '[data-testid=new-deal-create]');
    await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
    const dealId = page.url().split('/deals/')[1];
    assert.equal((await api(page, `/crm/deals/${dealId}`)).saleType, 'transactional');
    // The opportunity screen is lazily loaded (CD-24).
    // Summary's Sale type (CD-536): two choices, Transactional picked.
    await page.waitForSelector('[data-testid=sale-type-transactional][aria-checked=true]');
    assert.equal(await page.$eval('[data-testid=sale-type-capital]', (el) => el.getAttribute('aria-checked')), 'false');
  });

  step("fills in a lead's missing MB and the contact's role in the decision right in the dialog, then creates the opportunity", async () => {
    const me = (await api(page, '/profile')).userId;
    const { mb: _mb, ...rest } = READY_IDENTITY;
    const id = (await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ name: 'Orion Tech', pib: testPib(), ...rest }) })).id;
    // "Not involved" doesn't count (CD-534): the form asks for the role, and doesn't offer Not involved.
    const person = (await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ companyId: id, fullName: 'Ana Petrović', buyerRole: 'Not involved', ownerUserId: me }) })).id;
    await page.goto(`${BASE_URL}/contacts/${person}`, { waitUntil: 'networkidle0' });
    // On the contact page (CD-538) New opportunity is the plus on its Opportunities tab.
    await click(page, '[data-testid=tab-opportunities]');
    await click(page, '[data-testid=record-new-deal]');
    await page.waitForSelector('[data-testid=new-deal-complete-form]');
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), true);
    assert.equal(await page.$('[data-testid=new-deal-complete-form] input[aria-label="Job title"]'), null, 'no job title asked');
    assert.ok(!(await page.$$eval('[data-testid=new-deal-complete-form] select[aria-label="Role in the decision"] option', (els) => els.map((o) => o.textContent))).includes('Not involved'));
    await setValue(page, '[data-testid=new-deal-complete-form] input[aria-label="Matični broj"]', READY_IDENTITY.mb);
    await setValue(page, '[data-testid=new-deal-complete-form] select[aria-label="Role in the decision"]', 'Decision maker');
    await click(page, '[data-testid=new-deal-complete-save]');
    // Complete now: an opportunity, so the warning goes and Create works.
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-deal-lead]'));
    assert.equal((await api(page, `/crm/companies/${id}`)).status, 'opportunity');
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), false);
    await click(page, '[data-testid=new-deal-sale-capital]');
    await click(page, '[data-testid=new-deal-create]');
    await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
    const dealId = page.url().split('/deals/')[1];
    assert.equal((await api(page, `/crm/deals/${dealId}`)).companyId, id);
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
