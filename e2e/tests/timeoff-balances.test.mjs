// Time off → Balances in the teal glass shell (CD-579): the old ?tab= link, the Year, Unit, Manager and Policy chips
// and Has expiring days (in the URL, kept on reload, no native select), the columns, "Start date missing" without a
// middle dot, "-" in Expiring 30 Jun, the selection and the bulk buttons' counts, Change policy, Recalculate in the
// glass confirm, the row ⋯ with Adjust balance, Export CSV, a row opening the employee card, the manager's read-only
// view, a member landing on My time off, and 375 px cards without sideways scroll.
// `E2E_BASE_URL=http://localhost:5334 node --test tests/timeoff-balances.test.mjs` against a stack with RATE_LIMIT_ENABLED=false.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, clickButton, confirmGlass, email, finishOnboarding, newUserWithWorkspace, setValue, signIn, steps, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
const rowsOf = (page) =>
  page.$$eval('[data-testid=balance-row]', (els) =>
    els.map((el) => ({ id: el.dataset.employee, name: el.querySelector('.tob-name').textContent, sub: el.querySelector('[data-testid=balance-sub]').textContent, cells: [...el.children].map((td) => td.innerText.trim()) })),
  );
const names = async (page) => (await rowsOf(page)).map((r) => r.name).sort();
const toast = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('.toast')?.textContent ?? ''), {}, re.source);
const pick = async (page, chip, value) => {
  await click(page, `[data-testid=filter-chip-${chip}]`);
  await click(page, `[data-testid=filter-pop-${chip}] [data-testid=filter-option][data-value="${value}"]`);
};
/** The table for the filters in the URL is on screen (while another filter's table loads, the card is `data-loading`). */
const settle = (page) => page.waitForFunction(() => !!document.querySelector('[data-testid=balance-row], [data-testid=balances-empty]') && !document.querySelector('[data-loading=true]'));

