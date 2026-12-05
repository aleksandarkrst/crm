// Pipeline views (CD-274, the glass redesign CD-535): the Kanban / Table switch, one funnel at a time
// (the Pipeline chip), Salesperson and Closing date pinned, the Open / Won / Lost pills, the flat
// table sorted by value, the remembered view and filters, a move back with Undo, and the pencil.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, click, createReadyCompany, BASE_URL, eventually, newUserWithWorkspace, steps, text, useBrowser } from '../lib/harness.mjs';
import { addFilter, chips, chipText, clearFilters, closePopover, setRange, typeText } from '../lib/filters.mjs';

const tableRows = (page) => page.$$eval('[data-testid=pipeline-table-row]', (els) => els.map((el) => ({ text: el.innerText, lost: el.hasAttribute('data-lost') })));
const names = async (page) => (await tableRows(page)).map((r) => r.text.split('\n')[0]);
const pill = (page, key) => page.$eval(`[data-testid=pipeline-pill-${key}]`, (el) => el.getAttribute('aria-pressed'));
const rowCount = (page, n) => page.waitForFunction((n) => document.querySelectorAll('[data-testid=pipeline-table-row]').length === n, {}, n);

/** Drags a card (by its text) onto a column (by its stage name), as the browser would. */
const drag = (page, cardText, stage) =>
  page.evaluate(
    (cardText, stage) => {
      const card = [...document.querySelectorAll('[data-testid=pipeline-card]')].find((el) => el.innerText.includes(cardText));
      const col = [...document.querySelectorAll('[data-testid=pipeline-column]')].find((el) => el.getAttribute('aria-label') === stage);
      if (!card || !col) return `card found: ${!!card}, column found: ${!!col}`;
      const dt = new DataTransfer();
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      card.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
      return 'ok';
    },
    cardText,
    stage,
  );
const columnOf = (page, cardText) => page.evaluate((t) => [...document.querySelectorAll('[data-testid=pipeline-column]')].find((c) => c.innerText.includes(t))?.getAttribute('aria-label') ?? null, cardText);

