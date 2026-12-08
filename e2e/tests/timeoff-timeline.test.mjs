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
const square = (page, id, date) =>
  page.evaluate(
    (id, date) => {
      const td = document.querySelector(`[data-testid=calendar-row][data-id="${id}"] td[data-date="${date}"]`);
      const sq = td?.querySelector('.tot-ab');
      if (!sq) return null;
      const css = getComputedStyle(sq);
      return { kind: sq.dataset.kind, status: sq.dataset.status, title: td.title, color: css.backgroundColor, image: css.backgroundImage, width: sq.getBoundingClientRect().width };
    },
    id,
    date,
  );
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
    // Mila: an other absence the owner records (amber, as unpaid time off), still pending.
    const reasons = await api(owner, '/timeoff/reasons');
    const other = reasons.find((r) => r.kind === 'other_absence' && r.active) ?? (await api(owner, '/timeoff/reasons', { method: 'POST', body: JSON.stringify({ kind: 'other_absence', name: 'Military exercise' }) }));
    await request(owner, { type: 'other_absence', employeeId: ids.mila, reasonId: other.id, startDate: plus(MONDAY, 16), endDate: plus(MONDAY, 17) });
    // Tamara: paid time off, recorded as approved.
    const paid = reasons.find((r) => r.kind === 'paid_leave' && r.active);
    await request(owner, { type: 'paid_leave', employeeId: ids.owner, reasonId: paid.id, startDate: plus(MONDAY, 21), endDate: plus(MONDAY, 21), record: { reason: 'Booked by phone', decision: false } });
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
    assert.equal(await owner.$eval(`[data-testid=calendar-table] thead th[data-date="${hol}"]`, (el) => el.title), 'Company day');
    assert.equal(await owner.$eval(`[data-testid=calendar-table] thead th[data-date="${sat}"]`, (el) => el.className), 'off');
  });

  step('an approved vacation is solid teal, a pending one hatched teal; a sick leave not confirmed is hatched slate, "Sick leave (pending)"', async () => {
    const approved = await square(owner, ids.nina, plus(MONDAY, 1));
    assert.equal(approved.kind, 'vacation');
    assert.equal(approved.title, 'Vacation');
    assert.equal(approved.color, 'rgb(12, 124, 118)');
    assert.equal(approved.image, 'none');
    assert.equal(Math.round(approved.width), 18);
    const pending = await square(owner, ids.nina, plus(MONDAY, 14));
    assert.equal(pending.title, 'Vacation (pending)');
    assert.match(pending.image, /repeating-linear-gradient\(45deg, rgb\(12, 124, 118\)/);
    const sick = await square(owner, ids.nina, plus(MONDAY, 8));
    assert.equal(sick.kind, 'sick');
    assert.equal(sick.title, 'Sick leave (pending)');
    assert.match(sick.image, /repeating-linear-gradient\(45deg, rgb\(91, 107, 127\)/);
  });

  step('four colours: paid time off light teal, an other absence amber as unpaid time off; the legend', async () => {
    const paid = await square(owner, ids.owner, plus(MONDAY, 21));
    assert.deepEqual([paid.kind, paid.title, paid.color], ['paid', 'Paid time off', 'rgb(47, 191, 176)']);
    const other = await square(owner, ids.mila, plus(MONDAY, 16));
    assert.deepEqual([other.kind, other.title], ['unpaid', 'Unpaid time off (pending)']);
    assert.match(other.image, /rgb\(224, 160, 48\)/);
    const legend = await owner.$$eval('[data-testid=calendar-legend] > span', (els) => els.map((el) => el.textContent.trim()));
    assert.deepEqual(legend, ['Vacation', 'Paid time off', 'Unpaid time off', 'Sick leave', 'Pending', 'Weekend', 'Holiday']);
  });

  step('once the sick leave is confirmed its days are solid', async () => {
    const [type] = await api(owner, '/timeoff/sick-leave-types');
    await api(owner, `/timeoff/sick-leave/${ids.sick}/confirm`, { method: 'POST', body: JSON.stringify({ typeId: type.id }) });
    await owner.waitForFunction((id, date) => document.querySelector(`[data-testid=calendar-row][data-id="${id}"] td[data-date="${date}"] .tot-ab`)?.dataset.status === 'approved', { timeout: 10_000 }, ids.nina, plus(MONDAY, 8));
    const sick = await square(owner, ids.nina, plus(MONDAY, 8));
    assert.deepEqual([sick.title, sick.color, sick.image], ['Sick leave', 'rgb(91, 107, 127)', 'none']);
  });

  step('‹ and › change the month and the URL', async () => {
    await click(owner, '[data-testid=calendar-next]');
    await owner.waitForFunction((y) => document.querySelector('[data-testid=calendar-month]')?.textContent === `April ${y}`, {}, YEAR);
    assert.equal(new URL(owner.url()).searchParams.get('month'), `${YEAR}-04`);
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
    const pending = await member.$eval(`[data-testid=calendar-strip] .tot-strip i:nth-child(${Number(dayNum(plus(MONDAY, 14)))})`, (el) => getComputedStyle(el).backgroundImage);
    assert.match(pending, /repeating-linear-gradient/);
    await member.setViewport({ width: 1400, height: 1000 });
  });
});
