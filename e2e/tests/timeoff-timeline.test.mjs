// Time off → Timeline in the teal glass shell (CD-578): the month switch in the URL, the Unit and Manager
// chips for Admins, one row per person ("name, unit"), weekends and a holiday shaded, four colours with
// pending days hatched, a sick leave hatched until it's confirmed, who sees whom (admin, manager, member),
// the old ?tab=timeline link, and at 375 px one strip per person with the absences in words.
// `E2E_BASE_URL=http://localhost:5333 node --test tests/timeoff-timeline.test.mjs` against a stack with RATE_LIMIT_ENABLED=false.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, clickButton, email, finishOnboarding, newUserWithWorkspace, signIn, steps, useBrowser } from '../lib/harness.mjs';

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const plus = (date, n) => iso(new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000));
/** March of next year (no Serbian public holiday falls in March) and its first Monday. */
const YEAR = new Date().getUTCFullYear() + 1;
const MONTH = `${YEAR}-03`;
const MONDAY = (() => {
  const d = new Date(Date.UTC(YEAR, 2, 1));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return iso(d);
})();
const dayNum = (date) => String(Number(date.slice(8, 10)));
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
const rows = (page) => page.$$eval('[data-testid=calendar-row] .tot-nm-in', (els) => els.map((el) => el.textContent));
/** The bar that starts on `date` in a person's row (Aleksandar, 8 Dec: one bar per absence). */
const bar = (page, id, date) =>
  page.evaluate(
    (id, date) => {
      const row = document.querySelector(`[data-testid=calendar-row][data-id="${id}"]`);
      const b = row?.querySelector(`.tot-abar[data-start="${date}"]`);
      if (!b) return null;
      const css = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      const cell = row.querySelector(`td[data-date="${date}"]`).getBoundingClientRect();
      return {
        kind: b.dataset.kind,
        status: b.dataset.status,
        span: Number(b.dataset.span),
        title: b.title,
        aria: b.getAttribute('aria-label'),
        color: css.backgroundColor,
        image: css.backgroundImage,
        radius: [css.borderTopLeftRadius, css.borderTopRightRadius],
        height: Math.round(r.height),
        // How far the bar reaches past its first cell, in cells (a bar of n days covers about n cells).
        cells: Math.round(r.width / cell.width),
        left: r.left,
        right: r.right,
      };
    },
    id,
    date,
  );
/** Waits until the bar starting on `date` is square at `side`: the months either side load after the month itself. */
const squareEnd = (page, id, date, side) =>
  page.waitForFunction(
    (id, date, side) => {
      const b = document.querySelector(`[data-testid=calendar-row][data-id="${id}"] .tot-abar[data-start="${date}"]`);
      return !!b && getComputedStyle(b)[side === 'left' ? 'borderTopLeftRadius' : 'borderTopRightRadius'] === '0px';
    },
    { timeout: 10_000 },
    id,
    date,
    side,
  );
