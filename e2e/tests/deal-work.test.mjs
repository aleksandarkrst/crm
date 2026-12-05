// Deal products and stage to-dos: edits in the UI reach the API and come back after a reload; the
// advance gate (CD-363) holds the opportunity in its stage until the to-dos are done.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  api,
  BASE_URL,
  click,
  clickButton,
  createDealInUi,
  eventually,
  newUserWithWorkspace,
  setClosingDate,
  setValue,
  steps,
  text,
  useBrowser,
  waitForToastToClear,
} from '../lib/harness.mjs';
import { closePopover, pickOption } from '../lib/filters.mjs';

describe('opportunity products and stage to-dos', () => {
  const browser = useBrowser();
  const step = steps(browser, 'deal-work');
  let page;
  let dealId;

  /** The to-do row (the element holding its "Mark done" button) for a to-do label. */
  const todoRow = (label) =>
    page.evaluateHandle((label) => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
      let row = btn;
      while (row && !row.querySelector('button[title="Mark done"]')) row = row.parentElement;
      return row;
    }, label);

  step('sets up a workspace with a product and an opportunity', async () => {
    page = await browser.person('lina');
    await newUserWithWorkspace(page, { label: 'lines', name: 'Lina Tester', workspace: 'Lines Co', gated: true });
    await api(page, '/crm/products', { method: 'POST', body: JSON.stringify({ name: 'Website', unitPrice: 5000, vatRate: 20 }) });
    await page.reload({ waitUntil: 'networkidle0' });
    dealId = await createDealInUi(page, { company: 'Initech', contact: 'Bill Lumbergh' });
    await waitForToastToClear(page);
  });

  step('adds a product in the products dialog with quantity and monthly billing for 4 cycles', async () => {
    await setClosingDate(page, '2026-12-15');
    await eventually(async () => (await api(page, '/crm/deals/' + dealId)).closeDate === '2026-12-15');
    await click(page, '[data-testid=open-products]');
    await click(page, '[data-testid=add-line]');
    await page.waitForSelector('[data-testid=deal-line]');
    await setValue(page, '.modal input[aria-label=Quantity]', '3');
    await click(page, '[data-testid=line-billing]');
    await page.waitForSelector('::-p-text(Edit billing frequency)');
    await setValue(page, '.modal .hint-box select', 'monthly');
    await click(page, '.modal .hint-box input[type=radio]:not(:checked)'); // "Fixed number of billing cycles"
    await setValue(page, '.modal input[aria-label="Number of billing cycles"]', '4');
    await page.waitForFunction(() => document.querySelector('[data-testid=line-billing]')?.textContent.includes('Monthly (4 cycles)'));
    // 3 × 5,000 a month for 4 months, without tax; with 20% tax 72,000.
    await page.waitForFunction(() => document.querySelector('[data-testid=summary-subtotal]')?.textContent.includes('60,000.00'));
    assert.match(await page.$eval('[data-testid=summary-total]', (el) => el.textContent), /72,000\.00/);
    await click(page, '.modal-actions .btn-primary');
    await page.waitForFunction(() => !document.querySelector('.modal'));

    const line = await eventually(async () => {
      const lines = await api(page, '/crm/deal-lines');
      return lines.length === 1 && Number(lines[0].quantity) === 3 && lines[0];
    });
    assert.ok(line, 'line saved with quantity 3');
    assert.equal(line.dealId, dealId);
    assert.equal(line.billingFrequency, 'monthly');
    assert.equal(line.billingCycles, 4);
    assert.equal(line.startDate, '2026-12-16'); // the day after the closing date
  });

  step('the backend recalculates the opportunity amount', async () => {
    const amount = await eventually(async () => Number((await api(page, '/crm/deals/' + dealId)).amount) === 60000);
    assert.ok(amount, 'amount is 3 × 5000 × 4 cycles');
  });

  step('ticks, annotates and adds to-dos', async () => {
    await waitForToastToClear(page);
    const socials = await todoRow('Website + socials reviewed');
    await (await socials.$('button[title="Mark done"]')).click();
    await clickButton(page, 'Fit score entered');
    await page.type('textarea[placeholder="One line. This becomes the timeline entry."]', 'Budget confirmed');
    await clickButton(page, '+ Add a to-do for this opportunity');
    await page.waitForSelector('input[placeholder="Name this to-do"]');
    await page.type('input[placeholder="Name this to-do"]', 'Send NDA');

    const tasks = await eventually(async () => {
      const byLabel = Object.fromEntries((await api(page, '/crm/deal-tasks')).map((t) => [t.label, t]));
      const ready = byLabel['Website + socials reviewed']?.done && byLabel['Fit score entered']?.note === 'Budget confirmed' && byLabel['Send NDA'];
      return ready && byLabel;
    });
    assert.ok(tasks, 'all three to-dos saved');
    assert.equal(tasks['Website + socials reviewed'].doneByName, 'Lina Tester');
    assert.equal(tasks['Fit score entered'].done, false);
    assert.equal(tasks['Send NDA'].offPlaybook, true);
  });

  step('shows lines and to-dos again after a reload', async () => {
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('by Lina'));
    assert.match(await text(page), /Done/);
    const extra = await page.evaluate(() => [...document.querySelectorAll('input[placeholder="Name this to-do"]')].some((i) => i.value === 'Send NDA'));
    assert.ok(extra, 'off-playbook to-do shown');
    await page.waitForFunction(() => document.querySelector('[data-testid=deal-products]')?.innerText.includes('3x Website'));
    assert.match(await page.$eval('[data-testid=deal-products]', (el) => el.innerText), /Monthly \(4 cycles\)/);
    assert.match(await page.$eval('[data-testid=deal-value]', (el) => el.textContent), /60,000\.00/);
  });

  step('deletes the off-playbook to-do', async () => {
    await click(page, 'button[title="Delete this to-do"]');
    const gone = await eventually(async () => !(await api(page, '/crm/deal-tasks')).some((t) => t.label === 'Send NDA'));
    assert.ok(gone, 'to-do deleted');
  });

  step('holds the opportunity in its stage until its to-dos are done, then advances it', async () => {
    const [funnel] = await api(page, '/crm/funnels');
    const deal = await api(page, '/crm/deals/' + dealId);
    const stages = funnel.stages.filter((st) => !st.isWon).sort((a, b) => a.position - b.position);
    const current = stages.find((st) => st.id === deal.stageId);
    const next = stages[stages.indexOf(current) + 1];
    // Won waits for the last stage in a gated funnel; Advance waits for the open to-dos.
    assert.equal(await page.$eval('[data-testid=mark-won]', (el) => el.disabled), true);
    assert.equal(await page.$eval('[data-testid=advance-stage]', (el) => el.disabled), true);
    assert.match(await page.$eval('[data-testid=advance-blockers]', (el) => el.textContent), new RegExp(`to-dos? open in ${current.name}`));

    for (const item of current.checklistItems)
      await api(page, `/crm/deals/${dealId}/tasks/playbook`, { method: 'PUT', body: JSON.stringify({ stageId: current.id, checklistItemId: item.id, done: true }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelector('[data-testid=advance-stage]')?.disabled === false);
    await click(page, '[data-testid=advance-stage]');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).stageId === next.id), `moved to ${next.name}`);
  });

  step('archives a product that is on an opportunity: it leaves the list, the opportunity keeps it (CD-539)', async () => {
    await page.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
    await waitForToastToClear(page);
    // In opportunities counts the open opportunity that has it.
    await page.waitForSelector('[data-testid=product-row]');
    assert.equal(await page.$eval('[data-testid=product-open]', (el) => el.textContent), '1');
    await click(page, '[data-testid=product-row]');
    await page.waitForSelector('[data-testid=product-dialog]');
    await click(page, '[data-testid=product-archive]');
    await click(page, '[data-testid=product-archive-confirm] [data-testid=gs-confirm]');
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Product archived.'));
    await page.waitForSelector('[data-testid=products-empty]');
    const [website] = await api(page, '/crm/products');
    assert.ok(website.archivedAt, 'archived, not deleted');
    assert.ok((await api(page, '/crm/deal-lines')).some((l) => l.dealId === dealId && l.productId === website.id), 'the opportunity keeps it');
  });

  step('Status shows archived products; Delete waits until no opportunity has one; Unarchive brings it back (CD-539)', async () => {
    // Status: Archived lists it, with its tag.
    await pickOption(page, 'status', 'archived');
    await closePopover(page);
    await page.waitForSelector('[data-testid=product-archived]');
    await click(page, '[data-testid=product-row]');
    await page.waitForSelector('[data-testid=product-dialog]');
    assert.equal(await page.$('[data-testid=product-archive]'), null, 'no Archive on an archived product');
    // On an opportunity: the confirm says why, and its red button is off.
    await click(page, '[data-testid=product-delete]');
    await page.waitForSelector('[data-testid=product-delete-confirm]');
    assert.match(await page.$eval('[data-testid=product-delete-confirm]', (el) => el.innerText), /Website is on 1 opportunity\. Remove it from that opportunity first\./);
    assert.equal(await page.$eval('[data-testid=product-delete-confirm] [data-testid=gs-confirm]', (el) => el.disabled), true);
    await click(page, '[data-testid=product-delete-confirm] [data-testid=gs-close]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=product-delete-confirm]'));
    // Unarchive: back in the catalog, under Active, without the tag.
    await click(page, '[data-testid=product-unarchive]');
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Product is back in the catalog.'));
    assert.equal((await api(page, '/crm/products'))[0].archivedAt, null);
    await pickOption(page, 'status', 'active');
    await closePopover(page);
    await page.waitForSelector('[data-testid=product-row]');
    assert.equal(await page.$('[data-testid=product-archived]'), null);

    // An archived product no opportunity has is deleted for good.
    const leaflet = await api(page, '/crm/products', { method: 'POST', body: JSON.stringify({ name: 'Old leaflet', unitPrice: 50 }) });
    await api(page, `/crm/products/${leaflet.id}`, { method: 'PATCH', body: JSON.stringify({ archived: true }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await pickOption(page, 'status', 'all');
    await closePopover(page);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=product-row]').length === 2);
    await page.evaluate(() => [...document.querySelectorAll('[data-testid=product-row]')].find((r) => r.innerText.startsWith('Old leaflet')).click());
    await click(page, '[data-testid=product-delete]');
    await page.waitForSelector('[data-testid=product-delete-confirm]');
    assert.match(await page.$eval('[data-testid=product-delete-confirm] h2', (el) => el.textContent), /Delete Old leaflet\?/);
    await click(page, '[data-testid=product-delete-confirm] [data-testid=gs-confirm]');
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Product deleted.'));
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=product-row]').length === 1);
    assert.ok(!(await api(page, '/crm/products')).some((p) => p.name === 'Old leaflet'), 'deleted');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
