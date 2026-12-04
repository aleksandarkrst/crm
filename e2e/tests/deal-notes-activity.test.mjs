// The opportunity's Notes and Activity tabs (CD-558): Save note is off while the note is empty; a note
// is changed in place and deleted after a confirm; Activity is one timeline of the activity and the
// field changes, with who and when. Today's Review link (?tab=docs) opens the Documents tab.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, chooseOption, click, confirmGlass, createDealInUi, eventually, newUserWithWorkspace, setValue, steps, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

describe('notes and activity on an opportunity', () => {
  const browser = useBrowser();
  const step = steps(browser, 'deal-notes-activity');
  let page;
  let dealId;
  const notes = async () => (await api(page, `/crm/deals/${dealId}/activities`)).filter((a) => a.channel === 'NT');

  step('sets up an opportunity', async () => {
    page = await browser.person('nadia');
    await newUserWithWorkspace(page, { label: 'notes', name: 'Nadia Notes', workspace: 'Notes Co' });
    dealId = await createDealInUi(page, { company: 'Noted d.o.o.', contact: 'Nina Nikolić' });
    await waitForToastToClear(page);
  });

  step('Save note is off while the note is empty; a saved note shows who and when', async () => {
    await click(page, '[data-testid=tab-notes]');
    await page.waitForSelector('[data-testid=note-input]');
    assert.equal(await page.$eval('[data-testid=note-save]', (el) => el.disabled), true);
    await setValue(page, '[data-testid=note-input]', '   ');
    assert.equal(await page.$eval('[data-testid=note-save]', (el) => el.disabled), true, 'spaces only is still empty');
    await setValue(page, '[data-testid=note-input]', 'Call back on Monday');
    await click(page, '[data-testid=note-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=note]')?.innerText.includes('Call back on Monday'));
    assert.equal(await page.$eval('[data-testid=note-input]', (el) => el.value), '', 'the field is cleared');
    assert.match(await page.$eval('[data-testid=note]', (el) => el.innerText), /Nadia Notes/);
    assert.match(await page.$eval('[data-testid=tab-notes]', (el) => el.textContent), /1/);
  });

  step('Edit changes the note in place', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=note-edit]');
    await setValue(page, '[data-testid=note] textarea', 'Call back on Tuesday');
    await click(page, '[data-testid=note-save-edit]');
    await page.waitForFunction(() => document.querySelector('[data-testid=note]')?.innerText.includes('Call back on Tuesday') && !document.querySelector('[data-testid=note] textarea'));
    assert.ok(await eventually(async () => (await notes()).some((n) => n.detail === 'Call back on Tuesday')));
  });

  step('Delete asks first; cancelled it stays, confirmed it goes', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=note-delete]');
    assert.match(await confirmGlass(page, { ok: false }), /^Delete this note\?$/);
    assert.ok(await page.$('[data-testid=note]'), 'still there');
    await click(page, '[data-testid=note-delete]');
    await confirmGlass(page);
    await page.waitForFunction(() => !document.querySelector('[data-testid=note]'));
    assert.ok(await eventually(async () => (await notes()).length === 0));
  });

  step('Activity merges the field changes with the activity, with who and when', async () => {
    await waitForToastToClear(page);
    await chooseOption(page, '[data-testid=deal-source]', 'Referral');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).source === 'Referral'));
    await click(page, '[data-testid=tab-activity]');
    await page.waitForFunction(() => /Nadia Notes changed Source from empty to Referral/.test(document.querySelector('[data-testid=deal-activity]')?.innerText ?? ''), { timeout: 10_000 });
    const body = await page.$eval('[data-testid=deal-activity]', (el) => el.innerText);
    // The creation once: the timeline's own entry.
    assert.match(body, /Nadia Notes Opportunity created/);
    assert.doesNotMatch(body, /created the opportunity/);
  });

  step("Today's Review link (?tab=docs) opens the Documents tab", async () => {
    await page.goto(`${BASE_URL}/deals/${dealId}?tab=docs`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=panel-documents] [data-testid=deal-documents]');
    assert.equal(await page.$eval('[data-testid=tab-documents]', (el) => el.getAttribute('aria-selected')), 'true');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
