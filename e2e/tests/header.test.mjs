// The header and sidebar tools: the command palette with Ctrl+K, its search and keyboard
// navigation (CD-63, CD-80), the "+" menu on any screen (CD-66, CD-80) and the account menu. The
// sidebar's module and workspace switcher is in module-switcher.test.mjs (CD-214).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// Visit plans and Reports are switched off for now (CD-522).
import { VISIT_PLANS_ENABLED } from '../../frontend/src/lib/features.ts';
import { api, BASE_URL, click, clickButton, createDealInUi, createReadyCompany, newUserWithWorkspace, READY_IDENTITY, RUN, setValue, steps, useBrowser, waitForToastToClear, testPib, pickDealCompany } from '../lib/harness.mjs';

/** The search results as { group, title, selected } rows, in screen order. */
const results = (page) =>
  page.$$eval('[data-testid=search-results] [role=option]', (els) =>
    els.map((el) => ({
      group: el.closest('[data-group]')?.getAttribute('data-group'),
      title: el.querySelector('.search-item-title')?.textContent,
      selected: el.getAttribute('aria-selected') === 'true',
    })),
  );

/** Opens the palette from the header (if it isn't open) and searches. */
async function search(page, query) {
  if (!(await page.$('[data-testid=palette]'))) await click(page, '[data-testid=global-search]');
  await page.waitForSelector('[data-testid=palette-input]');
  await setValue(page, '[data-testid=palette-input]', '');
  await page.type('[data-testid=palette-input]', query);
  await page.waitForSelector('[data-testid=search-results] [role=option]');
  return results(page);
}

