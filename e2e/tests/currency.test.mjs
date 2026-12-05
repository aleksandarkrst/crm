// Currencies (CD-83): products have no currency; a deal has one, set in its products dialog, and
// any product can go on a deal in any currency (the price is read in the deal's currency). The
// workspace's main currency is picked when it is created.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, chooseOption, click, createDealInUi, eventually, newUserWithWorkspace, steps, text, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

describe('opportunity currency', () => {
  const browser = useBrowser();
  const step = steps(browser, 'currency');
  let page;
  let dealId;

  step('the owner picks the main currency when creating the workspace', async () => {
    page = await browser.person('cora');
    await newUserWithWorkspace(page, { label: 'currency', name: 'Cora Currency', workspace: 'Currency Co', currency: 'GBP' });
    assert.equal((await api(page, '/workspace')).currency, 'GBP');
  });

  step('a product and an opportunity', async () => {
    await api(page, '/crm/products', { method: 'POST', body: JSON.stringify({ name: 'Audit', unitPrice: 1000 }) });
    await page.reload({ waitUntil: 'networkidle0' });
    dealId = await createDealInUi(page, { company: 'Dollar Corp', contact: 'Dora Dollar' });
    await waitForToastToClear(page);
  });

  step('the Products screen shows prices in the workspace currency, with no currency of their own', async () => {
    await page.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=product-row]');
    const headers = await page.$$eval('[data-testid=products-table] th', (els) => els.map((el) => el.textContent));
    assert.ok(!headers.includes('Currency'), JSON.stringify(headers));
    // CD-539 (board C-Products): "Price excl. VAT" in the workspace currency (GBP here).
    assert.match(await page.$eval('[data-testid=product-price]', (el) => el.textContent), /£1,000/);
  });

  step('the products dialog sets the opportunity currency to USD and adds the product', async () => {
    await page.goto(`${BASE_URL}/deals/${dealId}`, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=open-products]');
    await page.waitForSelector('[data-testid=deal-products-dialog]');
    await chooseOption(page, '[data-testid=deal-currency]', 'USD'); // the glass dropdown (CD-557)
    await click(page, '[data-testid=add-line]');
    await page.waitForSelector('[data-testid=deal-line]');
    await page.waitForFunction(() => document.querySelector('[data-testid=summary-subtotal]')?.textContent.includes('US$1,000.00'));
    await click(page, '[data-testid=deal-products-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=deal-products-dialog]'));
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.currency === 'USD' && Number(d.amount) === 1000 && d;
    });
    assert.ok(deal, 'opportunity saved in USD with the product');
    await page.waitForFunction(() => document.querySelector('[data-testid=deal-value]')?.textContent.includes('US$1,000.00'));
  });

  step('the same product stays when the opportunity switches to RSD (no currency on products)', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=open-products]');
    await page.waitForSelector('[data-testid=deal-line]');
    await chooseOption(page, '[data-testid=deal-currency]', 'RSD');
    await click(page, '[data-testid=deal-products-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=deal-products-dialog]'));
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.currency === 'RSD' && d;
    });
    assert.equal(Number(deal.amount), 1000);
    const lines = (await api(page, '/crm/deal-lines')).filter((l) => l.dealId === dealId);
    assert.equal(lines.length, 1);
    assert.equal(Number(lines[0].unitPrice), 1000);
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
