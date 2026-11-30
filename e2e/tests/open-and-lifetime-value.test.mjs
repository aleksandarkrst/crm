// Open and lifetime value (CD-380): the Pipeline summary counts and totals only open opportunities
// (neither Won nor Lost); a company's Open value is its open deals, its Lifetime value its Won deals.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, createReadyCompany, BASE_URL, newUserWithWorkspace, steps, useBrowser } from '../lib/harness.mjs';

describe('open and lifetime value', () => {
  const browser = useBrowser();
  const step = steps(browser, 'open-lifetime');
  let page;
  let company;

  step('one company with an open, a Won and a Lost opportunity', async () => {
    page = await browser.person('values');
    await newUserWithWorkspace(page, { label: 'values', name: 'Val Values', workspace: 'Values Co' });
    company = { id: await createReadyCompany(page, 'Simplicity Labs') };
    const funnel = (await api(page, '/crm/funnels'))[0];
    const deal = (title, amount) => api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title, funnelId: funnel.id, companyId: company.id, amount }) });
    await deal('Open one', 2500);
    const won = await deal('Won one', 1200);
    await api(page, `/crm/deals/${won.id}/move`, { method: 'POST', body: JSON.stringify({ stageId: funnel.stages.find((st) => st.isWon).id }) });
    const lost = await deal('Lost one', 900);
    await api(page, `/crm/deals/${lost.id}/lost`, { method: 'POST', body: JSON.stringify({ reason: 'Price' }) });
  });

  // No summary line since CD-535: a column's value counts its open (or Won) opportunities, never a Lost one.
  step("the Pipeline's column values leave the Lost opportunity out", async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await page.click('[data-testid=pipeline-pill-lost]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=pipeline-card]').length === 3);
    const values = await page.$$eval('[data-testid=pipeline-column-owner]', (els) => els.map((el) => el.querySelector('b')?.textContent ?? ''));
    assert.equal(values[0], '€2.5k', 'the first stage: the open one, not the lost one beside it');
    assert.equal(values.at(-1), '€1.2k', 'Won');
  });

  step('the company: Open value is the open deal, Lifetime value the Won one', async () => {
    await page.goto(`${BASE_URL}/companies/${company.id}`, { waitUntil: 'networkidle0' });
    // The KPI row (CD-534, 28 Nov boards): the figure is the card's big number.
    await page.waitForSelector('[data-testid=kpi-lifetime-value]');
    assert.equal(await page.$eval('[data-testid=kpi-open-value] .cp-kpi-value', (el) => el.textContent.trim()), '€2,500');
    assert.equal(await page.$eval('[data-testid=kpi-lifetime-value] .cp-kpi-value', (el) => el.textContent.trim()), '€1,200');

    await page.goto(`${BASE_URL}/companies`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => [...document.querySelectorAll('.cl-table th')].some((el) => el.textContent.trim() === 'Lifetime value'));
    const row = await page.evaluate(() => [...document.querySelectorAll('[data-testid=company-row]')].find((el) => el.innerText.includes('Simplicity Labs'))?.innerText ?? '');
    assert.match(row, /€2,500\s+€1,200/, row);
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
