// Time off → My time off in the teal glass shell (CD-576): the sidebar pages and old ?tab= links, the
// + menu's Time off request, the tiles, the Year chip, New request (a vacation with the preview, sick
// leave with "The last day isn't known yet"), the one Requests table with its plain ⋯ (Details,
// Withdraw, Set end date), and 375 px without sideways scroll.
// `E2E_BASE_URL=http://localhost:5331 node --test tests/timeoff-my.test.mjs` against a stack with RATE_LIMIT_ENABLED=false.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, confirmGlass, newTab, newUserWithWorkspace, setValue, steps, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const dmy = (s) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
/** A Tuesday to Thursday in March of next year: no Serbian public holiday falls in March. */
function aheadWeek() {
  const d = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 2, 10));
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
  const end = new Date(d);
  end.setUTCDate(end.getUTCDate() + 2);
  return { from: iso(d), to: iso(end) };
}
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
/**
 * The Requests table against its card: how far it scrolls sideways, the headers and ⋯ buttons that end past the card,
 * and the dates, days and status cells whose text runs past their own cell (the type cell's note ends in "…").
 */
const tableFit = (page) =>
  page.evaluate(() => {
    const card = document.querySelector('[data-testid=timeoff-history]').getBoundingClientRect();
    const scroll = document.querySelector('[data-testid=timeoff-history] .tog-scroll');
    const out = (el) => el.getBoundingClientRect().width === 0 || el.getBoundingClientRect().right > card.right + 0.5;
    const spills = (td) => {
      const range = document.createRange();
      range.selectNodeContents(td);
      const right = td.getBoundingClientRect().right - parseFloat(getComputedStyle(td).paddingRight);
      return [...range.getClientRects()].some((r) => r.right > right + 0.5);
    };
    // The narrowest the table can be against its card: a font a few px wider than this machine's (the reviewer's
    // Verdana at 1009 px went 4 px over where this one had 3 px left) must still fit.
    const table = document.querySelector('[data-testid=requests]');
    table.style.width = 'min-content';
    const room = scroll.clientWidth - table.getBoundingClientRect().width;
    table.style.width = '';
    return {
      scrolls: scroll.scrollWidth - scroll.clientWidth,
      cut: [...document.querySelectorAll('[data-testid=requests] th, [data-testid=requests] [data-testid=request-menu]')].filter(out).map((el) => el.textContent.trim() || el.getAttribute('aria-label')),
      spill: [...document.querySelectorAll('[data-testid=requests] td.tog-my-dates, [data-testid=requests] td.tog-my-days, [data-testid=requests] td.tog-my-status')].filter(spills).map((el) => el.textContent.trim()),
      tight: room < 24 ? Math.round(room) : null,
    };
  });
/** The box of the first row's ⋯ and of the menu it opens; the menu is closed again. */
async function rowMenuBoxes(page) {
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), right: Math.round(r.right) };
  };
  const button = await page.$eval('[data-testid=request-row] [data-testid=request-menu]', box);
  await click(page, '[data-testid=request-row] [data-testid=request-menu]');
  await page.waitForSelector('.gs-menu[role=menu]');
  const menu = await page.$eval('.gs-menu[role=menu]', box);
  await click(page, '[data-testid=request-row] [data-testid=request-menu]');
  await page.waitForFunction(() => !document.querySelector('.gs-menu[role=menu]'));
  return { button, menu };
}
const rowsOf = (page) => page.$$eval('[data-testid=request-row]', (els) => els.map((el) => ({ kind: el.dataset.kind, status: el.dataset.status, text: el.innerText.replace(/\s+/g, ' ').trim() })));