describe('command palette, + menu and account menu', () => {
  const browser = useBrowser();
  const step = steps(browser, 'header');
  const firstWorkspace = `Header Studio ${RUN}`;
  let page;
  let northwindId;

  step('sets up a workspace with two opportunities', async () => {
    page = await browser.person('hana');
    await newUserWithWorkspace(page, { label: 'hana', name: 'Hana Header', workspace: firstWorkspace });
    northwindId = await createDealInUi(page, { company: 'Northwind d.o.o.', contact: 'Ana Marković' });
    // The second deal through the API (the New deal dialog offers existing companies first).
    const funnels = await api(page, '/crm/funnels');
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Bluefin Labs', ...READY_IDENTITY }) });
    const contact = await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Petar Petrović', companyId: company.id, email: 'petar@bluefin.test', jobTitle: 'CTO', buyerRole: 'Decision maker' }) });
    await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Bluefin Labs', funnelId: funnels[0].id, companyId: company.id, primaryContactId: contact.id }) });
    await page.reload({ waitUntil: 'networkidle0' });
  });

  step('Ctrl+K opens the command palette from any screen, with the actions', async () => {
    // Today, which has the palette's search button (Products filters its own list since CD-539).
    await page.goto(BASE_URL + '/today', { waitUntil: 'networkidle0' });
    await page.click('h1');
    await page.keyboard.down('Control');
    await page.keyboard.press('k');
    await page.keyboard.up('Control');
    await page.waitForSelector('[data-testid=palette]');
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    assert.equal(focused, 'palette-input');
    const rows = await results(page);
    for (const title of ['Create opportunity', 'Create contact', 'Create company', 'Create opportunity task', 'Create product', 'Pipeline', 'Workspace settings']) {
      assert.ok(rows.some((r) => r.title === title), `${title} in ${JSON.stringify(rows)}`);
    }
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=palette]'));
  });

  step('finds an opportunity by part of its name and opens it with Enter', async () => {
    const rows = await search(page, 'northw');
    assert.deepEqual(rows[0], { group: 'Opportunities', title: 'Northwind d.o.o.', selected: true }, JSON.stringify(rows));
    assert.ok(rows.some((r) => r.group === 'Companies' && r.title === 'Northwind d.o.o.'), 'company group lists the company');
    assert.ok(!rows.some((r) => r.title === 'Bluefin Labs'), 'other opportunities are not listed');
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => location.pathname === '/deals/' + id, {}, northwindId);
    await page.waitForSelector('[data-testid=mark-lost]');
  });

  step('finds a contact by part of the name (without accents) and opens it with the arrow keys', async () => {
    await waitForToastToClear(page);
    const rows = await search(page, 'markov');
    const target = rows.findIndex((r) => r.group === 'Contacts' && r.title === 'Ana Marković');
    assert.ok(target >= 0, 'contact listed: ' + JSON.stringify(rows));
    assert.ok(!rows.some((r) => r.title === 'Petar Petrović'), 'other contacts are not listed');
    // Contacts are found by email too.
    const byEmail = await search(page, 'petar@blue');
    assert.ok(byEmail.some((r) => r.group === 'Contacts' && r.title === 'Petar Petrović'), 'found by email: ' + JSON.stringify(byEmail));
    await search(page, 'markov');
    for (let i = 0; i < target; i++) await page.keyboard.press('ArrowDown');
    assert.equal((await results(page))[target].selected, true, 'the arrow keys move the selection');
    await page.keyboard.press('Enter');
    // The route changes in a transition: wait for the contact screen itself.
    await page.waitForFunction(() => location.pathname.startsWith('/contacts/'));
    await page.waitForFunction(() => document.querySelector('[data-testid=record-name]')?.textContent === 'Ana Marković');
    // The header names the screen, not the record: the CRM's glass top bar names the list (CD-530).
    assert.equal(await page.$eval('header.crm-topbar h1', (el) => el.textContent), 'Contacts');
    // A clean contact id in the address, no "%3Ap" (CD-224); an old person-id link redirects to it.
    const clean = await page.evaluate(() => location.pathname);
    assert.match(clean, /^\/contacts\/[0-9a-f-]{36}$/);
    // Ana is the primary contact of the Northwind deal: her old person id is "<deal id>:p".
    await page.goto(`${BASE_URL}/contacts/${encodeURIComponent(northwindId + ':p')}`, { waitUntil: 'networkidle0' });
    await page.waitForFunction((p) => location.pathname === p, {}, clean);
  });

  step('says so when nothing matches, and Escape closes the palette', async () => {
    await click(page, '[data-testid=global-search]');
    await page.type('[data-testid=palette-input]', 'zzqx-nothing');
    await page.waitForFunction(() => document.querySelector('[data-testid=search-results]')?.textContent.includes('Nothing matches'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=palette]'));
  });

  step('runs an action from the palette: "product" → Create product', async () => {
    const rows = await search(page, 'product');
    assert.equal(rows[0].title, 'Create product', JSON.stringify(rows));
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid=product-dialog][aria-label="New product"]');
    await clickButton(page, 'Cancel');
    await page.waitForFunction(() => !document.querySelector('[data-testid=product-dialog]'));
  });

  step(`"Go to" reaches pages of other modules: Org chart (Employees) and ${VISIT_PLANS_ENABLED ? 'Reports' : 'Contacts'}`, async () => {
    const rows = await search(page, 'org chart');
    assert.equal(rows[0].title, 'Org chart', JSON.stringify(rows));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.pathname === '/org');
    // Employees is in the glass shell (CD-590).
    await page.waitForSelector('[data-testid=employees-sidebar] a.gs-nav-row.on[href="/org"]');
    const reports = await search(page, 'reports');
    if (VISIT_PLANS_ENABLED) {
      assert.equal(reports[0].title, 'Reports', JSON.stringify(reports));
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => location.pathname.startsWith('/reports/'));
    } else {
      // Switched off (CD-522): no Reports or Visit plans to go to.
      assert.ok(!reports.some((r) => r.title === 'Reports' || r.title === 'Visit plans'), JSON.stringify(reports));
      const contacts = await search(page, 'contacts');
      assert.equal(contacts[0].title, 'Contacts', JSON.stringify(contacts));
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => location.pathname === '/contacts');
    }
    // Back in the CRM: its glass sidebar (CD-530) marks the page.
    await page.waitForSelector('[data-testid=crm-sidebar] a.gs-nav-row.on[href="/contacts"][aria-current=page]');
  });

  step('the + menu runs an item by its letter', async () => {
    await click(page, '[data-testid=new-menu]');
    await page.waitForSelector('[data-testid=new-task]');
    await page.keyboard.press('t');
    await page.waitForSelector('input[placeholder="e.g. Send revised scope to procurement"]');
    await clickButton(page, 'Cancel');
    await page.waitForFunction(() => !document.querySelector('.modal'));
  });

  step('the + menu has no "Employee" (CD-226: people join by invitation); the Org chart offers to create a unit', async () => {
    await click(page, '[data-testid=new-menu]');
    await page.waitForSelector('[data-testid=new-task]');
    assert.equal(await page.$('[data-testid=new-employee]'), null, 'no Employee in the + menu');
    await page.goto(`${BASE_URL}/org`, { waitUntil: 'networkidle0' });
    // No units yet: the card says so, and Create offers one of each level (CD-226, CD-588).
    await page.waitForSelector('[data-testid=org-no-units]');
    await click(page, '[data-testid=org-create]');
    await click(page, '[data-testid=org-create-Department]');
    await page.waitForSelector('[data-testid=unit-create-name]');
    assert.match(await page.$eval('[data-testid=unit-create-dialog]', (el) => el.textContent), /New department/);
    await clickButton(page, 'Back');
    await page.waitForFunction(() => !document.querySelector('[data-testid=unit-create-dialog]'));
  });

  step('the avatar menu opens your account; the bell lists your tasks due', async () => {
    await click(page, '[data-testid=notifications]');
    await page.waitForSelector('[data-testid=notifications-pop]');
    assert.match(await page.$eval('[data-testid=notifications-pop]', (el) => el.innerText), /Nothing overdue or due today|Overdue|Today/);
    await page.keyboard.press('Escape');
    // The avatar's glass menu: who you are (name and sign-in email), Profile settings and Sign out (CD-525).
    await click(page, '[data-testid=account-menu]');
    await page.waitForSelector('[data-testid=account-pop]');
    const items = await page.$$eval('[data-testid=account-pop] [role=menuitem]', (els) => els.map((el) => el.textContent.trim()));
    assert.deepEqual(items, ['Profile settings', 'Sign out']);
    assert.match(await page.$eval('[data-testid=account-pop] .account-pop-who', (el) => el.innerText), /\S+@\S+/, 'the menu shows the sign-in email');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=account-pop]'));
    await click(page, '[data-testid=account-menu]');
    await clickButton(page, 'Profile settings');
    await page.waitForFunction(() => location.pathname === '/profile');
    // Profile, Preferences, Notifications in the glass shell; no Security, no search box.
    await page.waitForSelector('[data-testid=account-nav]');
    const pages = await page.$$eval('[data-testid=account-nav] .gs-nav-row .label', (els) => els.map((el) => el.textContent.trim()));
    assert.deepEqual(pages, ['Profile', 'Preferences', 'Notifications']);
    assert.equal(await page.$eval('[data-testid=account-nav] [aria-current=page]', (el) => el.dataset.section), 'profile');
    assert.equal(await page.$('.gs-topbar [data-testid=global-search]'), null, 'no search box in Profile settings');
    // The same avatar menu opens in Profile settings.
    await click(page, '.gs-topbar [data-testid=account-menu]');
    await page.waitForSelector('[data-testid=account-pop]');
    await page.keyboard.press('Escape');
  });

  step('opens the New opportunity dialog from the Contacts screen', async () => {
    // Only an opportunity or a client takes an opportunity (CD-360): a complete company, loaded by the page.
    const menuMadeId = await createReadyCompany(page, 'Menu Made d.o.o.', 'Mira Menić');
    await page.goto(BASE_URL + '/contacts', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=new-menu]');
    await click(page, '[data-testid=new-deal]');
    await page.waitForSelector('::-p-text(Create opportunity)');
    assert.equal(new URL(page.url()).pathname, '/contacts', 'still on Contacts');
    await pickDealCompany(page, menuMadeId);
    await click(page, '[data-testid=new-deal-sale-capital]');
    await clickButton(page, 'Create opportunity');
    await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
    const dealId = page.url().split('/deals/')[1];
    assert.equal((await api(page, '/crm/deals/' + dealId)).title, 'Menu Made d.o.o.');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
