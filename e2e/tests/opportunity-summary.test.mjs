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

  step('from 1024 to 1400 px a To-do title has room and the tabs stay on one row (staging QA, 5 Dec)', async () => {
    // The side column kept 340 px at 1024 px: a late task's title got 25 px, one syllable per line,
    // and the seven tabs wrapped to three rows up to 1280 px.
    const me = (await api(page, '/profile')).userId;
    const { stageId } = await api(page, '/crm/deals/' + dealId);
    const task = await api(page, `/crm/deals/${dealId}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ stageId, label: 'TEST-374 Step A: confirm the site visit', blocksAdvance: false, channel: 'MT', dueDate: '2026-01-05', assigneeUserId: me }),
    });
    await page.reload({ waitUntil: 'networkidle0' });
    // 1180 is the widest one-column width, 1181 the narrowest with the side column.
    for (const width of [1024, 1100, 1180, 1181, 1280, 1400]) {
      await page.setViewport({ width, height: 900 });
      const row = await page.waitForSelector(`[data-lead-task="${task.id}"][data-overdue]`);
      const m = await row.evaluate((el) => {
        const tabs = document.querySelector('[role=tablist][aria-label=Opportunity]');
        const tab = tabs.querySelector('[role=tab]').getBoundingClientRect();
        const box = tabs.getBoundingClientRect();
        // The last tab can be scrolled into the bar, not cut off.
        const last = tabs.querySelector('[role=tab]:last-child');
        last.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const reach = last.getBoundingClientRect().right - tabs.getBoundingClientRect().right;
        tabs.scrollLeft = 0;
        // The glass layout clips overflow (.gs { overflow: clip }), so the page's scrollWidth never shows it:
        // measure the boxes against their column and the viewport instead.
        const main = document.querySelector('.op-main').getBoundingClientRect();
        return {
          title: el.querySelector('.op-todo-text').getBoundingClientRect().width,
          row: el.getBoundingClientRect().height,
          tabRows: Math.round((box.height - 6) / tab.height),
          reach,
          overColumn: box.right - main.right,
          scrolls: tabs.scrollWidth > tabs.clientWidth,
          overView: document.querySelector('.op-side').getBoundingClientRect().right - window.innerWidth,
        };
      });
      assert.ok(m.title >= 180, `${width}px: the title is ${Math.round(m.title)}px wide`);
      // At most two lines of title over the meta line (the bug's row was 177 px tall).
      assert.ok(m.row <= 90, `${width}px: the row is ${Math.round(m.row)}px tall`);
      assert.equal(m.tabRows, 1, `${width}px: the tabs take ${m.tabRows} rows`);
      assert.ok(m.overColumn <= 1, `${width}px: the tab bar ends ${Math.round(m.overColumn)}px past its column`);
      // Beside the side column the seven tabs (641 px) are wider than the column: the bar scrolls.
      if (width === 1181 || width === 1280) assert.ok(m.scrolls, `${width}px: the tab bar does not scroll`);
      assert.ok(m.reach <= 1, `${width}px: the last tab ends ${Math.round(m.reach)}px past the bar`);
      assert.ok(m.overView <= 0, `${width}px: the side column ends ${Math.round(m.overView)}px past the window`);
    }

    // Choosing a tab that is scrolled out of the bar brings it into the bar (the reviewer on #264).
    await page.setViewport({ width: 1181, height: 900 });
    await page.$eval('[data-testid=tab-activity]', (el) => el.click());
    await page.waitForFunction(() => {
      const bar = document.querySelector('[role=tablist][aria-label=Opportunity]').getBoundingClientRect();
      const on = document.querySelector('[role=tablist][aria-label=Opportunity] [aria-selected=true]');
      const r = on?.getBoundingClientRect();
      return on?.dataset.testid === 'tab-activity' && r.left >= bar.left - 1 && r.right <= bar.right + 1;
    }, { timeout: 5000 });
    await click(page, '[data-testid=tab-todo]');
    await page.setViewport({ width: 1400, height: 1100 });
  });

  step('Closing date is the glass calendar, reads dd.mm.yyyy, and Clear empties it', async () => {
    assert.equal(await page.$('input[type=date][aria-label="Closing date"]'), null, 'not the browser date field');
    // The typed glass date field (CD-568): empty, it shows its placeholder.
    assert.deepEqual(await page.$eval('[data-testid=deal-close-date-input]', (el) => [el.value, el.placeholder]), ['', 'Pick a date']);
    // No source yet: the placeholder, never the stored dash (Bugbot on #261).
    assert.match(await page.$eval('[data-testid=deal-source]', (el) => el.textContent), /Not set/);
    await setClosingDate(page, '2027-03-15');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).closeDate === '2027-03-15'), 'saved');
    await page.waitForFunction(() => document.querySelector('[data-testid=deal-close-date-input]')?.value === '15.03.2027');
    await click(page, '[data-testid=deal-close-date-open]');
    await click(page, '[data-testid=deal-close-date-clear]');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).closeDate === null), 'cleared');
  });

  step('Closing date is typed as dd.mm.yyyy too; emptying the field clears it (CD-568)', async () => {
    const input = '[data-testid=deal-close-date-input]';
    await page.click(input);
    await page.keyboard.type('20.4.2027');
    await page.keyboard.press('Enter');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).closeDate === '2027-04-20'), 'saved');
    assert.equal(await page.$eval(input, (el) => el.value), '20.04.2027');
    await page.click(input);
    await page.$eval(input, (el) => el.select());
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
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
