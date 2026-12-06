// Lost deals (CD-60): mark a deal lost with a reason, it leaves the pipeline board (and shows
// again with the Lost pill, CD-535), the timeline says why, and it can be reopened.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, createReadyCompany, BASE_URL, chooseOption, click, clickButton, createDealInUi, eventually, newUserWithWorkspace, steps, text, useBrowser } from '../lib/harness.mjs';

const boardCards = (page) => page.$$eval('[data-testid=pipeline-card]', (els) => els.map((el) => ({ text: el.innerText, lost: el.hasAttribute('data-lost') })));

describe('lost opportunities', () => {
  const browser = useBrowser();
  const step = steps(browser, 'lost-deals');
  let page;
  let dealId;

  step('sets up a workspace with two opportunities', async () => {
    page = await browser.person('lou');
    await newUserWithWorkspace(page, { label: 'lost', name: 'Lou Tester', workspace: 'Lost Co' });
    dealId = await createDealInUi(page, { company: 'Gone Away d.o.o.', contact: 'Gina Gone' });
    // The second deal through the API (the New deal dialog offers existing companies first).
    const funnels = await api(page, '/crm/funnels');
    const company = { id: await createReadyCompany(page, 'Keeper Ltd') };
    await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Keeper Ltd', funnelId: funnels[0].id, companyId: company.id }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=mark-lost]');
  });

  step('marks the opportunity as lost with a reason and a note', async () => {
    await page.click('[data-testid=mark-lost]');
    await page.waitForSelector('[data-testid=mark-lost-dialog]');
    // The reason is required (CD-536: the glass dialog, a red * on Reason).
    await click(page, '[data-testid=lost-save]');
    await page.waitForFunction(() => document.body.innerText.includes('Pick the reason the opportunity was lost.'));
    await chooseOption(page, '[data-testid=lost-reason]', 'Chose a competitor');
    await page.type('[data-testid=lost-note]', 'Picked a bigger agency');
    await click(page, '[data-testid=lost-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=mark-lost-dialog]'));
    // The toast offers Undo.
    const toast = await page.waitForSelector('.toast');
    assert.match(await toast.evaluate((el) => el.textContent), /Marked as lost\.\s*Undo/);

    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.outcome === 'lost' && d;
    });
    assert.ok(deal, 'the opportunity is lost in the API');
    assert.equal(deal.lostReason, 'Chose a competitor');
    assert.equal(deal.lostNote, 'Picked a bigger agency');
  });

  step('the opportunity shows its lost state and the reason is on the timeline', async () => {
    await page.waitForSelector('[data-testid=lost-state]');
    const state = await page.$eval('[data-testid=lost-state]', (el) => el.innerText);
    assert.match(state, /Lost today/);
    assert.match(state, /Chose a competitor: Picked a bigger agency/);
    await click(page, '[data-testid=tab-activity]');
    await page.waitForFunction(() => document.body.innerText.includes('Marked as lost: Chose a competitor'));
    assert.equal(await page.$('[data-testid=mark-lost]'), null, 'no "Lost" button on a lost opportunity');
    // Still there after a reload.
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=lost-state]');
  });

  step('the pipeline board hides it by default', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('Keeper Ltd'));
    const cards = await boardCards(page);
    assert.ok(!cards.some((c) => c.text.includes('Gone Away')), 'lost opportunity hidden');
    // The Open, Won and Lost pills (CD-535): Lost is off by default.
    assert.equal(await page.$eval('[data-testid=pipeline-pill-lost]', (el) => el.getAttribute('aria-pressed')), 'false');
    assert.doesNotMatch(await text(page), /lost hidden/);
  });

  step('shows it when the Lost pill is on, marked as lost', async () => {
    await click(page, '[data-testid=pipeline-pill-lost]');
    await page.waitForFunction(() => document.body.innerText.includes('Gone Away'));
    const lost = (await boardCards(page)).find((c) => c.text.includes('Gone Away'));
    assert.ok(lost.lost, 'the card is marked as lost');
    assert.match(lost.text, /Lost: Chose a competitor/);
    // A lost card can't be dragged: the normal pointer, not the grab cursor (CD-568).
    const lostCard = await page.$$eval('[data-testid=pipeline-card][data-lost]', (els) => els.map((el) => [el.getAttribute('draggable'), getComputedStyle(el).cursor]));
    assert.ok(lostCard.length > 0 && lostCard.every(([draggable, cursor]) => draggable === 'false' && cursor === 'pointer'), JSON.stringify(lostCard));
    assert.ok((await boardCards(page)).some((c) => c.text.includes('Keeper Ltd')), 'open opportunities still shown');

    // Lost only: Open and Won off.
    await click(page, '[data-testid=pipeline-pill-open]');
    await click(page, '[data-testid=pipeline-pill-won]');
    await page.waitForFunction(() => !document.body.innerText.includes('Keeper Ltd'));
    assert.ok((await boardCards(page)).some((c) => c.text.includes('Gone Away')));
  });

  step('reopens the opportunity', async () => {
    await page.goto(BASE_URL + '/deals/' + dealId, { waitUntil: 'networkidle0' });
    await clickButton(page, 'Reopen');
    await page.waitForSelector('[data-testid=mark-lost]');
    const deal = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.outcome === 'open' && d;
    });
    assert.ok(deal, 'the opportunity is open again in the API');
    assert.equal(deal.lostReason, null);
    await click(page, '[data-testid=tab-activity]');
    await page.waitForFunction(() => document.body.innerText.includes('Reopened'));

    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    // The pills are remembered (Lost only); with Open on again it is an open card.
    await click(page, '[data-testid=pipeline-pill-open]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=pipeline-card]')].some((el) => el.innerText.includes('Gone Away') && !el.hasAttribute('data-lost')));
    const history = await api(page, '/crm/deal-stage-history?dealId=' + dealId);
    assert.deepEqual(
      history.map((h) => h.kind),
      ['created', 'lost', 'reopened'],
    );
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