describe('pipeline views', () => {
  const browser = useBrowser();
  const step = steps(browser, 'pipeline-views');
  let page;
  let funnel;
  let beta;

  step('sets up a workspace with opportunities in two stages, one of them lost', async () => {
    page = await browser.person('vic');
    await newUserWithWorkspace(page, { label: 'views', name: 'Vic Viewer', workspace: 'Views Co' });
    [funnel] = await api(page, '/crm/funnels');
    const deal = async (name, stageIdx) => {
      const company = { id: await createReadyCompany(page, name) };
      const d = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: name + ' rollout', funnelId: funnel.id, companyId: company.id }) });
      if (stageIdx) await api(page, `/crm/deals/${d.id}/move`, { method: 'POST', body: JSON.stringify({ stageId: funnel.stages[stageIdx].id }) });
      return d;
    };
    await deal('Alpha Ltd', 0);
    beta = await deal('Beta Ltd', 1);
    const gone = await deal('Gamma Ltd', 0);
    await api(page, `/crm/deals/${gone.id}/lost`, { method: 'POST', body: JSON.stringify({ reason: 'No budget' }) });
  });

  step('starts on the board: Pipeline, Salesperson and Closing date chips, Open and Won on, no summary line', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=pipeline-view-board][aria-pressed=true]');
    assert.equal(await page.$('[data-testid=pipeline-table]'), null);
    assert.deepEqual(await chips(page), ['pipeline', 'owner', 'close']);
    assert.equal(await chipText(page, 'pipeline'), `Pipeline ${funnel.label}`);
    assert.equal(await chipText(page, 'owner'), 'Salesperson Me');
    assert.deepEqual([await pill(page, 'open'), await pill(page, 'won'), await pill(page, 'lost')], ['true', 'true', 'false']);
    assert.equal(await page.$eval('[data-testid=pipeline-new]', (el) => el.textContent.trim()), 'New opportunity');
    // No summary line and no count (Aleksandar, CD-538).
    assert.doesNotMatch(await text(page), /open opportunit/);
    // One column per stage; the lost one is not on the board; an empty column says so.
    assert.equal((await page.$$('[data-testid=pipeline-column]')).length, funnel.stages.length);
    assert.equal(await columnOf(page, 'Alpha Ltd rollout'), funnel.stages[0].name);
    assert.equal(await columnOf(page, 'Beta Ltd rollout'), funnel.stages[1].name);
    assert.equal(await columnOf(page, 'Gamma Ltd'), null);
    assert.match(await text(page), /Nothing in this stage/);
  });

  step('a move back says "Moved to [stage]." and its Undo puts it back', async () => {
    assert.equal(await drag(page, 'Beta Ltd rollout', funnel.stages[0].name), 'ok');
    await page.waitForFunction((t) => document.querySelector('.toast')?.innerText.includes(t), {}, `Moved to ${funnel.stages[0].name}.`);
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + beta.id)).stageId === funnel.stages[0].id), 'moved back');
    await page.click('[data-testid=toast-action]');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + beta.id)).stageId === funnel.stages[1].id), 'Undo moved it forward again');
    await page.waitForFunction((stage) => [...document.querySelectorAll('[data-testid=pipeline-column]')].find((c) => c.innerText.includes('Beta Ltd rollout'))?.getAttribute('aria-label') === stage, {}, funnel.stages[1].name);
  });

  step('a forward drag the gate refuses says why, and the card stays in its column', async () => {
    // This workspace has the to-do gate off (newUserWithWorkspace); switch it on for the first stage,
    // whose playbook to-dos Alpha hasn't done.
    const first = funnel.stages[0];
    await api(page, `/crm/funnels/${funnel.id}/stages/${first.id}`, { method: 'PATCH', body: JSON.stringify({ gateTodos: true }) });
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=pipeline-card]');
    assert.equal(await drag(page, 'Alpha Ltd rollout', funnel.stages[1].name), 'ok');
    await page.waitForFunction((t) => document.querySelector('.toast')?.innerText.includes(t), {}, `Can't move Alpha Ltd rollout to ${funnel.stages[1].name}: `);
    assert.match(await page.$eval('.toast', (el) => el.innerText), new RegExp(`to-dos? open in ${first.name}`));
    assert.equal(await columnOf(page, 'Alpha Ltd rollout'), first.name, 'the card stays where it was');
    const alpha = (await api(page, '/crm/deals')).find((r) => r.deal.title === 'Alpha Ltd rollout').deal;
    assert.equal(alpha.stageId, first.id, 'not moved in the API');
    await api(page, `/crm/funnels/${funnel.id}/stages/${first.id}`, { method: 'PATCH', body: JSON.stringify({ gateTodos: false }) });
  });

  step('a drop on Won with no value asks first, and Cancel leaves the opportunity where it was', async () => {
    // An opportunity worth €0 in the stage before Won (a forward move can't skip a stage).
    const wonIdx = funnel.stages.findIndex((st) => st.isWon);
    const company = await createReadyCompany(page, 'Delta Ltd');
    const delta = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Delta Ltd zero', funnelId: funnel.id, companyId: company }) });
    for (let i = 1; i < wonIdx; i++) await api(page, `/crm/deals/${delta.id}/move`, { method: 'POST', body: JSON.stringify({ stageId: funnel.stages[i].id }) });
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('Delta Ltd zero'));
    assert.equal(await drag(page, 'Delta Ltd zero', funnel.stages[wonIdx].name), 'ok');
    const sheet = await page.waitForSelector('[data-testid=pipeline-won-zero]');
    assert.match(await sheet.evaluate((el) => el.innerText), /Mark Delta Ltd zero as won\?/);
    await click(page, '[data-testid=pipeline-won-zero] .gs-sheet-actions .gs-btn:not(.primary)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=pipeline-won-zero]'));
    assert.equal(await columnOf(page, 'Delta Ltd zero'), funnel.stages[wonIdx - 1].name, 'still in the stage before Won');
    const after = await api(page, '/crm/deals/' + delta.id);
    assert.equal(after.stageId, funnel.stages[wonIdx - 1].id);
    assert.notEqual(after.outcome, 'won');
    // Gone again, so the table below has its two opportunities.
    await api(page, '/crm/deals/' + delta.id, { method: 'DELETE' });
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=pipeline-card]');
  });

  step('the table is flat, by value then name, sorts by a header both ways, and a row opens the opportunity', async () => {
    await page.click('[data-testid=pipeline-view-table]');
    await page.waitForSelector('[data-testid=pipeline-table]');
    // No value on either: the name decides.
    assert.deepEqual(await names(page), ['Alpha Ltd rollout', 'Beta Ltd rollout']);
    const sortBy = async (label) => {
      const buttons = await page.$$('[data-testid=pipeline-table] th button');
      const labels = await Promise.all(buttons.map((b) => b.evaluate((el) => el.textContent)));
      await buttons[labels.findIndex((t) => t.startsWith(label))].click();
    };
    await sortBy('Stage');
    assert.deepEqual(await names(page), ['Alpha Ltd rollout', 'Beta Ltd rollout']);
    await sortBy('Stage');
    assert.deepEqual(await names(page), ['Beta Ltd rollout', 'Alpha Ltd rollout']);
    const rows = await tableRows(page);
    assert.equal(rows.length, 2, 'the lost opportunity is hidden like on the board');
    assert.match(rows[0].text, /Vic Viewer/, 'owner column');
    assert.match(rows[0].text, /Not required|Not requested/, 'approval column');
    await page.click('[data-testid=pipeline-table-row]');
    await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
  });

  step('remembers the table after a reload', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=pipeline-table]');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=pipeline-view-table][aria-pressed=true]');
  });

  step('the Lost pill adds the lost one; Open off leaves only it', async () => {
    await page.click('[data-testid=pipeline-pill-lost]');
    await rowCount(page, 3);
    const lost = (await tableRows(page)).find((r) => r.text.includes('Gamma Ltd'));
    assert.ok(lost.lost);
    assert.match(lost.text, /Lost/);
    await page.click('[data-testid=pipeline-pill-open]');
    await rowCount(page, 1);
    await page.click('[data-testid=pipeline-pill-open]');
    await page.click('[data-testid=pipeline-pill-lost]');
    await rowCount(page, 2);
  });

  step('an added text filter narrows the table, and the filters stay after a reload and on the board', async () => {
    await addFilter(page, 'title');
    await typeText(page, 'title', 'beta');
    await closePopover(page);
    assert.equal(await chipText(page, 'title'), 'Opportunity name contains “beta”');
    await rowCount(page, 1);
    assert.match((await tableRows(page))[0].text, /Beta Ltd/);
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=pipeline-table-row]');
    assert.deepEqual(await chips(page), ['pipeline', 'owner', 'close', 'title']);
    assert.equal((await tableRows(page)).length, 1);
    await page.click('[data-testid=pipeline-view-board]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=pipeline-card]').length === 1);
    await page.click('[data-testid=pipeline-view-table]');
  });

  step('shows the no-results card, and Clear filters keeps the funnel and the pills', async () => {
    await addFilter(page, 'value');
    await setRange(page, 'value', { min: '1' });
    await closePopover(page);
    await page.waitForSelector('[data-testid=pipeline-no-match]');
    assert.match(await page.$eval('[data-testid=pipeline-no-match]', (el) => el.innerText), /No opportunities match these filters/);
    await clearFilters(page);
    assert.deepEqual(await chips(page), ['pipeline', 'owner', 'close']);
    assert.equal(await chipText(page, 'pipeline'), `Pipeline ${funnel.label}`);
    assert.equal(await chipText(page, 'owner'), 'Salesperson Any');
    assert.deepEqual([await pill(page, 'open'), await pill(page, 'won'), await pill(page, 'lost')], ['true', 'true', 'false']);
    await rowCount(page, 2);
  });

  step('the pencil opens the funnels in Settings → CRM', async () => {
    await page.click('[data-testid=pipeline-edit-funnel]');
    // The old funnel builder link lands on Settings → CRM, which starts with the funnels (CD-524).
    await page.waitForFunction(() => location.pathname === '/settings/crm');
    await page.waitForSelector('[data-testid=funnel-builder] [data-testid=funnel-choice]');
  });
});