describe('time off: my time off', () => {
  const browser = useBrowser();
  const step = steps(browser, 'timeoff-my');
  let page;
  const week = aheadWeek();

  step('sets up an owner with an employee record in a Serbian workspace', async () => {
    page = await browser.person('tara');
    await newUserWithWorkspace(page, { label: 'timeoff-my', name: 'Tara Teal', workspace: 'Teal Leave Co' });
    const me = (await api(page, '/people/access')).employeeId;
    await api(page, '/people/employees/' + me, { method: 'PATCH', body: JSON.stringify({ employmentStartDate: '2024-03-01' }) });
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ country: 'RS' }) });
  });

  step('a fresh load says Loading until the employee record is known, never "no employee record" (CD-587)', async () => {
    const tab = await newTab(page);
    try {
      // Every state the page shows, from the first paint.
      await tab.evaluateOnNewDocument(() => {
        window.__states = [];
        new MutationObserver(() => {
          const main = document.querySelector('.gs-main');
          if (!main) return;
          const state = /no employee record/.test(main.textContent) ? 'no-record' : main.querySelector('[data-testid=timeoff-policies]') ? 'page' : main.querySelector('[data-testid=timeoff-loading]') ? 'loading' : null;
          if (state && window.__states.at(-1) !== state) window.__states.push(state);
        }).observe(document, { childList: true, subtree: true, characterData: true });
      });
      // The caller's access and the balance answer late, as on a slow connection.
      await tab.setRequestInterception(true);
      tab.on('request', (req) => {
        if (/\/api\/(people\/access|timeoff\/employees\/[^/?]+\/balance)/.test(req.url())) setTimeout(() => void req.continue().catch(() => {}), 700);
        else void req.continue().catch(() => {});
      });
      await tab.goto(BASE_URL + '/timeoff', { waitUntil: 'domcontentloaded' });
      await tab.waitForSelector('[data-testid=timeoff-policies]');
      const states = await tab.evaluate(() => window.__states);
      assert.ok(!states.includes('no-record'), `the no-record text flashed: ${states.join(' → ')}`);
      assert.deepEqual(states, ['loading', 'page']);
    } finally {
      await tab.close();
    }
  });

  step('Time off is the teal glass shell: five pages for a Serbian admin, My time off lit, the page name on top', async () => {
    await page.goto(BASE_URL + '/timeoff', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=my-timeoff]');
    assert.ok(await page.evaluate(() => document.body.classList.contains('to-mod')), 'the body is teal');
    assert.deepEqual(await page.$$eval('[data-testid=timeoff-sidebar] .gs-nav-row .label', (els) => els.map((el) => el.textContent)), ['My time off', 'Approvals', 'Timeline', 'Balances', 'Decisions']);
    assert.equal(await page.$eval('[data-testid=timeoff-sidebar] .gs-nav-row.on .label', (el) => el.textContent), 'My time off');
    assert.equal(await page.$eval('.gs-topbar h1', (el) => el.textContent), 'My time off');
    assert.equal(await page.$eval('[data-testid=global-search]', (el) => el.textContent.includes('Search people')), true);
    // The primary button is teal.
    assert.equal(await page.$eval('[data-testid=request-new]', (el) => getComputedStyle(el).backgroundColor), 'rgb(12, 124, 118)');
  });

  step('old ?tab= links land on their page, with the other parameters kept', async () => {
    for (const [from, to] of [
      ['/timeoff?tab=balances&year=2025', '/timeoff/balances?year=2025'],
      ['/timeoff?tab=sick', '/timeoff/approvals'],
      ['/timeoff?tab=calendar', '/timeoff/timeline'],
      ['/timeoff?tab=decisions', '/timeoff/decisions'],
    ]) {
      await page.goto(BASE_URL + from, { waitUntil: 'networkidle0' });
      await page.waitForFunction((to) => location.pathname + location.search === to, {}, to);
    }
    await page.waitForFunction(() => document.querySelector('.gs-topbar h1')?.textContent === 'Decisions');
  });

  step('the + holds "Time off request", which opens New request; Back closes it', async () => {
    await page.goto(BASE_URL + '/timeoff/timeline', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=new-menu]');
    const items = await page.$$eval('.new-menu-pop [role=menuitem]', (els) => els.map((el) => el.querySelector('.menu-item-title').textContent));
    assert.deepEqual(items, ['Time off request']);
    assert.match(await page.$eval('.new-menu-pop', (el) => el.textContent), /Create in Time off/);
    await click(page, '[data-testid=new-timeoff-request]');
    await page.waitForSelector('[data-testid=request-dialog]');
    assert.equal(new URL(page.url()).pathname, '/timeoff/timeline', 'stays on the page');
    await click(page, '[data-testid=request-dialog] .gs-sheet-actions .gs-btn:not(.primary)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
  });

  step('My time off: the Year chip and New request, four tiles, an empty Requests card', async () => {
    await page.goto(BASE_URL + '/timeoff', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=timeoff-policies]');
    const year = new Date().getFullYear();
    assert.match(await page.$eval('[data-testid=filter-chip-year]', (el) => el.innerText.replace(/\s+/g, ' ')), new RegExp(`Year ${year}`));
    assert.deepEqual(await page.$$eval('[data-testid=timeoff-policies] > section', (els) => els.map((el) => el.dataset.testid)), ['policy-vacation', 'policy-paid_leave', 'policy-unpaid_leave', 'policy-sick_leave']);
    assert.deepEqual(await page.$$eval('[data-testid=timeoff-policies] .tog-tile-cap', (els) => els.map((el) => el.textContent)), ['Vacation', 'Paid time off', 'Unpaid time off', 'Sick leave']);
    assert.match(await page.$eval('[data-testid=timeoff-history]', (el) => el.textContent), /No requests yet\./);
  });

  step('New request: a flat type list, a typed range, the preview with the vacation days, Send request', async () => {
    await click(page, '[data-testid=request-new]');
    await page.waitForSelector('[data-testid=request-dialog]');
    await click(page, '[data-testid=request-type]');
    // The workspace's request types load as the dialog opens.
    await page.waitForFunction(() => [...document.querySelectorAll('.gs-menu [role=option]')].some((el) => el.textContent.includes('Marriage')) && [...document.querySelectorAll('.gs-menu [role=option]')].some((el) => el.textContent.includes('Maternity')));
    const types = await page.$$eval('.gs-menu [role=option]', (els) => els.map((el) => el.textContent.trim()));
    assert.equal(types[0], 'Vacation');
    assert.equal(types[1], 'Sick leave');
    assert.ok(types.some((t) => /^Marriage, up to 5 days$/.test(t)), `a paid type with its limit: ${types.join(' | ')}`);
    assert.ok(types.indexOf('Unpaid leave') > types.findIndex((t) => /up to/.test(t)), 'the unpaid types after the paid ones');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid=request-dialog]');
    await page.type('[data-testid=request-dates-input]', `${dmy(week.from)} – ${dmy(week.to)}`);
    await page.waitForSelector('[data-testid=request-balance]');
    assert.match(await page.$eval('[data-testid=request-preview]', (el) => el.textContent), /3 working days/);
    await setValue(page, '[data-testid=request-note]', 'Family trip');
    await click(page, '[data-testid=request-submit]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
    // The request is in next year: the Year chip's year comes from the URL.
    await page.goto(BASE_URL + '/timeoff?year=' + week.from.slice(0, 4), { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=request-row]').length === 1);
    const [row] = await rowsOf(page);
    assert.equal(row.kind, 'request');
    assert.match(row.text, /Vacation Family trip/);
    assert.ok(['pending', 'approved'].includes(row.status), row.status);
    await waitForToastToClear(page);
  });

  step('New request greys the days already requested, with the reason, and refuses a range across them (8 Dec)', async () => {
    // The person's own requests load as the dialog opens. They answer late here, as on a busy machine (CD-587: a
    // range typed before they arrived went through, and this step timed out under load): the range is refused once they do.
    await page.setRequestInterception(true);
    const late = (req) => {
      if (req.isInterceptResolutionHandled()) return;
      if (/\/api\/timeoff\/(requests|sick-leave)\?employeeId=/.test(req.url())) setTimeout(() => void req.continue().catch(() => {}), 1500);
      else void req.continue().catch(() => {});
    };
    page.on('request', late);
    try {
      await click(page, '[data-testid=request-new]');
      await page.waitForSelector('[data-testid=request-dialog]');
      await page.type('[data-testid=request-dates-input]', `${dmy(week.from)} – ${dmy(week.to)}`);
      await page.keyboard.press('Tab');
      await page.waitForSelector('[data-testid=request-dates-error]');
    } finally {
      page.off('request', late);
      await page.setRequestInterception(false);
    }
    assert.equal(await page.$eval('[data-testid=request-dates-error]', (el) => el.textContent), 'Some of these days are already requested');
    assert.equal(await page.$eval('[data-testid=request-submit]', (el) => el.disabled), true, 'nothing to send');
    // A free week in the same month opens the calendar there: the requested days are greyed, with why on hover.
    const free = new Date(Date.parse(week.from + 'T00:00:00Z') + 7 * 86_400_000).toISOString().slice(0, 10);
    await page.click('[data-testid=request-dates-input]');
    await page.$eval('[data-testid=request-dates-input]', (el) => el.select());
    await page.keyboard.type(dmy(free));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-dates-error]'));
    if (!(await page.$('[data-testid=request-dates-calendar]'))) await click(page, '[data-testid=request-dates-open]');
    const cell = `[data-testid=request-dates-calendar] .drp-day[data-date="${week.from}"]`;
    await page.waitForSelector(cell);
    const day = await page.$eval(cell, (el) => ({ blocked: el.hasAttribute('data-blocked'), title: el.title }));
    assert.ok(day.blocked, 'the requested day is greyed');
    assert.match(day.title, /^Already (requested|approved): Vacation/);
    // A click on it does nothing: the calendar still asks for the first day.
    await click(page, cell);
    assert.match(await page.$eval('[data-testid=request-dates-calendar] .drp-hint', (el) => el.textContent), /Pick the first day, then the last/);
    await page.keyboard.press('Escape');
    await click(page, '[data-testid=request-dialog] .gs-sheet-actions .gs-btn:not(.primary)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
  });

  step('switching between a request and Sick leave starts the date field empty, so no hidden dates are sent (review of #295)', async () => {
    await click(page, '[data-testid=request-new]');
    await page.waitForSelector('[data-testid=request-dialog]');
    const free = new Date(Date.parse(week.from + 'T00:00:00Z') + 7 * 86_400_000).toISOString().slice(0, 10);
    const freeEnd = new Date(Date.parse(free + 'T00:00:00Z') + 2 * 86_400_000).toISOString().slice(0, 10);
    // A valid range, then a range over the request already sent: the error shows and the valid range stays underneath.
    await page.type('[data-testid=request-dates-input]', `${dmy(free)} – ${dmy(freeEnd)}`);
    await page.keyboard.press('Enter');
    await page.click('[data-testid=request-dates-input]');
    await page.$eval('[data-testid=request-dates-input]', (el) => el.select());
    await page.keyboard.type(`${dmy(week.from)} – ${dmy(week.to)}`);
    await page.keyboard.press('Tab');
    await page.waitForSelector('[data-testid=request-dates-error]');
    // Sick leave: an empty first day, no error carried over, and Send asks for the day instead of sending the old one.
    await chooseOption(page, '[data-testid=request-type]', 'Sick leave');
    assert.equal(await page.$eval('[data-testid=sick-dates-input]', (el) => el.value), '');
    assert.equal(await page.$('[data-testid=sick-dates-error]'), null);
    await click(page, '[data-testid=request-submit]');
    await page.waitForSelector('[data-testid=request-problem]');
    assert.equal(await page.$eval('[data-testid=request-problem]', (el) => el.textContent), 'Pick the first sick day');
    // And back to Vacation: empty again.
    await chooseOption(page, '[data-testid=request-type]', 'Vacation');
    assert.equal(await page.$eval('[data-testid=request-dates-input]', (el) => el.value), '');
    await click(page, '[data-testid=request-dialog] .gs-sheet-actions .gs-btn:not(.primary)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
    assert.equal((await rowsOf(page)).length, 1, 'nothing was sent');
  });

  step('the row ⋯ opens Details with the note as written; Withdraw asks with Back and a red Withdraw and leaves the row Withdrawn', async () => {
    await click(page, '[data-testid=request-row] [data-testid=request-menu]');
    await click(page, '[data-testid=request-details]');
    await page.waitForSelector('[data-testid=request-details-modal]');
    assert.equal(await page.$eval('[data-testid=request-details-modal] [data-field=Note] .tog-details-value', (el) => el.textContent), 'Family trip');
    assert.equal(await page.$('[data-testid=request-details-modal] .gs-sheet-actions'), null, 'no buttons on My time off');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-details-modal]'));
    if ((await rowsOf(page))[0].status !== 'pending') return;
    await click(page, '[data-testid=request-row] [data-testid=request-menu]');
    const items = await page.$$eval('.gs-menu [role=menuitem]', (els) => els.map((el) => [el.textContent, el.classList.contains('red')]));
    assert.deepEqual(items, [
      ['Details', false],
      ['Withdraw', true],
    ]);
    await click(page, '[data-testid=request-withdraw]');
    assert.equal(await confirmGlass(page), 'Withdraw this request?');
    await page.waitForFunction(() => document.querySelector('[data-testid=request-row]')?.dataset.status === 'withdrawn');
    assert.match((await rowsOf(page))[0].text, /Withdrawn/);
    await waitForToastToClear(page);
  });

  step('the row ⋯ menu opens under its button, right-aligned, and above it only near the bottom of the window (CD-587)', async () => {
    await page.goto(BASE_URL + '/timeoff?year=' + week.from.slice(0, 4), { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=request-row]');
    const bottom = await page.$eval('[data-testid=request-row] [data-testid=request-menu]', (el) => el.getBoundingClientRect().bottom);
    // 200 px under the button: room for the menu (about 75 px), not for the 280 px the menu used to want.
    await page.setViewport({ width: 1400, height: Math.round(bottom) + 200 });
    let { button, menu } = await rowMenuBoxes(page);
    assert.ok(menu.top >= button.bottom, `the menu opens under its button: ${JSON.stringify({ button, menu })}`);
    assert.ok(Math.abs(menu.right - button.right) <= 1, `right-aligned with the button: ${JSON.stringify({ button, menu })}`);
    // 50 px under the button: it flips up.
    await page.setViewport({ width: 1400, height: Math.round(bottom) + 50 });
    ({ button, menu } = await rowMenuBoxes(page));
    assert.ok(menu.bottom <= button.top, `near the bottom the menu opens above: ${JSON.stringify({ button, menu })}`);
    await page.setViewport({ width: 1400, height: 1100 });
  });

  step('at 900 to 1040 px the Requests table fits its card with every column and the ⋯, in the page font and a wider one (CD-587)', async () => {
    const year = week.from.slice(0, 4);
    // A long note, and the widest dates: a sick leave that is still open.
    await api(page, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ type: 'vacation', startDate: `${year}-12-21`, endDate: `${year}-12-23`, note: 'Skiing on Kopaonik with the whole family, back on the twenty-fourth' }) });
    const sick = await api(page, '/timeoff/sick-leave', { method: 'POST', body: JSON.stringify({ startDate: `${year}-05-04` }) });
    for (const font of [null, 'Verdana']) {
      // 1009 px: a 1024 px window with a classic 15 px scrollbar (the card is 641 px).
      for (const width of [900, 960, 1000, 1009, 1024, 1040]) {
        await page.setViewport({ width, height: 900 });
        await page.goto(BASE_URL + '/timeoff?year=' + year, { waitUntil: 'networkidle0' });
        await page.waitForFunction(() => document.querySelectorAll('[data-testid=request-row]').length === 3);
        // CI's Linux Chrome falls back to DejaVu Sans, as wide as Verdana.
        if (font) await page.addStyleTag({ content: `.gs, .gs-tokens { --gs-font: ${font} !important; }` });
        const fit = await tableFit(page);
        assert.deepEqual(fit, { scrolls: 0, cut: [], spill: [], tight: null }, `${width} px${font ? `, ${font}` : ''}: ${JSON.stringify(fit)}`);
      }
    }
    // Cancelled again: the next step reports an open sick leave from today, which would overlap it.
    await api(page, '/timeoff/sick-leave/' + sick.id + '/cancel', { method: 'POST', body: JSON.stringify({ reason: 'Only for the width check' }) });
    await page.setViewport({ width: 1400, height: 1100 });
  });

  step('New request, Sick leave: the first day, "The last day isn\'t known yet", then Set end date from the ⋯', async () => {
    await page.goto(BASE_URL + '/timeoff', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=request-new]');
    await chooseOption(page, '[data-testid=request-type]', 'Sick leave');
    const dialog = await page.$eval('[data-testid=request-dialog]', (el) => el.textContent);
    assert.match(dialog, /First sick day/);
    assert.match(dialog, /Approved time off on these days is interrupted/);
    assert.doesNotMatch(dialog, /Whole working days/);
    const today = iso(new Date());
    await page.type('[data-testid=sick-dates-input]', dmy(today));
    await setValue(page, '[data-testid=request-note]', 'Flu');
    await click(page, '[data-testid=request-submit]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
    await page.waitForSelector('[data-testid=request-row][data-kind=sick]');
    const sick = (await rowsOf(page)).find((r) => r.kind === 'sick');
    assert.equal(sick.status, 'pending');
    assert.match(sick.text, /Sick leave .*still open/);
    await waitForToastToClear(page);
    await click(page, '[data-testid=request-row][data-kind=sick] [data-testid=request-menu]');
    await click(page, '[data-testid=sick-end]');
    await page.waitForSelector('[data-testid=sick-end-dialog]');
    await page.type('[data-testid=sick-end-date-input]', dmy(today));
    await page.keyboard.press('Enter');
    await click(page, '[data-testid=sick-end-dialog] [data-testid=sick-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=sick-end-dialog]'));
    await page.waitForFunction(() => !/still open/.test(document.querySelector('[data-testid=request-row][data-kind=sick]')?.textContent ?? 'still open'));
    await waitForToastToClear(page);
  });

  step('the Year chip picks another year and puts it in the URL', async () => {
    const year = new Date().getFullYear();
    await click(page, '[data-testid=filter-chip-year]');
    await page.waitForSelector('[data-testid=filter-pop-year]');
    const values = await page.$$eval('[data-testid=filter-pop-year] [data-testid=filter-option]', (els) => els.map((el) => el.dataset.value));
    assert.equal(values[0], String(Math.max(...values.map(Number))), 'newest first');
    const other = values.find((v) => v !== String(year));
    if (!other) {
      await page.keyboard.press('Escape');
      return;
    }
    await click(page, `[data-testid=filter-pop-year] [data-testid=filter-option][data-value="${other}"]`);
    await page.waitForFunction((y) => new URL(location.href).searchParams.get('year') === y, {}, other);
    await page.waitForFunction((y) => document.querySelector('[data-testid=filter-chip-year]')?.textContent.includes(y), {}, other);
  });

  step('at 375 px the tiles go two to a row, New request is full width and nothing scrolls sideways', async () => {
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.goto(BASE_URL + '/timeoff', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=request-row]');
    assert.ok((await sideways(page)) <= 0, `scrolls sideways by ${await sideways(page)}px`);
    const tiles = await page.$$eval('[data-testid=timeoff-policies] > section', (els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    assert.equal(tiles[0], tiles[1], 'two tiles in the first row');
    assert.notEqual(tiles[1], tiles[2], 'the third on the next row');
    const button = await page.$eval('[data-testid=request-new]', (el) => el.getBoundingClientRect().width);
    const card = await page.$eval('[data-testid=timeoff-history]', (el) => el.getBoundingClientRect().width);
    assert.ok(Math.abs(button - card) <= 2, `New request is full width (${button} vs ${card})`);
    await click(page, '[data-testid=request-new]');
    await click(page, '[data-testid=request-dates-open]');
    await page.waitForSelector('[data-testid=request-dates-calendar]');
    assert.ok((await sideways(page)) <= 0, 'the calendar fits');
    await page.setViewport({ width: 1400, height: 1000 });
  });
});
