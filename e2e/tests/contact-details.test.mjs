// Contact details and personal details (CD-361, the company's dialog and list since CD-534): the New
// contact dialog on the company's Contacts tab takes the job title and the role in the decision, the
// contact owned by whoever adds it; the contact page saves Org unit, Source, Influence and the Personal
// section; the company's contact list flags a contact with no role in the decision. The contact page
// in the glass design (CD-538): header, three KPIs and tabs, Details first; the birthday is day and month.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, chooseOption, click, eventually, newUserWithWorkspace, READY_IDENTITY, setValue, steps, testPib, useBrowser } from '../lib/harness.mjs';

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
    // The glass page (CD-538): three KPIs, the tabs in the board's order with Details open.
    await page.waitForSelector('[data-testid=contact-personal]');
    assert.deepEqual(await page.$$eval('[data-testid=contact-kpis] .cp-kpi-label', (els) => els.map((el) => el.textContent)), ['Open tasks', 'Next meeting', 'Last contacted']);
    assert.deepEqual(
      await page.$$eval('[role=tablist] [role=tab]', (els) => els.map((el) => el.firstChild.textContent)),
      ['Details', 'Company', 'Opportunities', 'Meetings', 'Tasks', 'Projects', 'History'],
    );
    assert.equal(await page.$eval('[data-testid=tab-details]', (el) => el.getAttribute('aria-selected')), 'true');
    await setValue(page, 'input[aria-label="Org unit"]', 'Procurement');
    await chooseOption(page, '[data-testid=contact-source]', 'Referral');
    await setValue(page, 'textarea[aria-label="Influence on the opportunity"]', 'Signs off on budgets over 10k');
    // Day and month (CD-538): with no year stored, 2000 is kept, so 29 February works too.
    await page.focus('input[aria-label="Birthday"]');
    await setValue(page, 'input[aria-label="Birthday"]', '12.4');
    await page.$eval('input[aria-label="Birthday"]', (el) => el.blur());
    await setValue(page, 'input[aria-label="Spouse"]', 'Marko');
    await setValue(page, 'input[aria-label="Children"]', 'Ana (7)');
    await setValue(page, 'input[aria-label="Pets"]', 'Dog Rex');
    const saved = await eventually(async () => {
      const c = (await api(page, '/crm/contacts')).find((x) => x.id === contactId);
      return c.orgUnit === 'Procurement' && c.source === 'Referral' && c.influence === 'Signs off on budgets over 10k' && c.birthday === '2000-04-12' && c.spouseName === 'Marko' && c.children === 'Ana (7)' && c.pets === 'Dog Rex' && c;
    });
    assert.ok(saved, 'details and personal details saved');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=contact-personal]');
    assert.equal(await page.$eval('input[aria-label="Spouse"]', (el) => el.value), 'Marko');
    assert.equal(await page.$eval('input[aria-label="Org unit"]', (el) => el.value), 'Procurement');
    assert.equal(await page.$eval('input[aria-label="Birthday"]', (el) => el.value), '12.04.');
    // A day the month doesn't have is refused and the saved one is kept.
    await page.focus('input[aria-label="Birthday"]');
    await setValue(page, 'input[aria-label="Birthday"]', '31.04.');
    await page.$eval('input[aria-label="Birthday"]', (el) => el.blur());
    await page.waitForSelector('[data-testid=contact-personal] [data-testid=field-error]');
    assert.equal((await api(page, '/crm/contacts')).find((x) => x.id === contactId).birthday, '2000-04-12');
  });

  // CD-478's guard on the glass page (CD-538 review): a cleared name is refused, and a fragment typed on
  // the way down ("R") isn't saved either; leaving the field puts the name back.
  step('Full name can\'t be cleared: red, nothing saved, the name comes back', async () => {
    const name = '[data-testid=contact-field-name]';
    await page.focus(name);
    await setValue(page, name, 'R');
    await setValue(page, name, '');
    await page.waitForFunction(() => document.querySelector('[data-testid=contact-details] [data-testid=field-problem]')?.textContent === 'A contact needs a name.');
    assert.equal(await page.$eval('[data-testid=record-name]', (el) => el.textContent), 'Rita Role', 'the heading keeps the name');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal((await api(page, '/crm/contacts')).find((x) => x.id === contactId).fullName, 'Rita Role', 'neither "" nor "R" was saved');
    await page.$eval(name, (el) => el.blur());
    await page.waitForFunction((sel) => document.querySelector(sel)?.value === 'Rita Role', {}, name);
    assert.equal(await page.$('[data-testid=contact-details] [data-testid=field-problem]'), null);
  });

  step('a contact without a role in the decision is amber on its page until one is picked', async () => {
    const nino = (await api(page, '/crm/contacts')).find((c) => c.fullName === 'Nino Norole');
    await page.goto(`${BASE_URL}/contacts/${nino.id}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=contact-details] .cp-role.missing');
    assert.match(await page.$eval('[data-testid=contact-details]', (el) => el.innerText), /Needed for a complete contact/);
    await chooseOption(page, '[data-testid=contact-buyer-role]', 'Influencer');
    await page.waitForFunction(() => !document.querySelector('[data-testid=contact-details] .cp-role.missing'));
    assert.ok(await eventually(async () => (await api(page, '/crm/contacts')).find((c) => c.id === nino.id).buyerRole === 'Influencer'), 'role saved');
  });

  // CD-538 QA (30 Nov): an opportunity's primary contact with no job title, email or phone showed "—" as the
  // value of the Email and Phone inputs, to be deleted before typing. Empty values are empty (rule CD-530).
  step("an opportunity's primary contact with no email or phone has empty fields, not a dash", async () => {
    // A company that can take an opportunity (Acme is still a lead), and a contact with a name and a role in the decision only.
    const ready = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Bare Trade d.o.o.', ...READY_IDENTITY }) });
    const bare = await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Bora Bare', companyId: ready.id, buyerRole: 'Decision maker' }) });
    const funnels = await api(page, '/crm/funnels');
    await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Bare rollout', funnelId: funnels[0].id, companyId: ready.id, primaryContactId: bare.id }) });
    await page.goto(`${BASE_URL}/contacts/${bare.id}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=contact-details] input[aria-label="Email"]');
    const fields = await page.$$eval('[data-testid=contact-details] input[aria-label="Job title"], [data-testid=contact-details] input[aria-label="Email"], [data-testid=contact-details] input[aria-label="Phone"]', (els) =>
      els.map((el) => [el.getAttribute('aria-label'), el.value, el.placeholder]),
    );
    assert.deepEqual(fields, [
      ['Job title', '', 'Job title'],
      ['Email', '', 'name@company.com'],
      ['Phone', '', '+381 60 123 4567'],
    ]);
    assert.doesNotMatch(await page.$eval('[data-testid=record-name]', (el) => el.parentElement.innerText), /—/, 'no long dash in the header');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
