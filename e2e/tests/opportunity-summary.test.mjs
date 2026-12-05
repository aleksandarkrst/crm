// The opportunity page's right column after Aleksandar's check (CD-536, 4 Dec): Closing date is the
// glass calendar (dd.mm.yyyy, Clear empties it), the Contacts card's Add can make a new contact, who
// joins the opportunity, and the Company card is back below Contacts (5 Dec).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, chooseOption, click, createDealInUi, createReadyCompany, eventually, newUserWithWorkspace, setClosingDate, setValue, steps, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

describe('the opportunity summary and contacts', () => {
  const browser = useBrowser();
  const step = steps(browser, 'opportunity-summary');
  let page;
  let dealId;

  step('sets up an opportunity', async () => {
    page = await browser.person('sam');
    await newUserWithWorkspace(page, { label: 'summary', name: 'Sam Summary', workspace: 'Summary Co' });
    dealId = await createDealInUi(page, { company: 'Summit d.o.o.', contact: 'Sara Summit' });
    await waitForToastToClear(page);
  });

  step('Closing date is the glass calendar, reads dd.mm.yyyy, and Clear empties it', async () => {
    assert.equal(await page.$('input[type=date][aria-label="Closing date"]'), null, 'not the browser date field');
    assert.match(await page.$eval('[data-testid=deal-close-date-open]', (el) => el.textContent), /Pick a date/);
    // No source yet: the placeholder, never the stored dash (Bugbot on #261).
    assert.match(await page.$eval('[data-testid=deal-source]', (el) => el.textContent), /Not set/);
    await setClosingDate(page, '2027-03-15');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).closeDate === '2027-03-15'), 'saved');
    await page.waitForFunction(() => document.querySelector('[data-testid=deal-close-date-open]')?.textContent === '15.03.2027');
    await click(page, '[data-testid=deal-close-date-open]');
    await click(page, '[data-testid=deal-close-date-clear]');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).closeDate === null), 'cleared');
  });

  step("the Contacts card's Add makes a new contact, who joins the opportunity", async () => {
    await click(page, '[data-testid=opportunity-add-contact]');
    await click(page, '[data-testid=opportunity-new-contact]');
    await page.waitForSelector('[data-testid=new-contact-name]');
    await setValue(page, '[data-testid=new-contact-name]', 'Nikola Novi');
    await setValue(page, '[data-testid=new-contact-job-title]', 'CFO');
    await click(page, '[data-testid=new-contact-create]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=new-contact-name]'));
    // Still on the opportunity, with the new contact in its Contacts card.
    assert.match(new URL(page.url()).pathname, new RegExp(`/deals/${dealId}$`));
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=opportunity-contact]')].some((el) => el.innerText.includes('Nikola Novi')));
    const deal = await api(page, '/crm/deals/' + dealId);
    const contacts = await api(page, '/crm/contacts');
    const nikola = contacts.find((c) => c.fullName === 'Nikola Novi');
    assert.equal(nikola?.companyId, deal.companyId, 'at the opportunity’s company');
  });

  step('the Company card below Contacts shows the company, saves its industry, and Change moves the opportunity', async () => {
    const card = '[data-testid=opportunity-company]';
    const order = await page.$$eval('.op-side > .cp-card', (els) => els.map((el) => el.dataset.testid));
    assert.deepEqual(order, ['opportunity-summary', 'opportunity-contacts', 'opportunity-company']);
    assert.match(await page.$eval(card + ' [data-testid=opportunity-company-row]', (el) => el.innerText), /Summit d\.o\.o\./);
    const { companyId } = await api(page, '/crm/deals/' + dealId);
    await chooseOption(page, '[data-testid=opportunity-company-industry]', 'Wine');
    assert.ok(await eventually(async () => (await api(page, '/crm/companies/' + companyId)).industry === 'Wine'), 'saved on the company');

    const other = await createReadyCompany(page, 'Drugi d.o.o.', 'Dragan Drugi');
    await page.reload({ waitUntil: 'networkidle0' });
    await click(page, '[data-testid=opportunity-company-change]');
    await setValue(page, '[data-testid=opportunity-company-search]', 'Drugi');
    await click(page, '[data-testid=opportunity-company-option]');
    await page.waitForFunction((sel) => document.querySelector(sel)?.innerText.includes('Drugi d.o.o.'), {}, card + ' [data-testid=opportunity-company-row]');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).companyId === other), 'moved in the API');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
