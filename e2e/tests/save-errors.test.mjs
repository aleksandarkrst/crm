// A failed save (CD-19): the change that failed is named and reset to the saved value, and
// other edits still waiting to be saved are kept and saved instead of being thrown away.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, chooseOption, createDealInUi, eventually, newUserWithWorkspace, setValue, sleep, steps, useBrowser } from '../lib/harness.mjs';

describe('failed saves', () => {
  const browser = useBrowser();
  const step = steps(browser, 'save-errors');
  let page;
  let dealId;
  let failDealPatches = false;

  step('sets up an opportunity and makes saving the opportunity fail', async () => {
    page = await browser.person('fiona');
    await newUserWithWorkspace(page, { label: 'fiona', name: 'Fiona Fail', workspace: 'Failing Co' });
    dealId = await createDealInUi(page, { company: 'Sturdy d.o.o.', contact: 'Petar Petrović' });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (req.isInterceptResolutionHandled()) return;
      // Only the title's save fails, so another field's save (the Source) can go through.
      if (failDealPatches && req.method() === 'PATCH' && req.url().endsWith('/api/crm/deals/' + dealId) && (req.postData() ?? '').includes('"title"'))
        return void req.respond({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'Simulated failure' }) });
      void req.continue();
    });
    failDealPatches = true;
  });

  // The HQ was a company field on the old opportunity page; since CD-536 the page's Summary has the Source.
  step('a failed title save keeps the Source picked right after it', async () => {
    await page.waitForSelector('[data-testid=deal-title]');
    // The title is saved (and fails) while the Source edit is still waiting to be saved.
    await setValue(page, '[data-testid=deal-title]', 'Renamed but not saved');
    await sleep(500);
    await chooseOption(page, '[data-testid=deal-source]', 'Referral');

    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Not saved'));
    const toast = await page.$eval('.toast', (el) => el.textContent);

    // The Source reached the database, and the screen still shows it after the reload.
    const saved = await eventually(async () => (await api(page, '/crm/deals/' + dealId)).source === 'Referral');
    assert.ok(saved, 'Source saved');
    await sleep(1_000); // let the reload after the failure land
    assert.match(await page.$eval('[data-testid=deal-source]', (el) => el.textContent), /Referral/);

    // The failed title is back to what the database has, so the screen doesn't claim it was saved.
    const title = await page.$eval('[data-testid=deal-title]', (el) => el.value);
    assert.equal(title, (await api(page, '/crm/deals/' + dealId)).title);
    assert.notEqual(title, 'Renamed but not saved');

    // The message names the change that failed, why, and that it was reset.
    assert.match(toast, /Not saved: the opportunity title/);
    assert.match(toast, /Simulated failure/);
    assert.match(toast, /reset to the saved value/);
  });

  step('edits made after the failure are saved normally', async () => {
    failDealPatches = false;
    await setValue(page, '[data-testid=deal-title]', 'Renamed for real');
    const saved = await eventually(async () => (await api(page, '/crm/deals/' + dealId)).title === 'Renamed for real');
    assert.ok(saved, 'title saved once the API accepts it');
    assert.equal(await page.$eval('[data-testid=deal-title]', (el) => el.value), 'Renamed for real');
  });

  it('throws no uncaught errors in the pages', () => {
    assert.deepEqual(browser.errors, []);
  });
});
