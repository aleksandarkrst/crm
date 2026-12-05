// Deal products and stage to-dos: edits in the UI reach the API and come back after a reload; the
// advance gate (CD-363) holds the opportunity in its stage until the to-dos are done.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  api,
  BASE_URL,
  chooseOption,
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
  // A tab's count on the Opportunity page (CD-536), or null when it shows none.
  const tabCount = (tab) => page.$eval(`[data-testid=tab-${tab}] .cp-tab-n`, (el) => el.textContent).catch(() => null);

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
    const dialog = '[data-testid=deal-products-dialog]';
    await setValue(page, `${dialog} input[aria-label=Quantity]`, '3');
    // Billing in glass (CD-557): the frequency dropdown, then "Fixed number" of cycles.
    await click(page, '[data-testid=line-billing]');
    await page.waitForSelector('[data-testid=line-billing-box]');
    await chooseOption(page, '[data-testid=line-billing-box] .gs-ddb', 'Monthly');
    await click(page, '[data-testid=line-billing-box] .gs-seg button:not(.on)'); // "Fixed number"
    await setValue(page, `${dialog} input[aria-label="Number of billing cycles"]`, '4');
    await page.waitForFunction(() => document.querySelector('[data-testid=line-billing]')?.textContent.includes('Monthly (4 cycles)'));
    // 3 × 5,000 a month for 4 months, without tax; with 20% tax 72,000.
    await page.waitForFunction(() => document.querySelector('[data-testid=summary-subtotal]')?.textContent.includes('60,000.00'));
    assert.match(await page.$eval('[data-testid=summary-total]', (el) => el.textContent), /72,000\.00/);
    await click(page, '[data-testid=deal-products-save]');
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, dialog);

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
    // The To-do tab's count follows the ticks and the add row (CD-536).
    const open = Number(await tabCount('todo'));
    assert.ok(open > 0, 'the To-do tab counts the open to-dos');
    // The To-do tab (CD-536): a round tick per to-do; a playbook to-do opens its details; the add row names a new one.
    await click(page, '[role=checkbox][aria-label="Website + socials reviewed"]');
    await page.waitForFunction((n) => document.querySelector('[data-testid=tab-todo] .cp-tab-n')?.textContent === String(n), {}, open - 1);
    await clickButton(page, 'Fit score entered');
    await page.type('textarea[placeholder="One line. This becomes the activity entry."]', 'Budget confirmed');
    await page.type('[data-testid=todo-add-input]', 'Send NDA');
    await click(page, '[data-testid=todo-add]');
    await page.waitForFunction(() => [...document.querySelectorAll('input[placeholder="Name this to-do"]')].some((i) => i.value === 'Send NDA'));
    await page.waitForFunction((n) => document.querySelector('[data-testid=tab-todo] .cp-tab-n')?.textContent === String(n), {}, open);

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
    assert.match(await page.$eval('[data-testid=deal-value]', (el) => el.textContent), /60,000\.00/);
    assert.equal(await tabCount('products'), '1', 'the Products tab counts its line');
    await click(page, '[data-testid=tab-products]');
    // The quantity is edited in the table (CD-557).
    await page.waitForFunction(() => document.querySelector('[data-testid=deal-product] input[aria-label="Quantity of Website"]')?.value === '3');
    assert.match(await page.$eval('[data-testid=deal-products]', (el) => el.innerText), /Monthly \(4 cycles\)/);
    await click(page, '[data-testid=tab-todo]');
  });

  step('deletes the off-playbook to-do', async () => {
    await click(page, 'button[aria-label="Remove Send NDA"]');
    const gone = await eventually(async () => !(await api(page, '/crm/deal-tasks')).some((t) => t.label === 'Send NDA'));
    assert.ok(gone, 'to-do deleted');
  });

  step('holds the opportunity in its stage until its to-dos are done, then advances it', async () => {
    const [funnel] = await api(page, '/crm/funnels');
    const deal = await api(page, '/crm/deals/' + dealId);
    const stages = funnel.stages.filter((st) => !st.isWon).sort((a, b) => a.position - b.position);
    const current = stages.find((st) => st.id === deal.stageId);
    const next = stages[stages.indexOf(current) + 1];
    // The Locked line says what holds it (CD-536); a later stage on the stage bar is refused with the same.
    assert.match(await page.$eval('[data-testid=stage-locked]', (el) => el.textContent), new RegExp(`Locked: \\d+ to-dos? open in ${current.name}`));
    await waitForToastToClear(page);
    await click(page, `[data-testid=stage-bar] button[title="Move to ${next.name}"]`);
    const toast = await page.waitForSelector('.toast');
    assert.match(await toast.evaluate((el) => el.textContent), new RegExp(`Can't move forward: \\d+ to-dos? open in ${current.name}`));
    assert.equal((await api(page, '/crm/deals/' + dealId)).stageId, current.id, 'still in its stage');

    for (const item of current.checklistItems)
      await api(page, `/crm/deals/${dealId}/tasks/playbook`, { method: 'PUT', body: JSON.stringify({ stageId: current.id, checklistItemId: item.id, done: true }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=stage-owner-row]');
    assert.equal(await page.$('[data-testid=stage-locked]'), null, 'no Locked line once the to-dos are done');
    await click(page, `[data-testid=stage-bar] button[title="Move to ${next.name}"]`);
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).stageId === next.id), `moved to ${next.name}`);
  });

  step('the stage bar moves back a stage, and Undo puts it forward again', async () => {
    const [funnel] = await api(page, '/crm/funnels');
    const stages = funnel.stages.filter((st) => !st.isWon).sort((a, b) => a.position - b.position);
    const { stageId } = await api(page, '/crm/deals/' + dealId);
    const now = stages.find((st) => st.id === stageId);
    const back = stages[stages.indexOf(now) - 1];
    await waitForToastToClear(page);
    await click(page, `[data-testid=stage-bar] button[title="Move back to ${back.name}"]`);
    const toast = await page.waitForSelector('.toast');
    assert.match(await toast.evaluate((el) => el.textContent), new RegExp(`Moved to ${back.name}.*Undo`));
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).stageId === back.id), `moved back to ${back.name}`);
    await page.waitForSelector(`[data-testid=stage-bar] button[aria-current=step][title^="${back.name}"]`);
    await clickButton(page, 'Undo');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).stageId === now.id), `back in ${now.name} after Undo`);
    await page.waitForSelector(`[data-testid=stage-bar] button[aria-current=step][title^="${now.name}"]`);
  });

  step('archives a product that is on an opportunity: it leaves the list, the opportunity keeps it (CD-539)', async () => {
    await page.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
    await waitForToastToClear(page);
    // In opportunities counts the open opportunity that has it.
    await page.waitForSelector('[data-testid=product-row]');
    assert.equal(await page.$eval('[data-testid=product-open]', (el) => el.textContent), '1');
    await click(page, '[data-testid=product-row]');
    await page.waitForSelector('[data-testid=product-dialog]');
    // With an unsaved edit, archiving keeps the dialog open so the edit can still be saved.
    await page.type('[data-testid=product-description]', 'Old site');
    await click(page, '[data-testid=product-archive]');
    await click(page, '[data-testid=product-archive-confirm] [data-testid=gs-confirm]');
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Product archived.'));
    await page.waitForSelector('[data-testid=product-unarchive]');
    assert.equal(await page.$eval('[data-testid=product-description]', (el) => el.value), 'Old site');
    await click(page, '[data-testid=product-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=product-dialog]'));
    await page.waitForSelector('[data-testid=products-empty]');
    assert.equal((await api(page, '/crm/products'))[0].description, 'Old site');
    const [website] = await api(page, '/crm/products');
    assert.ok(website.archivedAt, 'archived, not deleted');
    assert.ok((await api(page, '/crm/deal-lines')).some((l) => l.dealId === dealId && l.productId === website.id), 'the opportunity keeps it');
  });

  step("the opportunity's product picker leaves out an archived product; the line that has it keeps it (CD-539)", async () => {
    const brochure = await api(page, '/crm/products', { method: 'POST', body: JSON.stringify({ name: 'Brochure', unitPrice: 300, vatRate: 20 }) });
    await page.goto(BASE_URL + '/deals/' + dealId, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=open-products]');
    const dialog = '[data-testid=deal-products-dialog]';
    await page.waitForSelector(`${dialog} [data-testid=deal-line]`);
    // The product names a line's picker offers (it opens and closes on its button).
    const optionsOf = async (i) => {
      const buttons = await page.$$(`${dialog} [data-testid=line-product]`);
      await buttons[i].click();
      await page.waitForSelector('.gs-menu [role=option]');
      const names = await page.$$eval('.gs-menu [role=option]', (els) => els.map((el) => el.textContent.trim()));
      await buttons[i].click();
      await page.waitForFunction(() => !document.querySelector('.gs-menu [role=option]'));
      return names;
    };
    // The line with the archived Website still shows it, and can be swapped for an active product.
    assert.deepEqual(await optionsOf(0), ['Brochure', 'Website']);
    // A new line starts on the first active product, and Website isn't offered.
    await click(page, '[data-testid=add-line]');
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} [data-testid=deal-line]`).length === 2, {}, dialog);
    const pickers = await page.$$eval(`${dialog} [data-testid=line-product]`, (els) => els.map((el) => el.textContent.trim()));
    assert.match(pickers[1], /Brochure/);
    assert.deepEqual(await optionsOf(1), ['Brochure']);
    // Leave without saving, then take Brochure out again so the next steps see only Website.
    await click(page, `${dialog} [data-testid=gs-close]`);
    await click(page, '[data-testid=deal-products-discard] [data-testid=gs-confirm]');
    await page.waitForFunction((sel) => !document.querySelector(sel), {}, dialog);
    await api(page, '/crm/products/' + brochure.id, { method: 'PATCH', body: JSON.stringify({ archived: true }) });
    await api(page, '/crm/products/' + brochure.id, { method: 'DELETE' });
    assert.equal((await api(page, '/crm/deal-lines')).filter((l) => l.dealId === dealId).length, 1, 'the opportunity still has its one line');
    await page.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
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
    // A failed Unarchive (the API answering 502) shows the red error toast, without the green tick.
    const fail502 = (req) => (req.method() === 'PATCH' && req.url().includes('/api/crm/products/') ? req.respond({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }) : req.continue());
    await page.setRequestInterception(true);
    page.on('request', fail502);
    await click(page, '[data-testid=product-unarchive]');
    const failed = await page.waitForSelector('.toast.error');
    assert.deepEqual(await failed.evaluate((el) => ({ text: el.textContent, role: el.getAttribute('role'), tick: !!el.querySelector('svg') })), { text: 'Not brought back: HTTP 502', role: 'alert', tick: false });
    page.off('request', fail502);
    await page.setRequestInterception(false);
    await page.waitForSelector('[data-testid=product-unarchive]');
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
