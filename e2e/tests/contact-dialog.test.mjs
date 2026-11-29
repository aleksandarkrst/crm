// New contact and the contact page (CD-464, the glass dialog of CD-537): the dialog lists every company
// (also those without deals) and searches them, needs only a name and a company, says after a refused
// try which required fields (a red asterisk, as on New company: CD-538) are empty, checks the phone and email, links no deal of its own accord and
// gives the contact its company's owner; the toast says whether the contact is complete. The contact
// page checks the phone and moves the contact to a company that has no deals.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, click, createNew, createReadyCompany, eventually, newUserWithWorkspace, setValue, steps, testPib, useBrowser } from '../lib/harness.mjs';

const dialog = '[data-testid=new-contact-dialog]';
const hints = (page) => page.$$eval(`${dialog} [data-testid=field-error]`, (els) => els.map((el) => el.textContent));
async function pickCompany(page, id, search) {
  await click(page, '[data-testid=new-contact-company]');
  if (search) await setValue(page, '[data-testid=new-contact-company-search]', search);
  await click(page, `[data-testid=new-contact-company-option][value="${id}"]`);
  await page.waitForFunction((id) => document.querySelector('[data-testid=new-contact-company]')?.value === id, {}, id);
}
const toast = (page, text) => page.waitForFunction((t) => document.querySelector('.toast')?.innerText.includes(t), {}, text);

