// Employees → Today's status in the pink glass shell (CD-591): the day row with ‹ Today › and the date field (typed,
// out of range), the two tiles (Working, Time off; sick leave counts as Time off and never shows its type), the
// Department chip and the name search in the URL, Clear, the empty state, Group by department on the chip row, Show
// former and future employees inside the Status chip (a future starter as Not employed), names in ink and
// details without a middle dot ("Vacation, 8 to 12 Dec, back on 15 Dec", "Sick leave since 8 Dec"), and 375 px
// blocks without sideways scroll.
// `E2E_BASE_URL=http://localhost:5338 node --test tests/team-status.test.mjs` against a stack with RATE_LIMIT_ENABLED=false.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, clearPreloadedHolidays, click, email, newUserWithWorkspace, sidewaysOverflow, steps, useBrowser } from '../lib/harness.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const dow = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The date field's text: "Thursday 17 Dec 2026". */
const longDay = (iso) => `${WEEKDAYS[dow(iso)]} ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const dmy = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
/** "8 Dec", with the year when it is not the shown day's (the backend's shortDate). */
const dm = (iso, shown) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}${iso.slice(0, 4) !== shown.slice(0, 4) ? ' ' + iso.slice(0, 4) : ''}`;
function range(from, to, shown) {
  const withYear = from.slice(0, 4) !== shown.slice(0, 4) || to.slice(0, 4) !== shown.slice(0, 4);
  const day = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}${withYear ? ' ' + iso.slice(0, 4) : ''}`;
  return `${from.slice(0, 7) === to.slice(0, 7) && !withYear ? Number(from.slice(8, 10)) : day(from)} to ${day(to)}`;
}

const rows = (page) =>
  page.$$eval('[data-testid=tst-table] tr[data-status]', (els) => els.map((el) => ({ name: el.querySelector('[data-testid=tst-name]').textContent, status: el.dataset.status, cells: [...el.children].map((td) => td.innerText.trim()) })));
const names = async (page) => (await rows(page)).map((r) => r.name);
const tile = (page, id) => page.$eval(`[data-testid=tst-count-${id}]`, (el) => el.innerText.replace(/\s+/g, ' ').trim());
/** `n` rows on screen (the URL changes a moment before the table does). */
const count = (page, n) => page.waitForFunction((k) => document.querySelectorAll('[data-testid=tst-table] tr[data-status]').length === k, {}, n);
/** The list for the URL is on screen. */
const settle = (page, search) => page.waitForFunction((s) => location.search === s && !!document.querySelector('[data-testid=tst-table], [data-testid=filter-empty]'), {}, search);

describe("employees: today's status", () => {
  const browser = useBrowser();
  const step = steps(browser, 'team-status');
  let admin;
  let shown;
  let monday;
  let sickFrom;
  const ids = {};

  step('an admin, Delivery with Ana on vacation all week, Luka on open sick leave and Mila starting later, Petar without a department', async () => {
    admin = await browser.person('st-admin');
    await newUserWithWorkspace(admin, { label: 'st-admin', name: 'Bea Balić', workspace: 'Status Co' });
    await clearPreloadedHolidays(admin);
    ids.bea = (await api(admin, '/people/access')).employeeId;
    await api(admin, `/people/employees/${ids.bea}`, { method: 'PATCH', body: JSON.stringify({ employmentStartDate: '2020-01-15' }) });
    const { today } = await api(admin, '/timesheet/status');
    ids.today = today;
    // The shown day: the next Wednesday, so the week around it is all working days.
    shown = addDays(today, (3 - dow(today) + 7) % 7 || 7);
    monday = addDays(shown, -2);
    sickFrom = monday <= today ? monday : today;
    const [level] = await api(admin, '/people/org-levels');
    const r = await api(admin, '/people/org-units', { method: 'POST', body: JSON.stringify({ levelId: level.id, name: 'Delivery', code: 'DEL' }) });
    const delivery = (ids.delivery = r.id ?? r.unit.id);
    for (const [key, firstName, lastName, unitId] of [
      ['ana', 'Ana', 'Marković', delivery],
      ['luka', 'Luka', 'Đurić', delivery],
      ['petar', 'Petar', 'Nikolić', null],
      ['mila', 'Mila', 'Jović', delivery],
    ]) {
      // Mila starts a month after the shown day: Not employed, listed only with the former and future switch on.
      const employmentStartDate = key === 'mila' ? addDays(shown, 30) : '2022-02-14';
      ids[key] = (await api(admin, '/people/employees', { method: 'POST', body: JSON.stringify({ firstName, lastName, workEmail: email(`st-${key}`), employmentStartDate, unitId }) })).id;
      // Today's status lists people with an account or a pending invitation, as Balances do.
      await api(admin, `/people/employees/${ids[key]}/invite`, { method: 'POST', body: JSON.stringify({ role: 'member' }) });
    }
    await api(admin, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ employeeId: ids.ana, type: 'vacation', startDate: monday, endDate: addDays(monday, 4), record: { reason: 'Agreed on paper' } }) });
    const [sickType] = await api(admin, '/timeoff/sick-leave-types');
    await api(admin, '/timeoff/sick-leave', { method: 'POST', body: JSON.stringify({ employeeId: ids.luka, startDate: sickFrom, endDate: null, typeId: sickType.id, confirm: true }) });
  });

  step('the shown day in the date field, two tiles, the columns, details with commas, sick leave as Time off', async () => {
    await admin.goto(`${BASE_URL}/team-status?date=${shown}`, { waitUntil: 'networkidle0' });
    await settle(admin, `?date=${shown}`);
    assert.equal(await admin.$eval('.gs-topbar h1', (el) => el.textContent), "Today's status");
    assert.equal(await admin.$eval('[data-testid=tst-date-input]', (el) => el.value.split(' ')[0]), 'Wednesday');
    assert.equal(await tile(admin, 'working'), 'WORKING 2 of 4 people');
    assert.match(await tile(admin, 'time_off'), /^TIME OFF 2 of 4 people/);
    const heads = await admin.$$eval('[data-testid=tst-table] thead th', (els) => els.map((el) => el.innerText.trim()));
    assert.deepEqual(heads, ['Employee', 'Team', 'Status', 'Details']);
    const list = await rows(admin);
    const ana = list.find((x) => x.name === 'Ana Marković');
    assert.equal(ana.status, 'time_off');
    assert.equal(ana.cells[2], 'Time off');
    assert.equal(ana.cells[3], `Vacation, ${range(monday, addDays(monday, 4), shown)}, back on ${dm(addDays(monday, 7), shown)}`);
    const luka = list.find((x) => x.name === 'Luka Đurić');
    assert.equal(luka.status, 'time_off', 'sick leave counts as Time off');
    assert.equal(luka.cells[3], `Sick leave since ${dm(sickFrom, shown)}`);
    assert.equal(list.find((x) => x.name === 'Petar Nikolić').cells[1], '', 'no team: Team is empty');
    assert.equal(list.find((x) => x.name === 'Ana Marković').cells[1], '', 'in Delivery itself: the group row names it, Team stays empty');
    assert.ok(!(await admin.$eval('[data-testid=team-status]', (el) => el.innerText)).includes('·'), 'no middle dot');
    // Grouped by department: Delivery, then No department last.
    assert.deepEqual(await admin.$$eval('[data-testid=tst-table] tr.ems-grp', (els) => els.map((el) => el.innerText.trim())), ['Delivery', 'No department']);
    // Names in ink, not the module's pink.
    const [name, ink] = await admin.$eval('[data-testid=tst-name]', (el) => [getComputedStyle(el).color, getComputedStyle(el.closest('td')).color]);
    assert.equal(name, ink);
  });

  step('the calendar marks the shown day with a circle', async () => {
    await click(admin, '[data-testid=tst-date-open]');
    const day = await admin.waitForSelector(`.drp-day.edge[data-date="${shown}"]`, { visible: true });
    const { width, height, radius } = await day.evaluate((el) => ({ ...el.getBoundingClientRect().toJSON(), radius: getComputedStyle(el).borderRadius }));
    assert.deepEqual([width, height, radius], [30, 30, '50%']);
    await admin.keyboard.press('Escape');
    await admin.waitForSelector('.drp-day', { hidden: true });
  });

  step('a tile filters by its status and a second click clears it', async () => {
    await click(admin, '[data-testid=tst-count-time_off]');
    await settle(admin, `?date=${shown}&status=time_off`);
    await count(admin, 2);
    assert.deepEqual((await names(admin)).sort(), ['Ana Marković', 'Luka Đurić']);
    assert.equal(await admin.$eval('[data-testid=tst-count-time_off]', (el) => el.getAttribute('aria-pressed')), 'true');
    await click(admin, '[data-testid=tst-count-time_off]');
    await settle(admin, `?date=${shown}`);
    await count(admin, 4);
    assert.equal((await names(admin)).length, 4);
  });

  step('Department and the name search narrow the list; Clear keeps the day', async () => {
    await click(admin, '[data-testid=filter-chip-department]');
    await click(admin, `[data-testid=filter-pop-department] [data-testid=filter-option][data-value="${ids.delivery}"]`);
    await admin.waitForFunction(() => new URLSearchParams(location.search).has('department'));
    await count(admin, 2);
    assert.deepEqual((await names(admin)).sort(), ['Ana Marković', 'Luka Đurić']);
    await admin.type('[data-testid=tst-search]', 'luk');
    await admin.waitForFunction(() => new URLSearchParams(location.search).get('q') === 'luk');
    await count(admin, 1);
    assert.deepEqual(await names(admin), ['Luka Đurić']);
    await click(admin, '[data-testid=filter-clear]');
    await settle(admin, `?date=${shown}`);
    await count(admin, 4);
    assert.equal((await names(admin)).length, 4);
  });

  step('no match shows the empty state, whose Clear filters brings everyone back', async () => {
    await admin.type('[data-testid=tst-search]', 'zzz');
    await admin.waitForSelector('[data-testid=filter-empty]');
    assert.match(await admin.$eval('[data-testid=filter-empty]', (el) => el.innerText), /Nobody matches these filters/);
    await click(admin, '[data-testid=filter-empty] button');
    await settle(admin, `?date=${shown}`);
    await count(admin, 4);
    assert.equal((await names(admin)).length, 4);
  });

  step("the sidebar's Today's status clears the search with the filters", async () => {
    await admin.type('[data-testid=tst-search]', 'luk');
    await admin.waitForFunction(() => new URLSearchParams(location.search).get('q') === 'luk');
    await count(admin, 1);
    await click(admin, 'nav a[href="/team-status"]');
    await settle(admin, '');
    await count(admin, 4);
    assert.equal(await admin.$eval('[data-testid=tst-search]', (el) => el.value), '');
    // Back to the shown day for the steps after.
    await admin.goto(`${BASE_URL}/team-status?date=${shown}`, { waitUntil: 'networkidle0' });
    await settle(admin, `?date=${shown}`);
  });

  step('Group by department off drops the group rows, in the URL', async () => {
    await click(admin, '[data-testid=tst-group]');
    await settle(admin, `?date=${shown}&group=none`);
    await admin.waitForFunction(() => !document.querySelector('[data-testid=tst-table] tr.ems-grp'));
    assert.equal(await admin.$$eval('[data-testid=tst-table] tr.ems-grp', (els) => els.length), 0);
    assert.equal((await names(admin)).length, 4);
    // Off differs from the default, so Clear shows.
    await admin.waitForSelector('[data-testid=filter-clear]');
    await click(admin, '[data-testid=tst-group]');
    await settle(admin, `?date=${shown}`);
    // The URL changes before the page does (a transition): the group rows come back and Clear goes. Measuring the row
    // while Clear was still there failed the v1.0.7 promote (in CI's wider font Clear pushes the switch to a new line).
    await admin.waitForFunction(() => !!document.querySelector('[data-testid=tst-table] tr.ems-grp') && !document.querySelector('[data-testid=filter-clear]'));
  });

  step('Group by department sits on the chip row; Show former and future employees is a switch in the Status chip', async () => {
    // The default row, in a wider font (CI's Linux Chrome falls back to DejaVu Sans, as wide as Verdana) and the page's.
    for (const font of ['Verdana', null]) {
      const tag = font ? await admin.addStyleTag({ content: `.gs, .gs-tokens { --gs-font: ${font} !important; }` }) : null;
      const [search, group] = await admin.$$eval('[data-testid=tst-search], [data-testid=tst-group]', (els) => els.map((el) => el.getBoundingClientRect()).map((r) => r.top + r.height / 2));
      await tag?.evaluate((el) => el.remove());
      assert.ok(Math.abs(search - group) < 6, `Group by department on the chip row in ${font ?? 'the page font'} (${search} vs ${group})`);
    }
    assert.equal(await admin.$('[data-testid=tst-all]'), null, 'no former and future switch outside the Status chip');
    await click(admin, '[data-testid=filter-chip-status]');
    await click(admin, '[data-testid=filter-pop-status] [data-testid=tst-all]');
    await settle(admin, `?date=${shown}&all=1`);
    await count(admin, 5);
    assert.equal(await admin.$eval(`[data-testid=tst-row-${ids.mila}]`, (el) => el.dataset.status), 'not_employed');
    assert.equal(await tile(admin, 'working'), 'WORKING 2 of 5 people');
    // The menu stays open, with Not employed among the values, and the chip reads Everyone.
    const values = await admin.$$eval('[data-testid=filter-pop-status] [data-testid=filter-option]', (els) => els.map((el) => el.innerText.trim()));
    assert.deepEqual(values, ['Everyone', 'Working', 'Time off', 'Public holiday', 'Not a working day', 'Not employed']);
    assert.equal(await admin.$eval('[data-testid=filter-chip-status] .fr-chip-val', (el) => el.textContent), 'Everyone');
    assert.match(await admin.$eval('[data-testid=filter-chip-status]', (el) => el.className), /\bon\b/, 'the chip reads as set');
    await click(admin, '[data-testid=filter-pop-status] [data-testid=tst-all]');
    await settle(admin, `?date=${shown}`);
    await count(admin, 4);
    await admin.keyboard.press('Escape');
    await admin.waitForSelector('[data-testid=filter-pop-status]', { hidden: true });
  });

  step('a typed day outside the window says which days work; Today goes back to today', async () => {
    await click(admin, '[data-testid=tst-date-input]');
    await admin.keyboard.down('Control');
    await admin.keyboard.press('a');
    await admin.keyboard.up('Control');
    await admin.keyboard.type('01.01.2001');
    await admin.keyboard.press('Enter');
    await admin.waitForSelector('[data-testid=tst-date-error]');
    assert.match(await admin.$eval('[data-testid=tst-date-error]', (el) => el.textContent), /^Pick a day from \d+ \w{3} \d{4} to \d+ \w{3} \d{4}\.$/);
    await admin.keyboard.press('Escape');
    await click(admin, '[data-testid=tst-today]');
    await settle(admin, '');
    await admin.waitForSelector('[data-testid=tst-today]:disabled');
  });

  step('a refused typed day leaves the field when › moves the page, and Today too (no Escape first)', async () => {
    const field = () => admin.$eval('[data-testid=tst-date-input]', (el) => el.value);
    const refuse = async () => {
      await click(admin, '[data-testid=tst-date-input]');
      await admin.keyboard.down('Control');
      await admin.keyboard.press('a');
      await admin.keyboard.up('Control');
      await admin.keyboard.type(dmy(addDays(ids.today, 100)));
      await admin.keyboard.press('Enter');
      await admin.waitForSelector('[data-testid=tst-date-error]');
    };
    await refuse();
    await click(admin, '[data-testid=tst-next]');
    const next = addDays(ids.today, 1);
    await settle(admin, `?date=${next}`);
    await admin.waitForFunction((t) => document.querySelector('[data-testid=tst-date-input]').value === t, {}, longDay(next));
    assert.equal(await field(), longDay(next));
    assert.equal(await admin.$('[data-testid=tst-date-error]'), null);
    await refuse();
    await click(admin, '[data-testid=tst-today]');
    await settle(admin, '');
    await admin.waitForFunction((t) => document.querySelector('[data-testid=tst-date-input]').value === t, {}, longDay(ids.today));
    assert.equal(await admin.$('[data-testid=tst-date-error]'), null);
  });

  step('at 375 px: blocks instead of the table, no sideways scroll', async () => {
    await admin.setViewport({ width: 375, height: 812 });
    await admin.goto(`${BASE_URL}/team-status?date=${shown}`, { waitUntil: 'networkidle0' });
    await admin.waitForSelector(`[data-testid=tst-block-${ids.ana}]`, { visible: true });
    assert.equal(await admin.$eval('[data-testid=tst-table]', (el) => getComputedStyle(el).display), 'none');
    assert.match(await admin.$eval(`[data-testid=tst-block-${ids.luka}]`, (el) => el.innerText), /Sick leave since/);
    assert.deepEqual(await sidewaysOverflow(admin), []);
  });
});
