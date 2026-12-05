// Overdue tasks and the Today badge (CD-67), editing a task (CD-27), every channel in the task
// dialog (CD-28), the workspace currency and fiscal year (CD-73), and "1 lead" (CD-74).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, click, clickButton, createReadyCompany, pickGlassDate, eventually, newUserWithWorkspace, setValue, steps, text, useBrowser, waitForToastToClear, createNew } from '../lib/harness.mjs';
import { closePopover, pickOption as pickFilterOption } from '../lib/filters.mjs';

/** An ISO date `days` from today in a time zone (new workspaces use Europe/Belgrade). */
function isoDay(days, tz = 'Europe/Belgrade') {
  const d = new Date(Date.now() + days * 86_400_000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

describe('tasks: overdue, editing and channels', () => {
  const browser = useBrowser();
  const step = steps(browser, 'tasks');
  let page;
  let deal;
  let task;

  step('sets up an opportunity with a task that was due three days ago', async () => {
    page = await browser.person('tara');
    await newUserWithWorkspace(page, { label: 'tasks', name: 'Tara Tester', workspace: 'Tasks Co' });
    const funnels = await api(page, '/crm/funnels');
    const smb = funnels.find((f) => f.key === 'smb');
    deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Overdue Ltd', funnelId: smb.id, companyId: await createReadyCompany(page, 'Overdue Ltd') }) });
    // Today and its badge show your own tasks by default (CD-366, CD-478), so the task is Tara's.
    const me = (await api(page, '/profile')).userId;
    task = await api(page, `/crm/deals/${deal.id}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ stageId: smb.stages[0].id, label: 'Chase the signed NDA', blocksAdvance: false, channel: 'EM', dueDate: isoDay(-3), assigneeUserId: me }),
    });
  });

  step('Today shows it under Late, 3 days late, and the sidebar counts it', async () => {
    await page.goto(BASE_URL + '/today', { waitUntil: 'networkidle0' });
    const overdue = await page.waitForSelector('[data-group="Late"]');
    assert.match(await overdue.evaluate((el) => el.innerText), /Chase the signed NDA[\s\S]*3 days late/);
    const badge = await page.waitForSelector('[data-testid="nav-badge"]');
    assert.equal(await badge.evaluate((el) => el.textContent.trim()), '1');
    const todayGroup = await page.$eval('[data-group="Today"]', (el) => el.innerText);
    assert.ok(!todayGroup.includes('Chase the signed NDA'), 'not also under Today');
  });

  step('the opportunity screen highlights the overdue task', async () => {
    await page.goto(BASE_URL + '/deals/' + deal.id, { waitUntil: 'networkidle0' });
    await page.waitForSelector(`[data-lead-task="${task.id}"][data-overdue]`);
    assert.match(await page.$eval(`[data-lead-task="${task.id}"]`, (el) => el.innerText), /\d+ days? late/);
  });

  step('the task dialog offers all seven channels, Call and Note included', async () => {
    await page.goto(BASE_URL + '/today', { waitUntil: 'networkidle0' });
    await waitForToastToClear(page).catch(() => {});
    await createNew(page, 'task');
    await page.waitForSelector('input[placeholder="e.g. Send revised scope to procurement"]');
    // The glass dialog (CD-536): the Channel dropdown lists them.
    await click(page, '[data-testid=task-channel]');
    await page.waitForSelector('.gs-menu [role=option]');
    const labels = await page.$$eval('.gs-menu [role=option]', (els) => els.map((o) => o.textContent.trim()));
    assert.deepEqual(labels, ['Research task', 'Email', 'LinkedIn message', 'WhatsApp message', 'Meeting', 'Call', 'Note']);
    await page.keyboard.press('Escape');
    await clickButton(page, 'Cancel');
  });

  step("edits the task's title and due date, and they survive a reload", async () => {
    // Today only ticks and adds (CD-532); a task is edited on its opportunity.
    await page.goto(BASE_URL + '/deals/' + deal.id, { waitUntil: 'networkidle0' });
    const row = await page.waitForSelector(`[data-lead-task="${task.id}"]`);
    await (await row.$('button[title="Edit this task"]')).click();
    await page.waitForSelector('::-p-text(Edit task)');
    const titleInput = 'input[placeholder="e.g. Send revised scope to procurement"]';
    await setValue(page, titleInput, 'Chase the countersigned NDA');
    // The dialog's due date: the glass calendar (CD-536).
    await pickGlassDate(page, 'task-due', isoDay(5));
    await clickButton(page, 'Save task');
    const saved = await eventually(async () => {
      const t = (await api(page, '/crm/deal-tasks')).find((x) => x.id === task.id);
      return t?.label === 'Chase the countersigned NDA' && t.dueDate === isoDay(5) && t;
    });
    assert.ok(saved, 'title and due date saved');
    // Due in five days: under Today with its weekday, no longer late (CD-532).
    await page.goto(BASE_URL + '/today', { waitUntil: 'networkidle0' });
    const next = await page.waitForSelector('[data-group="Today"]');
    assert.match(await next.evaluate((el) => el.innerText), /Chase the countersigned NDA/);
    assert.equal(await page.$('[data-group="Late"]'), null, 'nothing late any more');
    assert.equal(await page.$('[data-testid="nav-badge"]'), null, 'no overdue badge any more');
  });

  // Today has no "N to-dos left" line or "N to-dos in view" count any more (Aleksandar, CD-538 local check).
  step('ticking it on Today strikes it through, can be undone, and stays after a reload (CD-532)', async () => {
    const box = `[role=checkbox][aria-label="Chase the countersigned NDA"]`;
    assert.equal(await page.$('[data-testid=today-summary]'), null);
    assert.equal(await page.$('[data-testid=today-count]'), null);
    await waitForToastToClear(page).catch(() => {});
    await page.click(box);
    await page.waitForSelector(`${box}[aria-checked=true]`);
    await page.click('[data-testid=toast-action]');
    await page.waitForSelector(`${box}[aria-checked=false]`);
    await page.click(box);
    await eventually(async () => (await api(page, '/crm/deal-tasks')).find((x) => x.id === task.id)?.done);
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector(`${box}[aria-checked=true]`);
    assert.match(await page.$eval('[data-group="Today"]', (el) => el.innerText), /Chase the countersigned NDA[\s\S]*Done/);
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});

describe('workspace currency, fiscal year and counters', () => {
  const browser = useBrowser();
  const step = steps(browser, 'workspace-money');
  let page;
  let smb;
  let companyId;

  step('a workspace in USD with one opportunity', async () => {
    page = await browser.person('uma');
    await newUserWithWorkspace(page, { label: 'usd', name: 'Uma Tester', workspace: 'Dollar Co' });
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ currency: 'USD', fiscalYearStartMonth: 4 }) });
    smb = (await api(page, '/crm/funnels')).find((f) => f.key === 'smb');
    companyId = await createReadyCompany(page, 'Yankee Doodle Inc');
    const deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Yankee Doodle', funnelId: smb.id, amount: 12000, companyId }) });
    assert.equal(deal.currency, 'USD');
  });

  step('the Pipeline shows the opportunity and its column in dollars', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=pipeline-card]')].some((el) => el.innerText.includes('$12,000')));
    assert.ok(await page.$$eval('[data-testid=pipeline-column-owner]', (els) => els.some((el) => el.innerText.includes('$12k'))), 'the column value');
    assert.ok(!(await text(page)).includes('€'), 'no euro sign anywhere on the board');
  });

  step('Overview shows dollar totals', async () => {
    await page.goto(BASE_URL + '/overview', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('$12k'));
  });

  step("the Closing date chip's This quarter is a fiscal one", async () => {
    // A fiscal year from February: its quarters (Feb–Apr, May–Jul, Aug–Oct, Nov–Jan) aren't calendar ones.
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ fiscalYearStartMonth: 2 }) });
    const [y, m] = isoDay(0).split('-').map(Number);
    const q = m - 1 - ((((m - 1 - 1) % 12) + 12) % 3); // first month (0-based) of this fiscal quarter
    const iso = (t) => new Date(t).toISOString().slice(0, 10);
    const lastDay = iso(Date.UTC(y, q + 3, 0)); // in this fiscal quarter
    const dayBefore = iso(Date.UTC(y, q, 0)); // the last day of the previous one
    for (const [title, closeDate] of [
      ['Fiscal in', lastDay],
      ['Fiscal out', dayBefore],
    ])
      await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title, funnelId: smb.id, closeDate, companyId }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await pickFilterOption(page, 'close', 'quarter');
    await closePopover(page);
    // The open opportunities in view: the Open pipeline card's line (no count line next to the filters since CD-538).
    await page.waitForFunction(() => /(^|\D)1 open opportunity in the current filter/.test(document.querySelector('[data-testid=overview]')?.innerText ?? ''));
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
