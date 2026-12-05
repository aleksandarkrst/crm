// New opportunity (CD-360, redesigned in CD-556): only an opportunity or a client enters the Pipeline. A
// lead is listed in the dialog's company list but can't be picked, and says what it misses; opened for a
// lead (from its contact's page) the dialog says why and can't be submitted. Once the company is complete
// it can, with the sale type (no default) and a name; there is no value (it comes from the products).
// The primary contact is picked from the company's contacts (no free text), and New contact there comes
// back selected; the selected company shows no status tag. New company over the dialog asks for all seven
// checks, so it comes back selected as an opportunity and Create works; only from the meeting form is a
// lead completed right in the dialog (its selects are glass dropdowns).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, chooseOption, click, clickButton, createNew, eventually, newUserWithWorkspace, pickDealCompany, READY_IDENTITY, RUN, setValue, steps, testPib, useBrowser } from '../lib/harness.mjs';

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

  step('in the searchable company list a lead says what it misses and cannot be picked', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await createNew(page, 'deal');
    // No company yet, so nothing can be created.
    assert.equal(await page.$eval('[data-testid=new-deal-company]', (el) => el.value), '');
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), true);
    await click(page, '[data-testid=new-deal-company]');
    await setValue(page, '[data-testid=new-deal-company-search]', 'vega');
    const option = `[data-testid=new-deal-company-option][value="${companyId}"]`;
    assert.equal(await page.$eval(option, (el) => el.getAttribute('aria-disabled')), 'true');
    assert.match(await page.$eval(option, (el) => el.innerText), /Missing: Matični broj/);
    await click(page, option);
    assert.equal(await page.$eval('[data-testid=new-deal-company]', (el) => el.value), '', 'the lead was not picked');
    await page.keyboard.press('Escape');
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
    assert.match(notice, /Missing: Matični broj/);
    assert.match(notice, /Only an opportunity or a client can enter the Pipeline/);
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), true);
    // Not from the meeting form: no inline completion, a link to the company instead.
    assert.equal(await page.$('[data-testid=new-deal-complete-form]'), null);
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

  step('creates the opportunity with its sale type, name and contact; the toast names the funnel and stage', async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid=record-new-deal]')?.disabled === false);
    await click(page, '[data-testid=record-new-deal]');
    await page.waitForSelector('[data-testid=new-deal-create]');
    assert.equal(await page.$eval('[data-testid=new-deal-company]', (el) => el.value), companyId);
    // The selected company carries no status tag; the list does (Aleksandar, CD-556).
    assert.equal(await page.$('[data-testid=new-deal-company] .gs-badge'), null, 'no tag on the field');
    // No value: it comes from the products (Aleksandar, CD-556).
    assert.equal(await page.$('[data-testid=new-deal-value]'), null, 'no Value field');
    // The primary contact is the company's own contact, picked from a list, not typed.
    assert.equal(await page.$eval('[data-testid=new-deal-contact]', (el) => el.value), contactId);
    assert.equal(await page.$('[data-testid=new-deal-dialog] input[aria-label="New contact\'s full name"]'), null, 'no free-text contact');
    // The sale type is required.
    await click(page, '[data-testid=new-deal-create]');
    await page.waitForFunction(() => document.body.innerText.includes('Pick the sale type.'));
    // No sale type is picked to begin with (Aleksandar, 29 Nov).
    assert.deepEqual(await page.$$eval('[data-testid^=new-deal-sale-]', (els) => els.map((el) => el.getAttribute('aria-checked'))), ['false', 'false']);
    await click(page, '[data-testid=new-deal-sale-transactional]');
    await setValue(page, '[data-testid=new-deal-name]', 'Vega fleet');
    await click(page, '[data-testid=new-deal-create]');
    await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
    await page.waitForFunction(() => /Opportunity created in .+ · .+\./.test(document.querySelector('.toast')?.textContent ?? ''));
    const dealId = page.url().split('/deals/')[1];
    const deal = await api(page, `/crm/deals/${dealId}`);
    assert.equal(deal.saleType, 'transactional');
    assert.equal(deal.title, 'Vega fleet');
    assert.equal(deal.primaryContactId, contactId);
    assert.ok(!Number(deal.amount), 'no value until products are added');
    // The opportunity screen is lazily loaded (CD-24).
    // Summary's Sale type (CD-536): two choices, Transactional picked.
    await page.waitForSelector('[data-testid=sale-type-transactional][aria-checked=true]');
    assert.equal(await page.$eval('[data-testid=sale-type-capital]', (el) => el.getAttribute('aria-checked')), 'false');
  });

  step("New contact from the contact list opens over the dialog and comes back selected", async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await createNew(page, 'deal');
    await pickDealCompany(page, companyId, 'vega');
    // The status tag stays on the options in the list, not on the field.
    await click(page, '[data-testid=new-deal-company]');
    assert.match(await page.$eval(`[data-testid=new-deal-company-option][value="${companyId}"]`, (el) => el.innerText), /Opportunity/);
    await page.keyboard.press('Escape');
    await click(page, '[data-testid=new-deal-contact]');
    assert.deepEqual(await page.$$eval('[data-testid=new-deal-contact-option]', (els) => els.map((el) => el.value)), [contactId]);
    await click(page, '[data-testid=new-deal-add-contact]');
    await page.waitForSelector('[data-testid=new-contact-dialog]');
    assert.ok(await page.$('[data-testid=new-deal-dialog]'), 'New opportunity stays open under it');
    await setValue(page, '[data-testid=new-contact-name]', 'Jelena Marić');
    await clickButton(page, 'Create contact');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-contact-dialog]'));
    const made = await eventually(async () => (await api(page, '/crm/contacts')).find((c) => c.fullName === 'Jelena Marić' && c.companyId === companyId));
    assert.ok(made, 'the contact is in Contacts, at the company');
    await page.waitForFunction((id) => document.querySelector('[data-testid=new-deal-contact]')?.value === id, {}, made.id);
    assert.equal(new URL(page.url()).pathname, '/pipeline', 'still on the Pipeline');
    await click(page, 'button::-p-text(Cancel)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-deal-dialog]'));
  });

  step('New company over the dialog asks for all seven checks; created, it comes back selected as an opportunity and Create opens it', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await createNew(page, 'deal');
    await click(page, '[data-testid=new-deal-company]');
    await click(page, '[data-testid=new-deal-add-company]');
    await page.waitForSelector('[data-testid=new-company-dialog]');
    assert.ok(await page.$('[data-testid=new-deal-dialog]'), 'New opportunity stays open under it');
    // From New opportunity it asks for everything an opportunity needs (Aleksandar, 5 Dec): the address,
    // the owner (you to begin with) and a contact with a role in the decision, besides the IDs.
    const name = `Nova Firma ${RUN}`;
    await setValue(page, '[data-testid=new-company-name]', name);
    await setValue(page, '[data-testid=new-company-pib]', testPib());
    await setValue(page, '[data-testid=new-company-mb]', READY_IDENTITY.mb);
    await setValue(page, '[data-testid=new-company-activity-code]', READY_IDENTITY.activityCode);
    assert.match(await page.$eval('[data-testid=new-company-owner]', (el) => el.textContent), /\(me\)/);
    await click(page, '[data-testid=new-company-create]');
    await page.waitForFunction(() => ['The street is required.', 'The city is required.', 'The postal code is required.', 'Add a contact with a role in the decision.'].every((t) => document.querySelector('[data-testid=new-company-dialog]')?.innerText.includes(t)));
    assert.ok(await page.$('[data-testid=new-company-dialog]'), 'not created while something is missing');
    await setValue(page, '[data-testid=new-company-street]', READY_IDENTITY.address);
    await setValue(page, '[data-testid=new-company-city]', READY_IDENTITY.city);
    // Four digits: not a postal code (the server wants five, CD-478).
    await setValue(page, '[data-testid=new-company-postal-code]', '2100');
    // The new contact needs a role in the decision here, and Not involved isn't offered.
    await chooseOption(page, '[data-testid=new-company-contact]', '+ New contact');
    await page.waitForSelector('[data-testid=new-company-contact-sheet]');
    await setValue(page, '[data-testid=new-contact-name]', 'Petar Ilić');
    await click(page, '[data-testid=new-contact-add]');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-company-contact-sheet]')?.innerText.includes('Pick their role in the decision.'));
    await click(page, '[data-testid=new-contact-buyer-role]');
    await page.waitForSelector('.gs-menu [role=option]');
    assert.ok(!(await page.$$eval('.gs-menu [role=option]', (els) => els.map((o) => o.textContent.trim()))).includes('Not involved'));
    await click(page, '[data-testid=new-contact-buyer-role]');
    await page.waitForFunction(() => !document.querySelector('.gs-menu [role=option]'));
    await chooseOption(page, '[data-testid=new-contact-buyer-role]', 'Decision maker');
    await click(page, '[data-testid=new-contact-add]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-company-contact-sheet]'));
    await click(page, '[data-testid=new-company-create]');
    await page.waitForFunction(() => document.querySelector('[data-testid=new-company-dialog]')?.innerText.includes('The postal code is 5 digits, e.g. 21000.'));
    assert.ok(!(await api(page, '/crm/companies')).some((c) => c.name === name), 'not created with a 4-digit postal code');
    // Five digits; a space is dropped ("21 000" is 21000).
    await setValue(page, '[data-testid=new-company-postal-code]', '21 000');
    await click(page, '[data-testid=new-company-create]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-company-dialog]'));
    const made = await eventually(async () => (await api(page, '/crm/companies')).find((c) => c.name === name));
    assert.equal(made.status, 'opportunity', 'an opportunity as soon as it is created');
    assert.equal(made.postalCode, '21000');
    await page.waitForFunction(() => /created as an opportunity/.test(document.querySelector('.toast')?.textContent ?? ''));
    // Back in New opportunity: selected, no lead warning, its new contact picked, and Create works.
    await page.waitForFunction((id) => document.querySelector('[data-testid=new-deal-company]')?.value === id, {}, made.id);
    assert.equal(new URL(page.url()).pathname, '/pipeline', 'still on the Pipeline');
    assert.equal(await page.$('[data-testid=new-deal-lead]'), null, 'not a lead');
    const contact = (await api(page, '/crm/contacts')).find((c) => c.companyId === made.id);
    assert.equal(contact.buyerRole, 'Decision maker');
    await page.waitForFunction((id) => document.querySelector('[data-testid=new-deal-contact]')?.value === id, {}, contact.id);
    await click(page, '[data-testid=new-deal-sale-capital]');
    await click(page, '[data-testid=new-deal-create]');
    await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
    const deal = await api(page, `/crm/deals/${page.url().split('/deals/')[1]}`);
    assert.equal(deal.companyId, made.id);
    assert.equal(deal.primaryContactId, contact.id);
    assert.equal(deal.title, name, 'named after the company');
  });

  step("from the meeting form a lead's missing MB and the contact's role are filled in right in the dialog", async () => {
    const me = (await api(page, '/profile')).userId;
    const { mb: _mb, ...rest } = READY_IDENTITY;
    const id = (await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ name: 'Orion Tech', pib: testPib(), ...rest }) })).id;
    // "Not involved" doesn't count (CD-534): the form asks for the role, and doesn't offer Not involved.
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ companyId: id, fullName: 'Ana Petrović', buyerRole: 'Not involved', ownerUserId: me }) });
    const start = new Date(Math.ceil((Date.now() + 9 * 86_400_000) / 3_600_000) * 3_600_000).toISOString();
    await page.goto(`${BASE_URL}/calendar?new=1&companyId=${id}&type=online&start=${encodeURIComponent(start)}`, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=meeting-new-deal]');
    await page.waitForSelector('[data-testid=new-deal-complete-form]');
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), true);
    assert.equal(await page.$('[data-testid=new-deal-complete-form] input[aria-label="Job title"]'), null, 'no job title asked');
    // The role is a glass dropdown (CD-556), without Not involved.
    await click(page, '[data-testid=new-deal-complete-role]');
    await page.waitForSelector('.gs-menu [role=option]');
    assert.ok(!(await page.$$eval('.gs-menu [role=option]', (els) => els.map((o) => o.textContent.trim()))).includes('Not involved'));
    await click(page, '[data-testid=new-deal-complete-role]');
    await page.waitForFunction(() => !document.querySelector('.gs-menu [role=option]'));
    await setValue(page, '[data-testid=new-deal-complete-form] input[aria-label="Matični broj"]', READY_IDENTITY.mb);
    await chooseOption(page, '[data-testid=new-deal-complete-role]', 'Decision maker');
    await click(page, '[data-testid=new-deal-complete-save]');
    // Complete now: an opportunity, so the warning goes and Create works.
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-deal-lead]'));
    assert.equal((await api(page, `/crm/companies/${id}`)).status, 'opportunity');
    assert.equal(await page.$eval('[data-testid=new-deal-create]', (el) => el.disabled), false);
    await click(page, '[data-testid=new-deal-sale-capital]');
    await click(page, '[data-testid=new-deal-create]');
    // It stays on the meeting, which picks the new opportunity. The Opportunity field is a glass
    // dropdown since CD-540: its value is in data-value, as meetings.test.mjs reads it.
    const made = await eventually(async () => (await api(page, '/crm/deals')).find((r) => r.deal.companyId === id)?.deal);
    assert.ok(made, 'the opportunity was created');
    await page.waitForFunction((dealId) => document.querySelector('[data-testid=meeting-deal]')?.dataset.value === dealId, { timeout: 10_000 }, made.id);
    assert.equal(await page.$('[data-testid=meeting-no-deals]'), null, 'no "No opportunities yet" any more');
    assert.match(await page.$eval('[data-testid=meeting-deal]', (el) => el.innerText), /Orion Tech/, 'the field names the new opportunity');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
