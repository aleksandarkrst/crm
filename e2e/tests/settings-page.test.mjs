// Workspace settings page (CD-280, rebuilt in CD-524): its own area with six pages in a sidebar
// (no module sidebar), each page on its own URL, old section links landing on the page that has
// them now, and on a narrow window the nav sits above the content.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, confirmGlass, eventually, fillField, newUserWithWorkspace, setValue, steps, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

const POP = '[data-testid=module-switcher-pop]';

describe('settings page', () => {
  const browser = useBrowser();
  const step = steps(browser, 'settings-page');
  let page;

  const navItems = () => page.$$eval('[data-testid=settings-nav] .gs-nav-row', (els) => els.map((el) => [el.dataset.section, el.querySelector('.label').textContent]));
  const active = () => page.$$eval('[data-testid=settings-nav] .gs-nav-row[aria-current=page]', (els) => els.map((el) => el.dataset.section));

  step('sets up a workspace', async () => {
    page = await browser.person('stella');
    await newUserWithWorkspace(page, { label: 'settingspage', name: 'Stella Settings', workspace: 'Settings Co' });
  });

  step('from Employees, the switcher (Ctrl+J in the glass shell, CD-590) opens Workspace settings: six pages, no module sidebar (TC 1)', async () => {
    await page.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=employees-sidebar] .gs-nav-row');
    await page.click('h1');
    await page.keyboard.down('Control');
    await page.keyboard.press('j');
    await page.keyboard.up('Control');
    await click(page, `${POP} [data-module=settings]`);
    await page.waitForFunction(() => location.pathname === '/settings/general');
    await page.waitForSelector('[data-testid=settings-nav] .gs-nav-row');
    assert.deepEqual(await navItems(), [
      ['general', 'General'],
      ['crm', 'CRM'],
      ['projects', 'Projects'],
      ['employees', 'Employees'],
      ['timesheet', 'Timesheet'],
      ['timeoff', 'Time off'],
    ]);
    assert.deepEqual(await active(), ['general']);
    assert.equal(await page.$eval('.gs-topbar h1', (el) => el.textContent), 'General');
    assert.equal(await page.$('.app-sidebar'), null, 'no module sidebar on settings pages');
  });

  step('each page has its own URL, kept on reload; old section links land on their page (TC 2)', async () => {
    await click(page, '[data-testid=settings-nav] [data-section=projects]');
    await page.waitForFunction(() => location.pathname === '/settings/projects');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=project-type]');
    assert.deepEqual(await active(), ['projects']);
    assert.equal(await page.$eval('.gs-topbar h1', (el) => el.textContent), 'Projects');
    for (const [old, now] of [
      ['project-types', 'projects'],
      ['funnel', 'crm'],
      ['holidays', 'timeoff'],
      ['org-levels', 'employees'],
      ['approvals', 'timesheet'],
      ['workspace', 'general'],
    ]) {
      await page.goto(`${BASE_URL}/settings/${old}`, { waitUntil: 'networkidle0' });
      await page.waitForFunction((now) => location.pathname === `/settings/${now}`, {}, now);
    }
  });

  step('moving a stage up in the project type editor reorders the stages at once (TC 3)', async () => {
    // The stage preview is gone (CD-524): the editor's stage list itself shows the new order.
    await page.goto(BASE_URL + '/settings/projects', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=project-type] [data-testid=project-type-menu]');
    await click(page, '[data-testid=project-type-edit]');
    await page.waitForSelector('[data-testid=project-type-card] [data-testid=project-stage]');
    const names = () => page.$$eval('[data-testid=project-type-card] [data-testid=project-stage] input', (els) => els.map((el) => el.value).join());
    const before = (await names()).split(',');
    const rows = await page.$$('[data-testid=project-type-card] [data-testid=project-stage]');
    await (await rows[1].$('button[aria-label="Move up"]')).click();
    await page.waitForFunction((want) => [...document.querySelectorAll('[data-testid=project-type-card] [data-testid=project-stage] input')].map((el) => el.value).join() === want, {}, [before[1], before[0], ...before.slice(2)].join());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=project-type-card]'));
  });

  /** Opens a request type's row ⋯ and picks an item by its test id. */
  const rowMenu = async (name, item) => {
    await click(page, `[data-testid=request-type-row][data-name="${name}"] [data-testid=request-type-menu]`);
    await click(page, `.gs-menu [data-testid=${item}]`);
  };
  const typeRows = () => page.$$eval('[data-testid=request-type-row]', (els) => els.map((el) => [el.dataset.name, el.dataset.kind]));

  step('Time off: three sections and one request types table in New request order (CD-582)', async () => {
    await page.goto(BASE_URL + '/settings/timeoff', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=request-type-row]');
    assert.deepEqual(await page.$$eval('[data-testid=settings-content] .gs-section h2', (els) => els.map((el) => el.textContent)), ['Time off policies', 'Vacation documentation', 'Holidays']);
    // Aleksandar's names (8 Dec): New policy, and the type's kind is its "Request type".
    assert.equal(await page.$eval('[data-testid=request-type-new]', (el) => el.textContent), 'New policy');
    assert.deepEqual(await page.$$eval('[data-testid=request-types] th', (els) => els.map((el) => el.textContent)), ['Name', 'Request type', 'Days', 'Yearly limit', '']);
    const rows = await typeRows();
    assert.deepEqual(rows.slice(0, 2), [
      ['Vacation', 'vacation'],
      ['Sick leave', 'sick'],
    ]);
    const kinds = rows.map(([, k]) => k);
    assert.deepEqual(kinds, [...kinds].sort((a, b) => ['vacation', 'sick', 'paid', 'unpaid'].indexOf(a) - ['vacation', 'sick', 'paid', 'unpaid'].indexOf(b)), 'paid types before unpaid ones');
    assert.deepEqual(rows.find(([, k]) => k === 'unpaid'), ['Unpaid leave', 'unpaid'], 'Unpaid leave first of the unpaid types');
    assert.match(await page.$eval('[data-testid=request-type-row][data-name="Vacation"]', (el) => el.textContent), /From the vacation policy/);
    assert.match(await page.$eval('[data-testid=request-type-row][data-name="Marriage"]', (el) => el.textContent), /Paid time off5Counts toward it/);
    // The sick leave types list and the separate reason tables are gone; no middle dot on the page.
    assert.equal(await page.$('[data-testid=sick-type-row], [data-testid=reason-row], [data-testid=holidays-years]'), null);
    assert.doesNotMatch(await page.$eval('[data-testid=settings-content]', (el) => el.textContent), /·/);
    // A built-in has Edit only: it is never deactivated or deleted.
    for (const name of ['Vacation', 'Sick leave', 'Unpaid leave']) {
      await click(page, `[data-testid=request-type-row][data-name="${name}"] [data-testid=request-type-menu]`);
      await page.waitForSelector('.gs-menu [role=menuitem]');
      assert.deepEqual(await page.$$eval('.gs-menu [role=menuitem]', (els) => els.map((el) => el.textContent)), ['Edit'], name);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.gs-menu'));
    }
  });

  step('the yearly limit saves when left; New policy adds a paid type, Edit keeps its kind, Deactivate greys it, Delete asks (CD-582)', async () => {
    await fillField(page, '[data-testid=paid-yearly-limit]', '6');
    assert.ok(await eventually(async () => (await api(page, '/timeoff/settings')).paidLeaveYearlyLimit === 6), 'the limit is saved');
    await waitForToastToClear(page);
    await click(page, '[data-testid=request-type-new]');
    await page.waitForSelector('[data-testid=request-type-dialog]');
    assert.equal(await page.$eval('[data-testid=request-type-dialog] h2', (el) => el.textContent), 'New policy');
    assert.equal(await page.$eval('[data-testid=request-type-save]', (el) => el.textContent), 'Add');
    await click(page, '[data-testid=request-type-save]');
    assert.deepEqual(await page.$$eval('[data-testid=request-type-dialog] .gs-error', (els) => els.map((el) => el.textContent)), ['Give the policy a name', 'Pick a request type']);
    await setValue(page, '[data-testid=request-type-name]', 'Moving house');
    await chooseOption(page, '[data-testid=request-type-kind]', 'Paid time off');
    assert.match(await page.$eval('[data-testid=request-type-dialog]', (el) => el.textContent), /Counts toward the shared yearly limit of 6 days/);
    await setValue(page, '[data-testid=request-type-days]', '1');
    await click(page, '[data-testid=request-type-counts]');
    await click(page, '[data-testid=request-type-save]');
    await page.waitForSelector('[data-testid=request-type-row][data-name="Moving house"]');
    assert.match(await page.$eval('[data-testid=request-type-row][data-name="Moving house"]', (el) => el.textContent), /Paid time off1Counts toward it/);
    await waitForToastToClear(page);
    // Edit: the kind is shown, not changed; Save renames it.
    await rowMenu('Moving house', 'request-type-edit');
    await page.waitForSelector('[data-testid=request-type-dialog]');
    assert.equal(await page.$eval('[data-testid=request-type-dialog] h2', (el) => el.textContent), 'Edit Moving house');
    assert.equal(await page.$eval('[data-testid=request-type-kind]', (el) => el.disabled), true);
    assert.equal(await page.$eval('[data-testid=request-type-kind]', (el) => el.value), 'Paid time off');
    assert.match(await page.$eval('[data-testid=request-type-dialog]', (el) => el.textContent), /Request typeSet when the policy was created/);
    await setValue(page, '[data-testid=request-type-name]', 'Moving day');
    await click(page, '[data-testid=request-type-save]');
    await page.waitForSelector('[data-testid=request-type-row][data-name="Moving day"]');
    await waitForToastToClear(page);
    await rowMenu('Moving day', 'request-type-toggle');
    await page.waitForSelector('[data-testid=request-type-row][data-name="Moving day"][data-active=false]');
    await waitForToastToClear(page);
    await rowMenu('Moving day', 'request-type-delete');
    assert.equal(await confirmGlass(page), 'Delete Moving day?');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-type-row][data-name="Moving day"]'));
    await waitForToastToClear(page);
  });

  step('Edit Vacation lists the policies; Add policy opens its own dialog and comes back; Sick leave and Unpaid leave close with Cancel (CD-582)', async () => {
    await rowMenu('Vacation', 'request-type-edit');
    await page.waitForSelector('[data-testid=vacation-dialog] [data-testid=policy-row]');
    assert.match(await page.$eval('[data-testid=policy-row] [data-testid=policy-line]', (el) => el.textContent), /^20 days, .*carry over until 30 June, \d+ (person|people)$/);
    await click(page, '[data-testid=policy-new]');
    await page.waitForSelector('[data-testid=policy-editor]');
    assert.equal(await page.$('[data-testid=vacation-dialog]'), null, 'no dialog over a dialog');
    await setValue(page, '[data-testid=policy-name]', 'Management');
    await setValue(page, '[data-testid=policy-base-days]', '25');
    await click(page, '[data-testid=policy-save]');
    await page.waitForSelector('[data-testid=vacation-dialog] [data-testid=policy-row][data-name=Management]');
    await click(page, '[data-testid=vacation-dialog] [data-testid=request-type-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=vacation-dialog]'));
    await waitForToastToClear(page);
    for (const [name, dialog] of [
      ['Sick leave', 'sick-dialog'],
      ['Unpaid leave', 'unpaid-dialog'],
    ]) {
      await rowMenu(name, 'request-type-edit');
      await page.waitForSelector(`[data-testid=${dialog}]`);
      assert.equal(await page.$eval(`[data-testid=${dialog}] h2`, (el) => el.textContent), `Edit ${name}`);
      await click(page, `[data-testid=${dialog}] .gs-sheet-actions .gs-btn:not(.primary)`);
      await page.waitForFunction((d) => !document.querySelector(`[data-testid=${d}]`), {}, dialog);
    }
  });

  step('at 700 px the nav sits above the content (TC 5)', async () => {
    await page.setViewport({ width: 700, height: 900 });
    await page.waitForFunction(() => {
      const nav = document.querySelector('[data-testid=settings-nav]').getBoundingClientRect();
      const content = document.querySelector('[data-testid=settings-content]').getBoundingClientRect();
      return nav.bottom <= content.top;
    });
    const sideways = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
    assert.ok(sideways <= 0, `scrolls sideways by ${sideways}px`);
    await page.setViewport({ width: 1400, height: 1100 });
  });
});
