// CD-83: the product dialog on the Products page, the deal's products dialog (tax mode, discounts,
// installments) and the redesigned deal page (header with Won and Lost, stage bar, sections).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, click, clickButton, confirmGlass, createDealInUi, eventually, newUserWithWorkspace, setValue, steps, text, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

describe('products and the opportunity page', () => {
  const browser = useBrowser();
  const step = steps(browser, 'deal-products');
  let page;
  let dealId;

  step('the product dialog says what is wrong under the fields', async () => {
    page = await browser.person('paula');
    await newUserWithWorkspace(page, { label: 'products', name: 'Paula Products', workspace: 'Products Co' });
    await page.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
    // CD-539: the empty card's one line and its button.
    assert.match(await page.$eval('[data-testid=products-empty]', (el) => el.innerText), /No products yet\. Add what you sell so opportunities can use it\./);
    await click(page, '[data-testid=products-new]');
    await page.waitForSelector('[data-testid=product-dialog]');
    await click(page, '[data-testid=product-save]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=product-dialog] [data-testid=field-error]').length === 2);
    const errors = await page.$$eval('[data-testid=product-dialog] [data-testid=field-error]', (els) => els.map((el) => el.textContent));
    assert.deepEqual(errors, ['Give the product a name.', 'Enter the price, for example 1800 or 1800.50.']);
    await page.type('[data-testid=product-price-input]', '12k');
    await page.waitForFunction(() => document.querySelector('[data-testid=product-dialog]')?.innerText.includes('Numbers only, for example 1800 or 1800.50.'));
    // No native selects, radios or number inputs left in it.
    assert.equal(await page.$$eval('[data-testid=product-dialog] select, [data-testid=product-dialog] input[type=radio], [data-testid=product-dialog] input[type=number]', (els) => els.length), 0);
    // Cancel closes without asking or saving.
    await clickButton(page, 'Cancel');
    await page.waitForFunction(() => !document.querySelector('[data-testid=product-dialog]'));
    assert.equal((await api(page, '/crm/products')).length, 0);
  });

  step('adds a recurring product in the product dialog', async () => {
    await click(page, '[data-testid=products-new]');
    await page.waitForSelector('[data-testid=product-dialog]');
    await page.type('[data-testid=product-name]', 'Automation');
    await page.type('[data-testid=product-description]', 'Workflow automation seats');
    await page.type('[data-testid=product-price-input]', '40');
    await setValue(page, '[data-testid=product-vat]', '10');
    await page.type('[data-testid=product-unit]', 'seat');
    await click(page, '[data-testid=product-billing-monthly]');
    await click(page, '[data-testid=product-cycles-fixed]');
    await setValue(page, '[data-testid=product-cycles]', '4');
    await click(page, '[data-testid=product-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=product-dialog]'));
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Product created.'));
    const product = await eventually(async () => (await api(page, '/crm/products')).find((p) => p.name === 'Automation'));
    assert.deepEqual(
      { description: product.description, unit: product.unit, unitPrice: Number(product.unitPrice), quantity: Number(product.quantity), vatRate: Number(product.vatRate), billingFrequency: product.billingFrequency, billingCycles: product.billingCycles },
      { description: 'Workflow automation seats', unit: 'seat', unitPrice: 40, quantity: 1, vatRate: 10, billingFrequency: 'monthly', billingCycles: 4 },
    );
  });

  step('the list shows the billing tag and price, and a row opens the product for editing', async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid=product-billing]')?.textContent === 'Monthly');
    assert.match(await page.$eval('[data-testid=product-price]', (el) => el.textContent), /40 per seat/);
    await click(page, '[data-testid=product-row]');
    await page.waitForSelector('[data-testid=product-dialog]');
    assert.equal(await page.$eval('[data-testid=product-name]', (el) => el.value), 'Automation');
    assert.equal(await page.$eval('[data-testid=product-vat]', (el) => el.value), '10');
    await click(page, '[data-testid=product-cycles-renew]');
    await click(page, '[data-testid=product-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=product-dialog]'));
    const renewed = await eventually(async () => (await api(page, '/crm/products')).find((p) => p.name === 'Automation' && p.billingCycles === null));
    assert.ok(renewed, 'renews until canceled');
    await api(page, '/crm/products', { method: 'POST', body: JSON.stringify({ name: 'Setup', unitPrice: 1000, vatRate: 20 }) });
  });

  step('the opportunity page: name in the header, not in the screen title; its seven tabs', async () => {
    await page.reload({ waitUntil: 'networkidle0' });
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    dealId = await createDealInUi(page, { company: 'Globex', contact: 'Hank Scorpio' });
    await waitForToastToClear(page);
    assert.equal(await page.$eval('[data-testid=deal-title]', (el) => el.value), 'Globex');
    assert.equal(await page.$eval('header.crm-topbar h1', (el) => el.textContent), 'Pipeline');
    assert.ok(await page.$('[data-testid=stage-bar] .op-stg.current[aria-current=step]'), 'the stage bar marks the current stage');
    // The board's tabs (CD-536), with Summary and Contacts beside them.
    const tabs = await page.$$eval('.cp-tabs [role=tab]', (els) => els.map((el) => el.textContent.replace(/\d+\+?$/, '').trim()));
    assert.deepEqual(tabs, ['To-do', 'Qualification', 'Products', 'Documents', 'Meetings', 'Notes', 'Activity']);
    assert.ok(await page.$('[data-testid=opportunity-summary]'));
    assert.ok(await page.$('[data-testid=opportunity-contacts]'));
    assert.match(await page.$eval('[data-testid=deal-meta]', (el) => el.innerText), /Globex/);
    // No WhatsApp or LinkedIn in the composer until those integrations exist (CD-224).
    await click(page, '[data-testid=tab-notes]');
    const composer = await page.$$eval('.composer-tab', (els) => els.map((el) => el.textContent.trim()));
    assert.ok(!composer.some((t) => t.startsWith('WhatsApp') || t.startsWith('LinkedIn')), JSON.stringify(composer));
    await click(page, '[data-testid=tab-todo]');
    assert.ok(!(await text(page)).includes('Delete opportunity'), 'Delete opportunity is in the menu, not on the page');
  });

  step('one-time products with tax included and an opportunity discount', async () => {
    await click(page, '[data-testid=open-products]');
    await click(page, '[data-testid=add-line]');
    await page.waitForSelector('[data-testid=deal-line]');
    // The first product of the catalog (by name) is Automation; pick Setup.
    const setupId = (await api(page, '/crm/products')).find((p) => p.name === 'Setup').id;
    await setValue(page, '.modal select[aria-label=Product]', setupId);
    await page.$$eval('.modal select', (els) => {
      const mode = els.find((el) => [...el.options].some((o) => o.value === 'inclusive'));
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(mode, 'inclusive');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await clickButton(page, '+ Add discount');
    await setValue(page, '.modal input[aria-label="Discount value"]', '10');
    // 1,000 incl. 20% tax, less 10%: 900 with tax, 750 without.
    await page.waitForFunction(() => document.querySelector('[data-testid=summary-total]')?.textContent.includes('900.00'));
    assert.match(await page.$eval('[data-testid=summary-subtotal]', (el) => el.textContent), /750\.00/);
    await click(page, '.modal-actions .btn-primary');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return Number(d.amount) === 750 && d;
    });
    assert.equal(deal.taxMode, 'inclusive');
    assert.equal(deal.discounts.length, 1);
  });

  step('installments that don\'t add up get a warning; saved ones show on the opportunity', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=open-products]');
    await clickButton(page, 'Installments (0)');
    await clickButton(page, '+ Installment');
    await page.waitForSelector('[data-testid=installment]');
    await setValue(page, '.modal input[aria-label="Installment amount"]', '400');
    await setValue(page, '.modal input[aria-label="Billing date"]', '2027-01-15');
    await page.waitForSelector('[data-testid=installments-mismatch]');
    await clickButton(page, '+ Installment');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=installment]').length === 2);
    await page.$$eval('.modal input[aria-label="Billing date"]', (els) => {
      const el = els[1];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '2027-02-15');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // The second one takes what is left (500), so the warning goes away.
    await page.waitForFunction(() => !document.querySelector('[data-testid=installments-mismatch]'));
    await click(page, '.modal-actions .btn-primary');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.installments.length === 2 && d;
    });
    assert.deepEqual(
      deal.installments.map((i) => [i.date, i.amount]),
      [
        ['2027-01-15', 400],
        ['2027-02-15', 500],
      ],
    );
    // The Products tab shows them (CD-536).
    await click(page, '[data-testid=tab-products]');
    await page.waitForSelector('[data-testid=deal-installments]');
    assert.match(await page.$eval('[data-testid=deal-installments]', (el) => el.innerText), /2[\s\S]*900\.00/);
  });

  step('a recurring product next to installments is refused', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=open-products]');
    await clickButton(page, 'Products (1)'); // it opens on the installments
    await click(page, '[data-testid=add-line]'); // Automation, monthly
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=deal-line]').length === 2);
    await click(page, '.modal-actions .btn-primary');
    await page.waitForFunction(() => document.querySelector('.modal [role=alert]')?.textContent.includes('one-time products only'));
    await clickButton(page, 'Cancel');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    assert.equal((await api(page, '/crm/deal-lines')).filter((l) => l.dealId === dealId).length, 1);
  });

  step('Won moves the opportunity to the won stage', async () => {
    await click(page, '[data-testid=mark-won]');
    await page.waitForSelector('[data-testid=won-state]');
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.outcome === 'won' && d;
    });
    assert.ok(deal, 'won in the API');
  });

  step('the owner deletes the opportunity from the header menu', async () => {
    await click(page, 'button[aria-label="More actions"]');
    await clickButton(page, 'Delete opportunity');
    // The app's own glass confirm (CD-278, CD-536), not the browser's.
    assert.match(await confirmGlass(page), /^Delete .*\?$/);
    await page.waitForFunction(() => location.pathname.startsWith('/pipeline'));
    const gone = await eventually(async () => !(await api(page, '/crm/deals')).some((d) => d.deal.id === dealId));
    assert.ok(gone, 'opportunity deleted');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
