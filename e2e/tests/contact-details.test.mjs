// Contact details and personal details (CD-361, the company's dialog and list since CD-534): the New
// contact dialog on the company's Contacts tab takes the job title and the role in the decision, the
// contact owned by whoever adds it; the contact page saves Org unit, Source, Influence and the Personal
// section; the company's contact list flags a contact with no role in the decision.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, click, eventually, newUserWithWorkspace, setValue, steps, testPib, useBrowser } from '../lib/harness.mjs';

describe('contact details and personal details', () => {
  const browser = useBrowser();
  const step = steps(browser, 'contact-details');
  let page;
  let company;
  let contactId;

  /** Opens one of the company page's tabs (CD-534, 28 Nov boards): Details, Contacts, Opportunities, Meetings, Tasks, Projects, History. */
  const openTab = async (key) => {
    await click(page, `[data-testid=tab-${key}]`);
    await page.waitForFunction((key) => document.querySelector(`[data-testid=tab-${key}]`)?.getAttribute('aria-selected') === 'true', {}, key);
  };

  // CD-534 (board C-Company, 28 Nov) replaced the dialog: only the full name is required and the role is one of
  // the new five as pills. The dialog has no owner field: the API gives the contact its company's owner (CD-537),
  // here Dora, who created Acme.
  step('the New contact dialog takes the job title and the role in the decision, with you as the owner', async () => {
    page = await browser.person('details');
    await newUserWithWorkspace(page, { label: 'details', name: 'Dora Details', workspace: 'Details Co' });
    company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Acme d.o.o.' }) });
    await page.goto(`${BASE_URL}/companies/${company.id}`, { waitUntil: 'networkidle0' });
    await openTab('contacts');
    await click(page, '[data-testid=company-add-contact]');
    await page.waitForSelector('[data-testid=company-contact-dialog]');
    assert.equal(await page.$eval('[data-testid=company-contact-dialog] h2', (el) => el.textContent), 'New contact at Acme d.o.o.');
    const roles = await page.$$eval('[data-testid=contact-dialog-roles] button', (els) => els.map((el) => el.textContent));
    assert.deepEqual(roles, ['Decision maker', 'Signs off budget', 'Influencer', 'User', 'Not involved']);

    await page.type('[data-testid=contact-dialog-name]', 'Rita Role');
    await page.type('[data-testid=contact-dialog-title]', 'Head of purchasing');
    await click(page, '[data-testid=contact-dialog-roles] button::-p-text(Decision maker)');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=contact-dialog-roles] button[aria-pressed=true]')].map((el) => el.textContent).join() === 'Decision maker');
    await click(page, '[data-testid=contact-dialog-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=company-contact-dialog]'));
    const saved = await eventually(async () => (await api(page, '/crm/contacts')).find((c) => c.fullName === 'Rita Role'));
    assert.equal(saved.jobTitle, 'Head of purchasing');
    assert.equal(saved.buyerRole, 'Decision maker');
    assert.equal(saved.companyId, company.id);
    assert.equal(saved.ownerName, 'Dora Details');
    contactId = saved.id;
  });

  step('a contact with no role in the decision is flagged on the company; an older role still counts', async () => {
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Nino Norole', companyId: company.id }) });
    // "Champion" is one of the roles from before CD-534: it is no longer offered, but a contact keeps it and it counts.
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Cleo Champion', companyId: company.id, buyerRole: 'Champion' }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await openTab('contacts');
    await page.waitForFunction(() => ['Rita Role', 'Nino Norole', 'Cleo Champion'].every((n) => document.querySelector('[data-testid=company-contacts]')?.innerText.includes(n)));
    const rows = await page.$$eval('[data-testid=company-contact]', (els) =>
      els.map((el) => ({ name: el.querySelector('[data-testid=company-contact-name]').textContent, role: el.querySelector('[data-testid=contact-role]').dataset.value, flagged: !!el.querySelector('[data-testid=no-role-badge]') })),
    );
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    assert.equal(rows.filter((r) => r.flagged).length, 1, JSON.stringify(rows));
    assert.deepEqual(byName['Nino Norole'], { name: 'Nino Norole', role: '', flagged: true });
    assert.deepEqual(byName['Rita Role'], { name: 'Rita Role', role: 'Decision maker', flagged: false });
    assert.deepEqual(byName['Cleo Champion'], { name: 'Cleo Champion', role: 'Champion', flagged: false });
  });

  step('the contact page saves Details and Personal, and they survive a reload', async () => {
    await page.goto(`${BASE_URL}/contacts/${contactId}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=contact-personal]');
    await setValue(page, 'input[aria-label="Org unit"]', 'Procurement');
    await page.select('select[aria-label="Source"]', 'Referral');
    await setValue(page, 'textarea[aria-label="Influence on the opportunity"]', 'Signs off on budgets over 10k');
    await click(page, 'button[aria-label="Birthday"]');
    await setValue(page, 'input[aria-label="Birthday"]', '1985-04-12');
    await setValue(page, 'input[aria-label="Spouse"]', 'Marko');
    await setValue(page, 'input[aria-label="Children"]', 'Ana (7)');
    await setValue(page, 'input[aria-label="Pets"]', 'Dog Rex');
    const saved = await eventually(async () => {
      const c = (await api(page, '/crm/contacts')).find((x) => x.id === contactId);
      return c.orgUnit === 'Procurement' && c.source === 'Referral' && c.influence === 'Signs off on budgets over 10k' && c.birthday === '1985-04-12' && c.spouseName === 'Marko' && c.children === 'Ana (7)' && c.pets === 'Dog Rex' && c;
    });
    assert.ok(saved, 'details and personal details saved');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=contact-personal]');
    assert.equal(await page.$eval('input[aria-label="Spouse"]', (el) => el.value), 'Marko');
    assert.equal(await page.$eval('input[aria-label="Org unit"]', (el) => el.value), 'Procurement');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