const bars = (page, id) => page.$$eval(`[data-testid=calendar-row][data-id="${id}"] .tot-abar`, (els) => els.map((b) => `${b.dataset.kind}:${b.dataset.start}:${b.dataset.span}`));
/** The last weekday of March and the first weekday of April. */
const lastMarchWeekday = (() => {
  const d = new Date(Date.UTC(YEAR, 2, 31));
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1);
  return iso(d);
})();
const firstAprilWeekday = (() => {
  const d = new Date(Date.UTC(YEAR, 3, 1));
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return iso(d);
})();
const MARCH_31 = `${YEAR}-03-31`;
const timeline = async (page, query = `?month=${MONTH}`) => {
  await page.goto(BASE_URL + '/timeoff/timeline' + query, { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=calendar-row], [data-testid=calendar-strip], [data-testid=calendar-empty]');
};

describe('time off: timeline', () => {
  const browser = useBrowser();
  const step = steps(browser, 'timeoff-timeline');
  let owner, manager, member;
  const ids = {};

  /** Invites `label` as a member, who joins and finishes onboarding. */
  async function join(label, name) {
    const { token } = await api(owner, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(label), role: 'member' }) });
    const page = await browser.person(label);
    await page.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(page, email(label), name);
    await clickButton(page, 'Accept and join');
    await finishOnboarding(page, name);
    return page;
  }

  step('sets up a Serbian workspace: the owner (Finance), a manager and her report (Data team), a holiday', async () => {
    owner = await browser.person('tamara');
    await newUserWithWorkspace(owner, { label: 'tl-owner', name: 'Tamara Tomić', workspace: 'Timeline Co' });
    await api(owner, '/workspace', { method: 'PATCH', body: JSON.stringify({ country: 'RS' }) });
    manager = await join('tl-mila', 'Mila Marić');
    member = await join('tl-nina', 'Nina Nikolić');
    ids.owner = (await api(owner, '/people/access')).employeeId;
    ids.mila = (await api(manager, '/people/access')).employeeId;
    ids.nina = (await api(member, '/people/access')).employeeId;
    const [level] = await api(owner, '/people/org-levels');
    const lvl = level ?? (await api(owner, '/people/org-levels', { method: 'POST', body: JSON.stringify({ name: 'Team' }) }));
    const unit = async (name) => (await api(owner, '/people/org-units', { method: 'POST', body: JSON.stringify({ levelId: lvl.id, name }) })).unit;
    ids.data = (await unit('Data team')).id;
    ids.finance = (await unit('Finance')).id;
    ids.sales = (await unit('Sales')).id;
    for (const [id, unitId, managerId] of [
      [ids.owner, ids.finance, null],
      [ids.mila, ids.data, ids.owner],
      [ids.nina, ids.data, ids.mila],
    ])
      await api(owner, '/people/employees/' + id, { method: 'PATCH', body: JSON.stringify({ unitId, managerId, employmentStartDate: '2024-03-01' }) });
    await api(owner, '/timesheet/holidays', { method: 'POST', body: JSON.stringify({ date: plus(MONDAY, 11), endDate: null, name: 'Company day' }) });
  });

  step('absences of each kind: approved and pending vacation, a sick leave not confirmed yet, paid time off, an other absence', async () => {
    const request = (page, body) => api(page, '/timeoff/requests', { method: 'POST', body: JSON.stringify(body) });
    // Nina: an approved vacation (Tue to Thu, week 1), a pending one (Mon and Tue, week 3), a sick leave not confirmed (Tue and Wed, week 2).
    const vac = await request(member, { type: 'vacation', startDate: plus(MONDAY, 1), endDate: plus(MONDAY, 3) });
    await api(manager, `/timeoff/requests/${vac.id}/approve`, { method: 'POST', body: JSON.stringify({ comment: null }) });
    await request(member, { type: 'vacation', startDate: plus(MONDAY, 14), endDate: plus(MONDAY, 15) });
    ids.sick = (await api(member, '/timeoff/sick-leave', { method: 'POST', body: JSON.stringify({ startDate: plus(MONDAY, 8), endDate: plus(MONDAY, 9) }) })).id;
    // Mila: an other absence the owner records (amber, as unpaid time off), still pending, from Thursday of week 2 to
    // Monday of week 3, over the holiday (Friday) and the weekend; and a vacation from March's last weekday into April.
    const reasons = await api(owner, '/timeoff/reasons');
    const other = reasons.find((r) => r.kind === 'other_absence' && r.active) ?? (await api(owner, '/timeoff/reasons', { method: 'POST', body: JSON.stringify({ kind: 'other_absence', name: 'Military exercise' }) }));
    await request(owner, { type: 'other_absence', employeeId: ids.mila, reasonId: other.id, startDate: plus(MONDAY, 10), endDate: plus(MONDAY, 14) });
    await request(owner, { type: 'vacation', employeeId: ids.mila, startDate: lastMarchWeekday, endDate: firstAprilWeekday, record: { reason: 'Booked by phone', decision: false } });
    // Tamara: paid time off on Monday of week 4 and a vacation on the next two days, both recorded as approved.
    const paid = reasons.find((r) => r.kind === 'paid_leave' && r.active);
    await request(owner, { type: 'paid_leave', employeeId: ids.owner, reasonId: paid.id, startDate: plus(MONDAY, 21), endDate: plus(MONDAY, 21), record: { reason: 'Booked by phone', decision: false } });
    await request(owner, { type: 'vacation', employeeId: ids.owner, startDate: plus(MONDAY, 22), endDate: plus(MONDAY, 23), record: { reason: 'Booked by phone', decision: false } });
  });

  step('the page is in the Time off shell: Timeline lit, "Timeline" on top, ‹ › and the month, the Unit and Manager chips', async () => {
    await timeline(owner);
    assert.equal(await owner.$eval('.gs-topbar h1', (el) => el.textContent), 'Timeline');
    assert.equal(await owner.$eval('[data-testid=timeoff-sidebar] .gs-nav-row.on .label', (el) => el.textContent), 'Timeline');
    assert.equal(await owner.$eval('[data-testid=calendar-month]', (el) => el.textContent), `March ${YEAR}`);
    assert.ok(await owner.$('[data-testid=calendar-prev]'));
    assert.ok(await owner.$('[data-testid=calendar-next]'));
    assert.ok(await owner.$('[data-testid=filter-chip-unit]'));
    assert.ok(await owner.$('[data-testid=filter-chip-manager]'));
    assert.equal(await owner.$('select'), null, 'no native select on the page');
  });

  step('one row per person, "name, unit" with no middle dot; the days with the weekday over the day number', async () => {
    assert.deepEqual((await rows(owner)).sort(), ['Mila Marić, Data team', 'Nina Nikolić, Data team', 'Tamara Tomić, Finance']);
    const heads = await owner.$$eval('[data-testid=calendar-table] thead th', (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
    assert.equal(heads[0], 'Employee');
    assert.equal(heads.length, 32, 'March has 31 days');
    assert.equal(heads[Number(dayNum(MONDAY))], `Mo ${dayNum(MONDAY)}`);
    assert.doesNotMatch(await owner.$eval('[data-testid=calendar-table]', (el) => el.textContent), /·/);
  });

  step('weekends and the holiday are shaded; the holiday shows its name on hover', async () => {
    const sat = plus(MONDAY, 5);
    const hol = plus(MONDAY, 11);
    assert.equal(await owner.$eval(`[data-testid=calendar-row][data-id="${ids.nina}"] td[data-date="${sat}"]`, (el) => el.className), 'off');
    assert.equal(await owner.$eval(`[data-testid=calendar-row][data-id="${ids.nina}"] td[data-date="${hol}"]`, (el) => [el.className, el.title].join('|')), 'hol|Company day');
    assert.equal(await owner.$eval(`[data-testid=calendar-table] thead th[data-date="${hol}"]`, (el) => [el.className, el.title].join('|')), 'hol|Company day', 'the header shaded as its column');
    assert.equal(await owner.$eval(`[data-testid=calendar-table] thead th[data-date="${sat}"]`, (el) => el.className), 'off');
  });

  step('each absence is one bar: an approved vacation solid teal over its three days, a pending one hatched, a sick leave not confirmed hatched slate', async () => {
    const mar = (n) => `${dayNum(plus(MONDAY, n))} Mar`;
    assert.deepEqual(await bars(owner, ids.nina), [`vacation:${plus(MONDAY, 1)}:3`, `sick:${plus(MONDAY, 8)}:2`, `vacation:${plus(MONDAY, 14)}:2`]);
    const approved = await bar(owner, ids.nina, plus(MONDAY, 1));
    assert.equal(approved.title, `Vacation, ${dayNum(plus(MONDAY, 1))} to ${mar(3)}`);
    assert.equal(approved.aria, `Nina Nikolić: ${approved.title}`);
    assert.deepEqual([approved.color, approved.image, approved.height, approved.cells], ['rgb(12, 124, 118)', 'none', 18, 3]);
    assert.deepEqual(approved.radius, ['5px', '5px'], 'rounded at both ends');
    const pending = await bar(owner, ids.nina, plus(MONDAY, 14));
    assert.equal(pending.title, `Vacation, ${dayNum(plus(MONDAY, 14))} to ${mar(15)} (pending)`);
    assert.match(pending.image, /repeating-linear-gradient\(45deg, rgb\(12, 124, 118\)/);
    const sick = await bar(owner, ids.nina, plus(MONDAY, 8));
    assert.equal(sick.title, `Sick leave, ${dayNum(plus(MONDAY, 8))} to ${mar(9)} (pending)`);
    assert.match(sick.image, /repeating-linear-gradient\(45deg, rgb\(91, 107, 127\)/);
  });

  step('a bar runs straight through the holiday and the weekend inside it; two absences on adjacent days stay two bars', async () => {
    const other = await bar(owner, ids.mila, plus(MONDAY, 10));
    assert.deepEqual([other.kind, other.span, other.cells], ['unpaid', 5, 5], 'Thursday to Monday, one piece');
    assert.equal(other.title, `Unpaid time off, ${dayNum(plus(MONDAY, 10))} to ${dayNum(plus(MONDAY, 14))} Mar (pending)`);
    assert.match(other.image, /rgb\(224, 160, 48\)/);
    assert.deepEqual(await bars(owner, ids.owner), [`paid:${plus(MONDAY, 21)}:1`, `vacation:${plus(MONDAY, 22)}:2`]);
    const paid = await bar(owner, ids.owner, plus(MONDAY, 21));
    const vac = await bar(owner, ids.owner, plus(MONDAY, 22));
    assert.deepEqual([paid.kind, paid.title, paid.color], ['paid', `Paid time off, ${dayNum(plus(MONDAY, 21))} Mar`, 'rgb(47, 191, 176)']);
    assert.ok(vac.left - paid.right >= 4, `a gap between the two bars (${vac.left - paid.right}px)`);
    const legend = await owner.$$eval('[data-testid=calendar-legend] > span', (els) => els.map((el) => el.textContent.trim()));
    assert.deepEqual(legend, ['Vacation', 'Paid time off', 'Unpaid time off', 'Sick leave', 'Pending', 'Weekend', 'Holiday']);
    assert.equal(await owner.$eval('[data-testid=calendar-legend] .tot-ab', (el) => Math.round(el.getBoundingClientRect().width)), 14, 'the swatches stay small squares');
  });

  step('an absence that goes on into the next month runs to the month\'s edge, square there, labelled with its whole span', async () => {
    await squareEnd(owner, ids.mila, lastMarchWeekday, 'right');
    const edge = await bar(owner, ids.mila, lastMarchWeekday);
    const toEnd = Number(dayNum(MARCH_31)) - Number(dayNum(lastMarchWeekday)) + 1;
    assert.equal(edge.span, toEnd, 'to the 31st, weekend days included');
    assert.deepEqual(edge.radius, ['5px', '0px'], 'square at the right end');
    assert.equal(edge.title, `Vacation, ${dayNum(lastMarchWeekday)} Mar to ${dayNum(firstAprilWeekday)} Apr`);
  });

  step('once the sick leave is confirmed its bar is solid', async () => {
    const [type] = await api(owner, '/timeoff/sick-leave-types');
    await api(owner, `/timeoff/sick-leave/${ids.sick}/confirm`, { method: 'POST', body: JSON.stringify({ typeId: type.id }) });
    await owner.waitForFunction((id, date) => document.querySelector(`[data-testid=calendar-row][data-id="${id}"] .tot-abar[data-start="${date}"]`)?.dataset.status === 'approved', { timeout: 10_000 }, ids.nina, plus(MONDAY, 8));
    const sick = await bar(owner, ids.nina, plus(MONDAY, 8));
    assert.deepEqual([sick.title.endsWith('(pending)'), sick.color, sick.image], [false, 'rgb(91, 107, 127)', 'none']);
  });

  step('‹ and › change the month and the URL', async () => {
    await click(owner, '[data-testid=calendar-next]');
    await owner.waitForFunction((y) => document.querySelector('[data-testid=calendar-month]')?.textContent === `April ${y}`, {}, YEAR);
    assert.equal(new URL(owner.url()).searchParams.get('month'), `${YEAR}-04`);
    // In April, Mila's vacation comes in from March: it starts at the month's edge, square there.
    // Wait for the square end itself: it shows once March has been read for April (a read keeps its last answer meanwhile).
    await squareEnd(owner, ids.mila, `${YEAR}-04-01`, 'left');
    const fromMarch = await bar(owner, ids.mila, `${YEAR}-04-01`);
    assert.deepEqual(fromMarch.radius, ['0px', '5px']);
    assert.equal(fromMarch.span, Number(dayNum(firstAprilWeekday)));
    await click(owner, '[data-testid=calendar-prev]');
    await click(owner, '[data-testid=calendar-prev]');
    await owner.waitForFunction((y) => document.querySelector('[data-testid=calendar-month]')?.textContent === `February ${y}`, {}, YEAR);
    assert.equal(new URL(owner.url()).searchParams.get('month'), `${YEAR}-02`);
  });

  step('at 1280 px the whole month fits in the card; the name column is opaque and keeps its place when the days scroll', async () => {
    await owner.setViewport({ width: 1280, height: 900 });
    await timeline(owner);
    const fit = await owner.$eval('.tot-scroll', (el) => el.scrollWidth - el.clientWidth);
    assert.ok(fit <= 0, `the month overflows the card by ${fit}px at 1280`);
    await owner.setViewport({ width: 1024, height: 900 });
    await owner.$eval('.tot-scroll', (el) => el.scrollBy(200, 0));
    await owner.waitForSelector('.tot-scroll.scrolled');
    const name = await owner.$eval(`[data-testid=calendar-row][data-id="${ids.nina}"] td.tot-nm`, (el) => ({ bg: getComputedStyle(el).backgroundColor, left: Math.round(el.getBoundingClientRect().left - el.closest('.tot-scroll').getBoundingClientRect().left) }));
    assert.deepEqual(name, { bg: 'rgb(255, 255, 255)', left: 0 });
    assert.equal(await owner.$eval('[data-testid=calendar-table] thead th.tot-nm', (el) => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
    assert.match(await owner.$eval('[data-testid=calendar-card]', (el) => getComputedStyle(el).backgroundColor), /rgba\(255, 255, 255, 0\.9/);
    // Another month starts unscrolled, without the edge shadow.
    await click(owner, '[data-testid=calendar-next]');
    await owner.waitForFunction((y) => document.querySelector('[data-testid=calendar-month]')?.textContent === `April ${y}`, {}, YEAR);
    await owner.waitForSelector('[data-testid=calendar-row]');
    assert.equal(await owner.$('.tot-scroll.scrolled'), null, 'no edge shadow after a month change');
    await owner.setViewport({ width: 1400, height: 1000 });
  });

  step('the Unit chip shows a unit\'s people, the Manager chip a manager\'s; All shows everyone again; nobody hides the legend', async () => {
    await timeline(owner);
    await click(owner, '[data-testid=filter-chip-unit]');
    await owner.waitForSelector('[data-testid=filter-pop-unit]');
    await click(owner, `[data-testid=filter-pop-unit] [data-testid=filter-option][data-value="${ids.sales}"]`);
    await owner.waitForSelector('[data-testid=calendar-empty]');
    assert.equal(await owner.$eval('[data-testid=calendar-empty]', (el) => el.textContent), 'Nobody to show.');
    assert.equal(await owner.$('[data-testid=calendar-legend]'), null, 'no legend without rows');
    await click(owner, '[data-testid=filter-chip-unit]');
    await owner.waitForSelector('[data-testid=filter-pop-unit]');
    await click(owner, `[data-testid=filter-pop-unit] [data-testid=filter-option][data-value="${ids.finance}"]`);
    await owner.waitForFunction(() => document.querySelectorAll('[data-testid=calendar-row]').length === 1);
    assert.deepEqual(await rows(owner), ['Tamara Tomić, Finance']);
    assert.match(await owner.$eval('[data-testid=filter-chip-unit]', (el) => el.textContent), /Unit\s*Finance/);
    await click(owner, '[data-testid=filter-chip-unit]');
    await click(owner, '[data-testid=filter-pop-unit] [data-testid=filter-option][data-value=""]');
    await owner.waitForFunction(() => document.querySelectorAll('[data-testid=calendar-row]').length === 3);
    await click(owner, '[data-testid=filter-chip-manager]');
    await owner.waitForSelector('[data-testid=filter-pop-manager]');
    await click(owner, `[data-testid=filter-pop-manager] [data-testid=filter-option][data-value="${ids.mila}"]`);
    await owner.waitForFunction(() => document.querySelectorAll('[data-testid=calendar-row]').length === 1);
    assert.deepEqual(await rows(owner), ['Nina Nikolić, Data team']);
  });

  step('the chips are remembered: after a reload and on the next visit the Manager pick is still there', async () => {
    await owner.reload({ waitUntil: 'networkidle0' });
    await owner.waitForFunction(() => document.querySelectorAll('[data-testid=calendar-row]').length === 1);
    assert.deepEqual(await rows(owner), ['Nina Nikolić, Data team']);
    await owner.waitForFunction(() => /Manager\s*Mila Marić/.test(document.querySelector('[data-testid=filter-chip-manager]')?.textContent ?? ''));
    assert.match(await owner.$eval('[data-testid=filter-chip-unit]', (el) => el.textContent), /Unit\s*All/);
    await owner.goto(BASE_URL + '/timeoff', { waitUntil: 'networkidle0' });
    await timeline(owner);
    assert.deepEqual(await rows(owner), ['Nina Nikolić, Data team']);
    // Back to All, which is remembered too.
    await click(owner, '[data-testid=filter-chip-manager]');
    await click(owner, '[data-testid=filter-pop-manager] [data-testid=filter-option][data-value=""]');
    await owner.waitForFunction(() => document.querySelectorAll('[data-testid=calendar-row]').length === 3);
    await owner.reload({ waitUntil: 'networkidle0' });
    await owner.waitForFunction(() => document.querySelectorAll('[data-testid=calendar-row]').length === 3);
  });

  step('a name opens the employee card; the old ?tab=timeline link lands on the Timeline', async () => {
    await click(owner, `[data-testid=calendar-row][data-id="${ids.nina}"] .tot-name`);
    await owner.waitForFunction((id) => location.pathname === `/people/${id}`, {}, ids.nina);
    await owner.goto(BASE_URL + `/timeoff?tab=timeline&month=${MONTH}`, { waitUntil: 'networkidle0' });
    await owner.waitForFunction((m) => location.pathname === '/timeoff/timeline' && new URLSearchParams(location.search).get('month') === m, {}, MONTH);
    await owner.waitForSelector('[data-testid=calendar-row]');
  });

  step('a manager sees her report and herself, with no chips; a member sees only her own row', async () => {
    await timeline(manager);
    assert.deepEqual((await rows(manager)).sort(), ['Mila Marić, Data team', 'Nina Nikolić, Data team']);
    assert.equal(await manager.$('[data-testid^=filter-chip-]'), null);
    await timeline(member);
    assert.deepEqual(await rows(member), ['Nina Nikolić, Data team']);
    assert.equal(await member.$('[data-testid^=filter-chip-]'), null);
  });

  step('at 375 px each person is a block with the unit and the absences in words and a strip of the days; nothing scrolls sideways', async () => {
    await member.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await timeline(member);
    assert.equal(await member.$('[data-testid=calendar-row]'), null, 'no table');
    const strips = await member.$$eval('[data-testid=calendar-strip]', (els) => els.map((el) => ({ text: el.querySelector('.tot-line')?.textContent, days: el.querySelectorAll('.tot-strip i').length })));
    const short = (d) => `${dayNum(d)}`;
    assert.deepEqual(strips, [{ text: `Data team, Vacation ${short(plus(MONDAY, 1))} to ${short(plus(MONDAY, 3))} Mar, Sick leave ${short(plus(MONDAY, 8))} to ${short(plus(MONDAY, 9))} Mar, Vacation ${short(plus(MONDAY, 14))} to ${short(plus(MONDAY, 15))} Mar (pending)`, days: 31 }]);
    assert.ok((await sideways(member)) <= 0, `scrolls sideways by ${await sideways(member)}px`);
    // The strip's days join into one bar per absence too, laid over the day cells.
    const stripBars = await member.$$eval('[data-testid=calendar-strip] .tot-strip .tot-abar', (els) => els.map((b) => ({ id: `${b.dataset.kind}:${b.dataset.start}:${b.dataset.span}`, column: getComputedStyle(b).gridColumnStart, hatched: getComputedStyle(b).backgroundImage.includes('repeating-linear-gradient') })));
    assert.deepEqual(stripBars, [
      { id: `vacation:${plus(MONDAY, 1)}:3`, column: dayNum(plus(MONDAY, 1)), hatched: false },
      { id: `sick:${plus(MONDAY, 8)}:2`, column: dayNum(plus(MONDAY, 8)), hatched: false },
      { id: `vacation:${plus(MONDAY, 14)}:2`, column: dayNum(plus(MONDAY, 14)), hatched: true },
    ]);
    await member.setViewport({ width: 1400, height: 1000 });
  });
});