describe('time off: balances', () => {
  const browser = useBrowser();
  const step = steps(browser, 'timeoff-balances');
  let admin;
  let manager;
  const year = new Date().getFullYear();
  const ids = {};
  let dataTeam;
  let management;

  /** Invites `label` as a member, who joins and finishes onboarding; answers their page and employee id. */
  async function join(label, name) {
    const { token } = await api(admin, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(label), role: 'member' }) });
    const page = await browser.person(label);
    await page.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(page, email(label), name);
    await clickButton(page, 'Accept and join');
    await finishOnboarding(page);
    return { page, id: (await api(page, '/people/access')).employeeId };
  }

  step('an admin, a manager without a start date and two reports in Data team, a second vacation policy', async () => {
    admin = await browser.person('bal-admin');
    await newUserWithWorkspace(admin, { label: 'bal-admin', name: 'Bea Balić', workspace: 'Balance Co' });
    ids.admin = (await api(admin, '/people/access')).employeeId;
    await api(admin, `/people/employees/${ids.admin}`, { method: 'PATCH', body: JSON.stringify({ employmentStartDate: '2020-01-15' }) });
    const [level] = await api(admin, '/people/org-levels');
    const unit = async (name, code) => {
      const r = await api(admin, '/people/org-units', { method: 'POST', body: JSON.stringify({ levelId: level.id, name, code }) });
      return r.id ?? r.unit.id;
    };
    dataTeam = await unit('Data team', 'DATA');
    ids.field = await unit('Field service', 'FIELD');
    const m = await join('bal-manager', 'Dragan Popović');
    manager = m.page;
    ids.dragan = m.id;
    await api(admin, '/people/assignments', { method: 'POST', body: JSON.stringify({ unitId: dataTeam, employeeIds: [ids.dragan] }) });
    for (const [key, firstName, lastName, start] of [
      ['ana', 'Ana', 'Marković', '2023-03-01'],
      ['luka', 'Luka', 'Đurić', '2022-02-14'],
    ]) {
      ids[key] = (await api(admin, '/people/employees', { method: 'POST', body: JSON.stringify({ firstName, lastName, workEmail: email(`bal-${key}`), employmentStartDate: start, unitId: dataTeam, managerId: ids.dragan }) })).id;
      // Balances list people with an account or a pending invitation.
      await api(admin, `/people/employees/${ids[key]}/invite`, { method: 'POST', body: JSON.stringify({ role: 'member' }) });
    }
    management = await api(admin, '/timeoff/policies', { method: 'POST', body: JSON.stringify({ name: 'Management', baseDays: 25, maxDays: null, carryOver: true, carryOverCap: null, note: null, experienceRules: [] }) });
  });

  step('the old ?tab=balances link lands on /timeoff/balances: Balances lit, the page name on top', async () => {
    await admin.goto(BASE_URL + '/timeoff?tab=balances', { waitUntil: 'networkidle0' });
    await admin.waitForFunction(() => location.pathname === '/timeoff/balances');
    await settle(admin);
    assert.equal(await admin.$eval('.gs-topbar h1', (el) => el.textContent), 'Balances');
    assert.equal(await admin.$eval('[data-testid=timeoff-sidebar] .gs-nav-row.on .label', (el) => el.textContent), 'Balances');
  });

  step('one row of chips and Has expiring days, with Change policy, Recalculate and Export CSV as secondary buttons; no native select', async () => {
    for (const id of ['year', 'unit', 'manager', 'policy', 'expiring']) assert.ok(await admin.$(`[data-testid=filter-chip-${id}]`), id);
    assert.match(await admin.$eval('[data-testid=filter-chip-year]', (el) => el.innerText.replace(/\s+/g, ' ')), new RegExp(`Year ${year}`));
    assert.match(await admin.$eval('[data-testid=filter-chip-expiring]', (el) => el.innerText), /Has expiring days/);
    for (const id of ['balances-change-policy', 'balances-recalculate', 'balances-csv']) assert.equal(await admin.$eval(`[data-testid=${id}]`, (el) => el.className.includes('primary')), false, id);
    assert.equal(await admin.$eval('[data-testid=balances-change-policy]', (el) => el.disabled), true, 'nothing selected yet');
    assert.equal(await admin.$$eval('select', (els) => els.length), 0);
  });

  step('the columns, "Start date missing" with a comma and no middle dot, "-" for no expiring days, plain right-aligned numbers', async () => {
    const heads = await admin.$$eval('[data-testid=balances-table] thead th:not(.end)', (els) => els.map((el) => el.innerText.trim()));
    assert.deepEqual(heads, ['Employee', 'Policy', 'Entitlement', 'Carried', 'Adjusted', 'Used', 'Scheduled', 'Pending', 'Remaining', 'Expiring 30 Jun', 'Two-week part']);
    const rows = await rowsOf(admin);
    // Serbian order by last name: Đurić after Balić, before Marković (the API's code-point order put Đ after Z).
    assert.deepEqual(rows.map((r) => r.name), ['Bea Balić', 'Luka Đurić', 'Ana Marković', 'Dragan Popović']);
    assert.equal(rows.find((r) => r.id === ids.dragan).sub, 'Data team, Start date missing');
    assert.equal(rows.find((r) => r.id === ids.ana).sub, 'Data team');
    assert.ok(!(await admin.$eval('[data-testid=balances]', (el) => el.innerText)).includes('·'), 'no middle dot');
    for (const cell of await admin.$$eval('[data-testid=balance-expiring]', (els) => els.map((el) => el.textContent))) assert.match(cell, /^(-|\d+)$/);
    const ink = await admin.$eval('[data-testid=balance-row] .tob-name', (el) => getComputedStyle(el).color);
    const nums = await admin.$$eval('[data-testid=balance-row] td.num', (els) => els.map((el) => ({ align: getComputedStyle(el).textAlign, color: getComputedStyle(el).color })));
    for (const n of nums) {
      assert.equal(n.align, 'right');
      assert.equal(n.color, ink, 'numbers in plain ink');
    }
    // Every header is the same grey, the number headers too.
    const headColors = await admin.$$eval('[data-testid=balances-table] thead th:not(.end)', (els) => [...new Set(els.map((el) => getComputedStyle(el).color))]);
    assert.equal(headColors.length, 1, JSON.stringify(headColors));
    assert.notEqual(headColors[0], ink);
  });

  step('the Unit and Manager chips filter the table, stay in the URL after a reload, and All clears them', async () => {
    await pick(admin, 'unit', dataTeam);
    await admin.waitForFunction((u) => new URL(location.href).searchParams.get('unit') === u, {}, dataTeam);
    await admin.waitForFunction(() => document.querySelectorAll('[data-testid=balance-row]').length === 3);
    assert.deepEqual(await names(admin), ['Ana Marković', 'Dragan Popović', 'Luka Đurić']);
    await admin.reload({ waitUntil: 'networkidle0' });
    await settle(admin);
    assert.match(await admin.$eval('[data-testid=filter-chip-unit]', (el) => el.innerText.replace(/\s+/g, ' ')), /Unit Data team/);
    assert.equal((await rowsOf(admin)).length, 3);
    await pick(admin, 'unit', '');
    await admin.waitForFunction(() => !new URL(location.href).searchParams.has('unit'));
    await pick(admin, 'manager', ids.dragan);
    await admin.waitForFunction(() => document.querySelectorAll('[data-testid=balance-row]').length === 2);
    assert.deepEqual(await names(admin), ['Ana Marković', 'Luka Đurić']);
    // With a manager picked, the chip still lists every manager and names the picked one, even when a unit empties the table.
    await click(admin, '[data-testid=filter-chip-manager]');
    assert.deepEqual(await admin.$$eval('[data-testid=filter-pop-manager] [data-testid=filter-option]', (els) => els.map((el) => el.textContent.trim())), ['All', 'Dragan Popović']);
    await admin.keyboard.press('Escape');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=filter-pop-manager]'));
    await pick(admin, 'unit', ids.field);
    await admin.waitForFunction((u) => new URL(location.href).searchParams.get('unit') === u, {}, ids.field);
    await admin.waitForSelector('[data-testid=balances-empty]');
    assert.equal(await admin.$eval('[data-testid=balances-empty]', (el) => el.textContent.trim()), 'Nobody matches these filters.');
    assert.match(await admin.$eval('[data-testid=filter-chip-manager]', (el) => el.innerText.replace(/\s+/g, ' ')), /Manager Dragan Popović/);
    await pick(admin, 'unit', '');
    await admin.waitForFunction(() => !new URL(location.href).searchParams.has('unit'));
    await settle(admin);
    await pick(admin, 'manager', '');
    await admin.waitForFunction(() => !new URL(location.href).searchParams.has('manager') && document.querySelectorAll('[data-testid=balance-row]').length === 4);
  });

  step('Has expiring days and the Year chip go into the URL; the current year removes ?year=', async () => {
    await click(admin, '[data-testid=balances-expiring]');
    // The table on screen is dimmed and can't be used until the filtered one is read.
    await admin.waitForSelector('.tob-card[data-loading=true]');
    assert.equal(await admin.$eval('[data-testid=balances-change-policy]', (el) => el.disabled), true);
    await admin.waitForFunction(() => new URL(location.href).searchParams.get('expiring') === '1');
    await settle(admin);
    // Only people with carried days still to use by 30 June (none in December, when they have expired).
    await admin.waitForFunction(() => !!document.querySelector('[data-testid=balances-empty]') || [...document.querySelectorAll('[data-testid=balance-expiring]')].every((el) => el.textContent !== '-'));
    if (!(await admin.$('[data-testid=balance-row]'))) assert.equal(await admin.$eval('[data-testid=balances-empty]', (el) => el.textContent.trim()), 'Nobody matches these filters.');
    await click(admin, '[data-testid=balances-expiring]');
    await admin.waitForFunction(() => !new URL(location.href).searchParams.has('expiring'));
    await click(admin, '[data-testid=filter-chip-year]');
    assert.deepEqual(await admin.$$eval('[data-testid=filter-pop-year] [data-testid=filter-option]', (els) => els.map((el) => el.dataset.value)), [String(year + 1), String(year), String(year - 1)]);
    await admin.keyboard.press('Escape');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=filter-pop-year]'));
    await pick(admin, 'year', String(year + 1));
    await admin.waitForFunction((y) => new URL(location.href).searchParams.get('year') === y, {}, String(year + 1));
    await admin.reload({ waitUntil: 'networkidle0' });
    await settle(admin);
    assert.match(await admin.$eval('[data-testid=filter-chip-year]', (el) => el.innerText.replace(/\s+/g, ' ')), new RegExp(`Year ${year + 1}`));
    await pick(admin, 'year', String(year));
    await admin.waitForFunction(() => !new URL(location.href).searchParams.has('year'));
    // The chip shows the picked year; the table follows once it is read. Waited for: react-router renders a new URL in a
    // transition, so the address changes before the page does (e2e run 48501365946 read the chip in between).
    await admin.waitForFunction((y) => document.querySelector('[data-testid=filter-chip-year]')?.innerText.replace(/\s+/g, ' ').includes(`Year ${y}`), { timeout: 5_000 }, year);
    await settle(admin);
  });

  step('at 1280 px the whole table fits its card; at 1024 and 1100 px it scrolls in the card with the row ⋯ kept in view', async () => {
    await admin.setViewport({ width: 1280, height: 900 });
    await settle(admin);
    const fit = await admin.$eval('[data-testid=balances-table]', (t) => ({ table: t.scrollWidth, box: t.parentElement.clientWidth }));
    assert.ok(fit.table <= fit.box, JSON.stringify(fit));
    const dots = await admin.$eval('[data-testid=balance-menu]', (el) => el.getBoundingClientRect().right);
    assert.ok(dots <= 1280 - 16, String(dots));
    // 1024 and 1100 px: the table scrolls sideways in its card, and the ⋯ column stays on the card's right edge.
    for (const width of [1024, 1100]) {
      await admin.setViewport({ width, height: 900 });
      await settle(admin);
      const box = await admin.$eval('[data-testid=balances-table]', (t) => ({ scrolls: t.parentElement.scrollWidth > t.parentElement.clientWidth, right: t.parentElement.getBoundingClientRect().right }));
      assert.ok(box.scrolls, `${width}: the table scrolls in its card`);
      assert.ok((await sideways(admin)) <= 0, `${width}: the page doesn't`);
      const menus = await admin.$$eval('[data-testid=balance-menu]', (els) => els.map((el) => el.getBoundingClientRect().right));
      for (const r of menus) assert.ok(r <= box.right, `${width}: ⋯ at ${r}, card edge ${box.right}`);
    }
    await admin.setViewport({ width: 1400, height: 1100 });
  });

  step('selecting two rows: "Change policy (2)" opens the glass dialog; Back, then Change policy moves them and clears the selection', async () => {
    for (const id of [ids.ana, ids.luka]) await click(admin, `[data-testid=balance-row][data-employee="${id}"] [data-testid=balance-select]`);
    assert.equal(await admin.$eval('[data-testid=balances-change-policy]', (el) => el.textContent), 'Change policy (2)');
    assert.equal(await admin.$eval('[data-testid=balances-recalculate]', (el) => el.textContent), 'Recalculate (2)');
    await click(admin, '[data-testid=balances-change-policy]');
    const dialog = await admin.waitForSelector('[data-testid=bulk-policy-dialog]');
    assert.equal(await dialog.evaluate((el) => el.querySelector('h2').textContent), 'Change policy');
    assert.equal(await dialog.evaluate((el) => el.querySelector('.gs-sub').textContent), '2 employees. The new policy applies from next year; Recalculate applies it to this year.');
    assert.match(await admin.$eval('[data-testid=bulk-policy-select]', (el) => el.textContent), /\(default\)/);
    assert.deepEqual(await dialog.evaluate((el) => [...el.querySelectorAll('.gs-sheet-actions .gs-btn')].map((b) => b.textContent)), ['Back', 'Change policy']);
    await click(admin, '[data-testid=bulk-policy-dialog] .gs-sheet-actions .gs-btn:not(.primary)');
    await admin.waitForFunction(() => !document.querySelector('[data-testid=bulk-policy-dialog]'));
    await click(admin, '[data-testid=balances-change-policy]');
    await admin.waitForSelector('[data-testid=bulk-policy-dialog]');
    await chooseOption(admin, '[data-testid=bulk-policy-select]', 'Management');
    await click(admin, '[data-testid=bulk-policy-go]');
    await toast(admin, new RegExp(`2 employees moved to Management\\. It applies from next year; Recalculate applies it to ${year}\\.`));
    await admin.waitForFunction(() => !document.querySelector('[data-testid=bulk-policy-dialog]'));
    await admin.waitForFunction(() => document.querySelector('[data-testid=balances-change-policy]').textContent === 'Change policy');
    assert.equal(await admin.$$eval('[data-testid=balance-select]:checked', (els) => els.length), 0);
    await waitForToastToClear(admin);
  });

  step('Recalculate (2) asks in the glass confirm; after it the toast says how many entitlements changed, and the Policy chip finds them', async () => {
    await click(admin, '[data-testid=balances-select-all]');
    assert.equal(await admin.$eval('[data-testid=balances-recalculate]', (el) => el.textContent), 'Recalculate (4)');
    await click(admin, '[data-testid=balances-select-all]');
    for (const id of [ids.ana, ids.luka]) await click(admin, `[data-testid=balance-row][data-employee="${id}"] [data-testid=balance-select]`);
    await click(admin, '[data-testid=balances-recalculate]');
    await admin.waitForSelector('[data-testid=glass-confirm]');
    assert.deepEqual(await admin.$eval('[data-testid=glass-confirm]', (el) => [...el.querySelectorAll('.gs-sheet-actions .gs-btn')].map((b) => b.textContent)), ['Back', 'Recalculate']);
    assert.equal(await confirmGlass(admin), `Recalculate ${year} for 2 employees?`);
    await toast(admin, /(\d+ entitlements? changed|Nothing changed)/);
    await waitForToastToClear(admin);
    await pick(admin, 'policy', management.id);
    await admin.waitForFunction(() => document.querySelectorAll('[data-testid=balance-row]').length === 2);
    const rows = await rowsOf(admin);
    assert.deepEqual(rows.map((r) => r.name).sort(), ['Ana Marković', 'Luka Đurić']);
    for (const r of rows) assert.equal(r.cells[1], 'Management');
    await pick(admin, 'policy', '');
    await admin.waitForFunction(() => document.querySelectorAll('[data-testid=balance-row]').length === 4);
  });

  step('the row ⋯ holds Adjust balance: the glass dialog checks Days and Reason, then Save changes the row', async () => {
    const row = `[data-testid=balance-row][data-employee="${ids.ana}"]`;
    const before = (await api(admin, `/timeoff/employees/${ids.ana}/balance`)).figures;
    assert.equal(before.adjustments, 0);
    await click(admin, `${row} [data-testid=balance-menu]`);
    const items = await admin.$$eval('.gs-menu [role=menuitem]', (els) => els.map((el) => el.textContent));
    assert.deepEqual(items, ['Adjust balance']);
    await click(admin, '[data-testid=balance-adjust]');
    const dialog = await admin.waitForSelector('[data-testid=adjust-dialog]');
    assert.equal(await dialog.evaluate((el) => el.querySelector('h2').textContent), 'Adjust balance');
    assert.equal(await dialog.evaluate((el) => el.querySelector('.gs-sub').textContent), 'Ana Marković. A new entry in the balance history; a wrong one is undone by an opposite one.');
    assert.equal(await admin.$eval('[data-testid=adjust-year]', (el) => el.dataset.value), String(year));
    assert.equal(await admin.$eval('[data-testid=adjust-kind]', (el) => el.textContent), 'Correction');
    // The selects are as tall as the inputs (offsetHeight: the dialog's opening animation scales the rects).
    assert.equal(await admin.$eval('[data-testid=adjust-kind]', (el) => el.offsetHeight), 38);
    assert.equal(await admin.$eval('[data-testid=adjust-days]', (el) => el.offsetHeight), 38);
    await click(admin, '[data-testid=adjust-year]');
    assert.deepEqual(await admin.$$eval('.gs-menu [role=option]', (els) => els.map((el) => el.textContent.trim())), [`${year - 1} (carry-over)`, String(year), String(year + 1)]);
    await admin.keyboard.press('Escape');
    await admin.waitForFunction(() => !document.querySelector('.gs-menu [role=option]'));
    assert.ok(await admin.$('[data-testid=adjust-dialog]'), 'Escape closed the list, not the dialog');
    await click(admin, '[data-testid=adjust-save]');
    assert.equal(await admin.$eval('[data-testid=adjust-error]', (el) => el.textContent), 'Enter a whole number of days between -60 and 60, not 0');
    await setValue(admin, '[data-testid=adjust-days]', '2');
    await click(admin, '[data-testid=adjust-save]');
    await admin.waitForFunction(() => document.querySelector('[data-testid=adjust-error]')?.textContent === 'A reason is needed');
    await setValue(admin, '[data-testid=adjust-reason]', 'Extra days for the release');
    await click(admin, '[data-testid=adjust-save]');
    await toast(admin, new RegExp(`\\+2 days on the ${year} pool of Ana Marković`));
    await admin.waitForFunction(() => !document.querySelector('[data-testid=adjust-dialog]'));
    // The row reads again: Adjusted +2 and Remaining two days up.
    await admin.waitForFunction((row, r) => Number(document.querySelector(`${row} [data-testid=balance-remaining] b`)?.textContent) === r + 2 && document.querySelector(row).children[4].textContent === '+2', {}, row, before.remaining);
    await waitForToastToClear(admin);
  });

  step('Export CSV downloads the file for the filters shown', async () => {
    await pick(admin, 'unit', dataTeam);
    await admin.waitForFunction(() => document.querySelectorAll('[data-testid=balance-row]').length === 3);
    const [res] = await Promise.all([admin.waitForResponse((r) => r.url().includes('/api/timeoff/balances/csv')), click(admin, '[data-testid=balances-csv]')]);
    assert.equal(res.status(), 200);
    assert.match(res.url(), new RegExp(`unitId=${dataTeam}`));
    const csv = await res.text();
    assert.equal(csv.trim().split('\n').length, 4, 'a header and three people');
    await pick(admin, 'unit', '');
    await admin.waitForFunction(() => document.querySelectorAll('[data-testid=balance-row]').length === 4);
  });

  step('a click on a row (outside its checkbox and ⋯) opens the employee card', async () => {
    await click(admin, `[data-testid=balance-row][data-employee="${ids.luka}"] .tob-policy`);
    await admin.waitForFunction((id) => location.pathname === `/people/${id}`, {}, ids.luka);
  });

  step('a manager reads their reports only: no checkboxes, no buttons, no ⋯', async () => {
    await manager.goto(BASE_URL + '/timeoff/balances', { waitUntil: 'networkidle0' });
    await settle(manager);
    assert.deepEqual(await names(manager), ['Ana Marković', 'Luka Đurić']);
    for (const sel of ['[data-testid=balance-select]', '[data-testid=balances-select-all]', '[data-testid=balance-menu]', '[data-testid=balances-change-policy]', '[data-testid=balances-recalculate]', '[data-testid=balances-csv]']) assert.equal(await manager.$(sel), null, sel);
  });

  step('a member opening /timeoff/balances lands on My time off', async () => {
    const { page } = await join('bal-member', 'Mia Member');
    await page.goto(BASE_URL + '/timeoff/balances', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => location.pathname === '/timeoff');
  });

  step('at 375 px each person is a card with the remaining days and six figures, the buttons below the chips, nothing sideways', async () => {
    await admin.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await admin.goto(BASE_URL + '/timeoff/balances', { waitUntil: 'networkidle0' });
    await settle(admin);
    assert.ok((await sideways(admin)) <= 0, 'no sideways scroll');
    const card = await admin.$eval(`[data-testid=balance-row][data-employee="${ids.ana}"]`, (el) => ({
      display: getComputedStyle(el).display,
      remaining: el.querySelector('[data-testid=balance-remaining]').innerText.replace(/\s+/g, ' ').trim(),
      labels: [...el.querySelectorAll('td.tob-fig')].map((td) => getComputedStyle(td, '::before').content.replace(/"/g, '')),
      two: el.querySelector('.tob-two').innerText.trim(),
      sub: [...el.querySelectorAll('.tob-who .tog-sub')].find((s) => getComputedStyle(s).display !== 'none').textContent,
    }));
    assert.equal(card.display, 'grid');
    assert.match(card.remaining, /^\d+ remaining$/);
    assert.deepEqual(card.labels, ['Entitlement', 'Carried', 'Adjusted', 'Used', 'Scheduled', 'Pending']);
    assert.match(card.two, /^Two-week part: (taken|not yet)$/);
    assert.equal(card.sub, 'Data team, Management');
    assert.equal(await admin.$eval('thead', (el) => getComputedStyle(el).display), 'none');
    const chips = await admin.$eval('[data-testid=filter-chip-policy]', (el) => el.getBoundingClientRect().bottom);
    const buttons = await admin.$eval('[data-testid=balances-change-policy]', (el) => el.getBoundingClientRect().top);
    assert.ok(buttons > chips, 'the buttons on their own row under the chips');
    // Dialogs fit inside 375 px.
    await click(admin, `[data-testid=balance-row][data-employee="${ids.ana}"] [data-testid=balance-menu]`);
    await click(admin, '[data-testid=balance-adjust]');
    await admin.waitForSelector('[data-testid=adjust-dialog]');
    const box = await admin.$eval('[data-testid=adjust-dialog]', (el) => el.getBoundingClientRect().toJSON());
    assert.ok(box.left >= 0 && box.right <= 375, JSON.stringify(box));
    await admin.keyboard.press('Escape');
    await admin.setViewport({ width: 1400, height: 1000 });
  });
});