describe('contact dialog and contact page', () => {
  const browser = useBrowser();
  const step = steps(browser, 'contact-dialog');
  let page;
  let tide;
  let kes;
  let contactId;
  let me;
  let busyDeal;
  let busyCompanyId;

  step('sets up two companies without deals, and a deal at a third', async () => {
    page = await browser.person('contacts');
    await newUserWithWorkspace(page, { label: 'contacts', name: 'Cora Contacts', workspace: 'Contacts Co' });
    me = (await api(page, '/profile')).userId;
    tide = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Tide d.o.o.' }) });
    kes = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'TEST-Kes d.o.o.' }) });
    const otherId = await createReadyCompany(page, 'Busy Deals d.o.o.');
    busyCompanyId = otherId;
    const funnels = await api(page, '/crm/funnels');
    busyDeal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Busy deal', funnelId: funnels[0].id, companyId: otherId }) });
  });

  step('an empty try marks the four required fields; a bad phone or email is refused; nothing is saved', async () => {
    await page.goto(BASE_URL + '/contacts', { waitUntil: 'networkidle0' });
    await createNew(page, 'contact');
    await page.waitForSelector(dialog);
    assert.match(await page.$eval(dialog, (el) => el.innerText), /The fields marked\s*\* make the contact complete/);
    // The required fields carry the New company dialog's red asterisk (CD-538), not an amber "Required".
    const marked = await page.$$eval(`${dialog} .gs-label`, (els) => els.filter((el) => el.querySelector(':scope > span > .gs-req')).map((el) => el.firstElementChild.firstChild.textContent.trim()));
    assert.deepEqual(marked, ['Full name', 'Company', 'Job title', 'Role in the decision']);
    assert.equal(await page.$(`${dialog} .kn-req`), null, 'no amber Required word');
    await click(page, '[data-testid=new-contact-create]');
    await page.waitForFunction((d) => document.querySelectorAll(`${d} [data-testid=field-error]`).length === 4, {}, dialog);
    assert.deepEqual(await hints(page), [
      'Fill this in to create the contact.',
      'Fill this in to create the contact.',
      'Fill this in, or leave the contact incomplete for now.',
      'Fill this in, or leave the contact incomplete for now.',
    ]);

    await page.type('[data-testid=new-contact-name]', 'Nina Tide');
    // The company list searches; companies without deals are in it.
    await pickCompany(page, tide.id, 'tide');
    await page.type('[data-testid=new-contact-phone]', 'abc123!!');
    await page.type('[data-testid=new-contact-email]', 'nina@tide');
    await click(page, '[data-testid=new-contact-create]');
    await page.waitForFunction((d) => /Enter a phone number/.test(document.querySelector(d).innerText) && /Enter an email address/.test(document.querySelector(d).innerText), {}, dialog);
    assert.ok(!(await api(page, '/crm/contacts')).some((c) => c.fullName === 'Nina Tide'), 'nothing saved');
  });

  step('the dialog fits a phone screen without sideways scrolling', async () => {
    await page.setViewport({ width: 360, height: 780 });
    const overflow = await page.$eval(dialog, (el) => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 1, `no sideways scroll (${overflow}px)`);
    await page.setViewport({ width: 1400, height: 1000 });
  });

  step('a name and a company create it: incomplete, at a company without deals, on no deal, owned by its company owner', async () => {
    await setValue(page, '[data-testid=new-contact-phone]', '+381 60 123 4567');
    await setValue(page, '[data-testid=new-contact-email]', 'nina@tide.example.com');
    assert.equal(await page.$eval('[data-testid=new-contact-owner]', (el) => el.dataset.value), me, 'Tide is yours, so the contact is too');
    await click(page, '[data-testid=new-contact-create]');
    await page.waitForFunction((d) => !document.querySelector(d), {}, dialog);
    await toast(page, 'Contact created. It is incomplete until the required fields are in.');
    const saved = await eventually(async () => (await api(page, '/crm/contacts')).find((c) => c.fullName === 'Nina Tide'));
    assert.equal(saved.companyId, tide.id);
    assert.equal(saved.phone, '+381 60 123 4567');
    assert.equal(saved.ownerUserId, me);
    contactId = saved.id;
    const rows = await api(page, '/crm/deals');
    assert.ok(!rows.some((r) => r.deal.primaryContactId === contactId || r.contactIds.includes(contactId)), 'on no deal');
  });

  step('all four required fields in: "Contact created."', async () => {
    await createNew(page, 'contact');
    await page.waitForSelector(dialog);
    await page.type('[data-testid=new-contact-name]', 'Ivo Kes');
    await pickCompany(page, kes.id);
    await page.type('[data-testid=new-contact-job-title]', 'CFO');
    await click(page, '[data-testid=new-contact-buyer-role]');
    await click(page, '::-p-xpath(//*[@role="option"][normalize-space(.)="Signs off budget"])');
    await click(page, '[data-testid=new-contact-create]');
    await page.waitForFunction((d) => !document.querySelector(d), {}, dialog);
    await toast(page, 'Contact created.');
    assert.ok(!(await page.$eval('.toast', (el) => el.innerText)).includes('incomplete'));
    const saved = await eventually(async () => (await api(page, '/crm/contacts')).find((c) => c.fullName === 'Ivo Kes'));
    assert.deepEqual([saved.jobTitle, saved.buyerRole, saved.companyId], ['CFO', 'Signs off budget', kes.id]);
  });

  step('the list: summary, Missing tag, count, sort, search and both empty states', async () => {
    await page.goto(BASE_URL + '/contacts', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=contacts-table]');
    // Busy Deals' qualified contact, Nina (no role) and Ivo.
    assert.equal(await page.$eval('[data-testid=contacts-summary]', (el) => el.textContent), '3 contacts at 3 companies, 1 without a role in the decision');
    assert.equal(await page.$eval('[data-testid=contacts-count]', (el) => el.textContent), '3 of 3 contacts');
    const names = () => page.$$eval('[data-testid=contact-row] td:first-child b', (els) => els.map((el) => el.textContent));
    // By company, then name.
    assert.deepEqual(await names(), ['Petar Nikolić', 'Ivo Kes', 'Nina Tide']);
    const nina = await page.$$eval('[data-testid=contact-row]', (rows) => rows.find((r) => r.innerText.includes('Nina Tide')).innerText);
    assert.match(nina, /Missing/);
    // Her empty job title is a plain hyphen (Aleksandar, 29 Nov), and the primary button has no "+".
    const ninaTitle = await page.$$eval('[data-testid=contact-row]', (rows) => rows.find((r) => r.innerText.includes('Nina Tide')).cells[1].textContent);
    assert.equal(ninaTitle, '-');
    assert.equal(await page.$eval('[data-testid=contacts-new]', (el) => el.textContent.trim()), 'New contact');
    // Role in the decision sorts, empty last.
    await click(page, '::-p-xpath(//th//button[starts-with(normalize-space(.), "Role in the decision")])');
    assert.equal((await names()).at(-1), 'Nina Tide');
    // The top bar search filters as you type; the count follows.
    await page.type('[data-testid=list-search]', 'tide');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=contact-row]').length === 1);
    assert.equal(await page.$eval('[data-testid=contacts-count]', (el) => el.textContent), '1 of 3 contacts');
    await page.type('[data-testid=list-search]', ' nobody');
    await page.waitForSelector('[data-testid=contacts-no-match]');
    await click(page, '[data-testid=contacts-no-match] button');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=contact-row]').length === 3);
    assert.equal(await page.$eval('[data-testid=list-search]', (el) => el.value), '');
  });

  step('from an opportunity: its company is fixed, the contact joins it, and a custom field is saved', async () => {
    await api(page, '/crm/custom-fields', { method: 'POST', body: JSON.stringify({ entity: 'contact', label: 'Department', type: 'text' }) });
    const field = await eventually(async () => (await api(page, '/crm/custom-fields')).find((f) => f.entity === 'contact' && f.label === 'Department'));
    await page.goto(`${BASE_URL}/deals/${busyDeal.id}`, { waitUntil: 'networkidle0' });
    await createNew(page, 'contact');
    await page.waitForSelector(dialog);
    const company = await page.$eval('[data-testid=new-contact-company]', (el) => ({ value: el.value, disabled: el.disabled }));
    assert.deepEqual(company, { value: busyCompanyId, disabled: true });
    await page.type('[data-testid=new-contact-name]', 'Olga Opportunity');
    await page.type('::-p-xpath(//*[@data-testid="new-contact-dialog"]//label[contains(., "Department")]//input)', 'Procurement');
    await click(page, '[data-testid=new-contact-create]');
    await page.waitForFunction((d) => !document.querySelector(d), {}, dialog);
    const saved = await eventually(async () => (await api(page, '/crm/contacts')).find((c) => c.fullName === 'Olga Opportunity'));
    assert.equal(saved.companyId, busyCompanyId);
    assert.equal(saved.customFields?.[field.id], 'Procurement');
    const deal = (await api(page, '/crm/deals')).find((r) => r.deal.id === busyDeal.id);
    assert.ok(deal.contactIds.includes(saved.id), 'on the opportunity it was added from');
  });

  step('the new contact shows no other deal, and its tabs say so in one line', async () => {
    await page.goto(`${BASE_URL}/contacts/${contactId}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=contact-details]');
    const body = await page.evaluate(() => document.body.innerText);
    assert.ok(!body.includes('Busy deal'), 'no deal of another company');
    // The list tabs' empty states (CD-538).
    const panel = async (key, testId) => {
      await click(page, `[data-testid=tab-${key}]`);
      return page.$eval(`[data-testid=${testId}]`, (el) => el.innerText);
    };
    assert.match(await panel('opportunities', 'contact-opportunities'), /No opportunities yet\./);
    assert.match(await panel('meetings', 'contact-meetings'), /No meetings yet\./);
    assert.match(await panel('projects', 'contact-projects'), /No projects yet\./);
    await click(page, '[data-testid=tab-details]');
  });

  step('a refused email turns the header Email off, and the saved address is kept (CD-516)', async () => {
    await api(page, `/crm/contacts/${contactId}`, { method: 'PATCH', body: JSON.stringify({ email: 'nina@tide.test' }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('a[data-testid=contact-email][href="mailto:nina@tide.test"]');
    await page.focus('input[aria-label="Email"]');
    await setValue(page, 'input[aria-label="Email"]', 'not an email');
    await page.$eval('input[aria-label="Email"]', (el) => el.blur());
    await page.waitForSelector('[data-testid=contact-details] [data-testid=field-error]');
    assert.equal(await page.$('a[href^="mailto:"]'), null, 'no mailto link while the refused email is in the field');
    assert.equal((await api(page, '/crm/contacts')).find((c) => c.id === contactId).email, 'nina@tide.test', 'the saved email is kept');
    await page.reload({ waitUntil: 'networkidle0' });
  });

  step('the contact page refuses a bad phone and keeps the saved one', async () => {
    // Focused first: the field checks and saves when it loses focus (CD-478).
    await page.focus('input[aria-label="Phone"]');
    await setValue(page, 'input[aria-label="Phone"]', 'abc123!!');
    await page.$eval('input[aria-label="Phone"]', (el) => el.blur());
    await page.waitForSelector('[data-testid=contact-details] [data-testid=field-error]');
    assert.equal(await page.$('a[href^="tel:"]'), null, 'no Call link: there is no calling from Pultly');
    assert.equal((await api(page, '/crm/contacts')).find((c) => c.id === contactId).phone, '+381 60 123 4567');
  });

  step('Change on the Company tab lists companies without deals and moves the contact there', async () => {
    await page.reload({ waitUntil: 'networkidle0' });
    await click(page, '[data-testid=tab-company]');
    await click(page, '[data-testid=contact-company-change]');
    await page.waitForSelector('[data-testid=contact-company-option]');
    const items = await page.$$eval('[data-testid=contact-company-option]', (els) => els.map((el) => el.innerText.trim()));
    assert.ok(items.some((t) => t.includes('TEST-Kes d.o.o.')), items.join(' | '));
    await setValue(page, '[data-testid=contact-company-search]', 'TEST-Kes');
    await page.evaluate(() => [...document.querySelectorAll('[data-testid=contact-company-option]')].find((el) => el.innerText.includes('TEST-Kes d.o.o.')).click());
    const moved = await eventually(async () => (await api(page, '/crm/contacts')).find((c) => c.id === contactId && c.companyId === kes.id));
    assert.ok(moved, 'moved to TEST-Kes');
    const rows = await api(page, '/crm/deals');
    assert.ok(!rows.some((r) => r.contactIds.includes(contactId)), 'still on no deal');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
