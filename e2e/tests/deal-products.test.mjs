// CD-83: the product dialog on the Products page, the deal's products dialog (tax mode, discounts,
// installments) and the redesigned deal page (header with Won and Lost, stage bar, sections).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, chooseOption, click, clickButton, confirmGlass, createDealInUi, eventually, newUserWithWorkspace, pickGlassDate, setValue, steps, text, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

/** The opportunity's Add products dialog, glass since CD-557: no native selects or date inputs in it. */
const DIALOG = '[data-testid=deal-products-dialog]';
const noNativeControls = (page) => page.$$eval(`${DIALOG} select, ${DIALOG} input[type=date], ${DIALOG} input[type=radio], ${DIALOG} input[type=number]`, (els) => els.length);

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
    // Every control is glass (Aleksandar's check, 4 Dec): dropdowns, the calendar, segmented choices.
    assert.equal(await noNativeControls(page), 0, 'no native selects, date, radio or number inputs');
    // The first product of the catalog (by name) is Automation; pick Setup, and amounts with tax included.
    await chooseOption(page, `${DIALOG} [data-testid=line-product]`, 'Setup');
    await chooseOption(page, '[data-testid=deal-tax-mode]', 'Tax inclusive');
    await click(page, '[data-testid=add-discount]');
    await setValue(page, `${DIALOG} input[aria-label="Discount value"]`, '10');
    // 1,000 incl. 20% tax, less 10%: 900 with tax, 750 without.
    await page.waitForFunction(() => document.querySelector('[data-testid=summary-total]')?.textContent.includes('900.00'));
    assert.match(await page.$eval('[data-testid=summary-subtotal]', (el) => el.textContent), /750\.00/);
    await click(page, '[data-testid=deal-products-save]');
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, DIALOG);
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return Number(d.amount) === 750 && d;
    });
    assert.equal(deal.taxMode, 'inclusive');
    assert.equal(deal.discounts.length, 1);
  });

  step('the Products tab edits Qty and Price in the table, with the messages; the value follows (CD-557)', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=tab-products]');
    const qty = '[data-testid=deal-product] input[aria-label="Quantity of Setup"]';
    const price = '[data-testid=deal-product] input[aria-label="Price of Setup"]';
    await page.waitForSelector(qty);
    // Text is not saved: the table says why, and Escape puts the saved value back.
    await page.focus(qty);
    await setValue(page, qty, 'two');
    await page.$eval(qty, (el) => el.blur());
    await page.waitForFunction(() => document.querySelector('[data-testid=product-error]')?.textContent === 'Quantity must be a number.');
    await page.focus(qty);
    await page.keyboard.press('Escape');
    await page.waitForFunction((sel) => document.querySelector(sel).value === '1' && !document.querySelector('[data-testid=product-error]'), {}, qty);
    await page.focus(price);
    await setValue(page, price, 'a lot');
    await page.$eval(price, (el) => el.blur());
    await page.waitForFunction(() => document.querySelector('[data-testid=product-error]')?.textContent === 'Price must be a number, for example 1800 or 1800.50.');
    await page.focus(price);
    await page.keyboard.press('Escape');
    // Two of them at 1,200, typed one right after the other (the second save waits for the first and
    // keeps it): 2,400 incl. 20% tax, less 10%: 2,160 with tax, 1,800 without, and the value follows.
    const edit = async (sel, value) => {
      await page.focus(sel);
      await setValue(page, sel, value);
      await page.keyboard.press('Enter');
    };
    await edit(qty, '2');
    await edit(price, '1200');
    assert.ok(await eventually(async () => Number((await api(page, '/crm/deals/' + dealId)).amount) === 1800), 'both edits kept; the value follows the products');
    const line = (await api(page, '/crm/deal-lines')).find((l) => l.dealId === dealId);
    assert.deepEqual([Number(line.quantity), Number(line.unitPrice)], [2, 1200]);
    await page.waitForFunction(() => document.querySelector('[data-testid=total-excl]')?.textContent.includes('1,800.00'));
    assert.match(await page.$eval('[data-testid=total-incl]', (el) => el.textContent), /2,160\.00/);
    assert.match(await page.$eval('[data-testid=deal-totals]', (el) => el.innerText), /VAT 20%/);
    assert.match(await page.$eval('[data-testid=deal-value]', (el) => el.textContent), /1,800\.00/);
    // Back to one at 1,000, for the installments below.
    await edit(qty, '1');
    await edit(price, '1000');
    assert.ok(await eventually(async () => Number((await api(page, '/crm/deals/' + dealId)).amount) === 750));
  });

  step('× removes a product from the table and its Undo puts it back; the value follows (CD-557)', async () => {
    await waitForToastToClear(page);
    const linesOfDeal = async () => (await api(page, '/crm/deal-lines')).filter((l) => l.dealId === dealId);
    await click(page, '[data-testid=deal-product] button[aria-label="Remove Setup"]');
    await page.waitForFunction(() => document.querySelector('.toast')?.innerText.includes('Setup removed.'));
    await page.waitForFunction(() => !document.querySelector('[data-testid=deal-product]'));
    assert.ok(await eventually(async () => (await linesOfDeal()).length === 0 && Number((await api(page, '/crm/deals/' + dealId)).amount) === 0), 'removed; the value drops');
    // Undo saves it again (as a new line: the old one is gone), with its quantity and price.
    await page.click('[data-testid=toast-action]');
    await page.waitForSelector('[data-testid=deal-product] input[aria-label="Quantity of Setup"]');
    assert.ok(await eventually(async () => Number((await api(page, '/crm/deals/' + dealId)).amount) === 750), 'Undo brings the value back');
    const [line] = await linesOfDeal();
    assert.deepEqual([Number(line.quantity), Number(line.unitPrice)], [1, 1000]);
    await page.waitForFunction(() => document.querySelector('[data-testid=deal-value]')?.textContent.includes('750.00'));
  });

  step('installments that don\'t add up get a warning; saved ones show on the opportunity', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=open-products]');
    await clickButton(page, 'Installments (0)');
    await click(page, '[data-testid=add-installment]');
    await page.waitForSelector('[data-testid=installment]');
    await setValue(page, `${DIALOG} input[aria-label="Installment amount"]`, '400');
    // Billing dates are picked in the glass calendar.
    await pickGlassDate(page, 'installment-date-0', '2027-01-15');
    await page.waitForSelector('[data-testid=installments-mismatch]');
    await click(page, '[data-testid=add-installment]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=installment]').length === 2);
    await pickGlassDate(page, 'installment-date-1', '2027-02-15');
    // The second one takes what is left (500), so the warning goes away.
    await page.waitForFunction(() => !document.querySelector('[data-testid=installments-mismatch]'));
    assert.equal(await noNativeControls(page), 0, 'the installments are glass too');
    await click(page, '[data-testid=deal-products-save]');
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, DIALOG);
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
    await click(page, '[data-testid=deal-products-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=deal-products-error]')?.textContent.includes('one-time products only'));
    // Escape asks before dropping the change; Discard closes without saving.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid=deal-products-discard]');
    await clickButton(page, 'Discard');
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, DIALOG);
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
