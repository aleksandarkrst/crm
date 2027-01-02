// Time off → Decisions in the teal glass shell (CD-580): the Year and State chips, the table of decision versions
// with the PDF and Sent columns, the state tags (Valid, Archived, Cancelled), the row ⋯ with Download PDF, a new
// version made by shortening the vacation (CD-584) arriving without a reload, no Generate again, the page closed to members, and the phone cards at 375 px.
// Needs a worker (decision PDFs are jobs) whose storage is the API's.
// `E2E_BASE_URL=http://localhost:5335 node --test tests/timeoff-decisions.test.mjs` against a stack with RATE_LIMIT_ENABLED=false.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe } from 'node:test';
import { api, BASE_URL, click, email, eventually, finishOnboarding, newUserWithWorkspace, signIn, steps, testPib, useBrowser, waitForToastToClear, clickButton } from '../lib/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'pultly-e2e-decisions-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
/** A Tuesday to Thursday in March of next year: no Serbian public holiday falls in March. */
function aheadWeek() {
  const d = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 2, 10));
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
  const end = new Date(d);
  end.setUTCDate(end.getUTCDate() + 2);
  return { from: iso(d), to: iso(end) };
}
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
const rowsOf = (page) =>
  page.$$eval('[data-testid=decision-row]', (els) => els.map((el) => ({ id: el.dataset.id, state: el.dataset.state, status: el.dataset.status, version: Number(el.dataset.version), text: el.innerText.replace(/\s+/g, ' ').trim(), menu: !!el.querySelector('[data-testid=decision-menu]') })));
const rowCount = (page, n) => page.waitForFunction((n) => document.querySelectorAll('[data-testid=decision-row]').length === n, { timeout: 15_000 }, n);

describe('time off: decisions', () => {
  const browser = useBrowser();
  const step = steps(browser, 'timeoff-decisions');
  let page;
  let request;
  const week = aheadWeek();
  const year = week.from.slice(0, 4);
  // Shortened by a day: the Wednesday.
  const shortEnd = iso(new Date(Date.parse(week.from) + 86_400_000));
  const downloads = join(dir, 'downloads');

  /** The request's decision once the worker has made its PDF (`version` or later). */
  const readyDecision = (version = 1) =>
    eventually(
      async () => {
        const r = await api(page, `/timeoff/requests/${request.id}`);
        return r.decision && r.decision.version >= version && r.decision.status === 'ready' ? r.decision : null;
      },
      { timeout: 30_000, interval: 500 },
    );

  step('sets up an owner with an employee record and company details in a Serbian workspace, and an approved vacation with its decision', async () => {
    page = await browser.person('dejan');
    await newUserWithWorkspace(page, { label: 'timeoff-decisions', name: 'Dejan Rešenje', workspace: 'Decision Leave Co' });
    const me = (await api(page, '/people/access')).employeeId;
    await api(page, '/people/employees/' + me, { method: 'PATCH', body: JSON.stringify({ employmentStartDate: '2024-03-01' }) });
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ country: 'RS' }) });
    // A decision's PDF needs the company details.
    const company = { legalName: 'Decision Leave Co d.o.o.', address: 'Bulevar oslobođenja 10, Novi Sad', pib: testPib(), mb: '20084693', place: 'Novi Sad', signatoryName: 'Dejan Rešenje', signatoryTitle: 'Direktor', legalBasis: 'Član 68 i 75 Zakona o radu' };
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ company }) });
    // An Admin records an approved vacation from a paper form, with its decision.
    request = await api(page, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ employeeId: me, type: 'vacation', startDate: week.from, endDate: week.to, record: { reason: 'Entered from the paper form', decision: true } }) });
    assert.ok(await readyDecision(), 'the decision PDF is ready');
    const cdp = await page.createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, browserContextId: page.browserContext().id });
  });

  step('Decisions is in the shell, lit, with the Year and State chips only: no select, no button, no heading', async () => {
    await page.goto(BASE_URL + '/timeoff/decisions', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=decisions]');
    assert.equal(await page.$eval('[data-testid=timeoff-sidebar] .gs-nav-row.on .label', (el) => el.textContent), 'Decisions');
    assert.equal(await page.$eval('.gs-topbar h1', (el) => el.textContent), 'Decisions');
    assert.deepEqual(await page.$$eval('[data-testid=decisions-page] .tog-bar > *', (els) => els.map((el) => el.dataset.testid)), ['filter-chip-year', 'filter-chip-state']);
    assert.equal(await page.$('[data-testid=decisions-page] select'), null, 'no native select');
    assert.equal(await page.$('[data-testid=decisions-page] > .tog-bar button:not(.fr-chip)'), null, 'no button');
    assert.match(await page.$eval('[data-testid=filter-chip-year]', (el) => el.innerText.replace(/\s+/g, ' ')), new RegExp(`Year ${new Date().getFullYear()}`));
    assert.match(await page.$eval('[data-testid=filter-chip-state]', (el) => el.innerText.replace(/\s+/g, ' ')), /State All/);
    // This year holds nothing: the vacation is next year.
    await page.waitForSelector('[data-testid=decisions-empty]');
    assert.equal(await page.$eval('[data-testid=decisions-empty]', (el) => el.textContent), 'No vacation decisions for these filters. They are made when vacation is approved in a workspace whose country is Serbia.');
  });

  step('the Year chip offers next year, this year and the two before; next year lists the decision with its columns', async () => {
    const thisYear = new Date().getFullYear();
    await click(page, '[data-testid=filter-chip-year]');
    await page.waitForSelector('[data-testid=filter-pop-year]');
    assert.deepEqual(
      await page.$$eval('[data-testid=filter-pop-year] [data-testid=filter-option]', (els) => els.map((el) => el.dataset.value)),
      [thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map(String),
    );
    await click(page, `[data-testid=filter-pop-year] [data-testid=filter-option][data-value="${year}"]`);
    await page.waitForFunction((y) => new URL(location.href).searchParams.get('year') === y, {}, year);
    await rowCount(page, 1);
    assert.deepEqual(await page.$$eval('[data-testid=decisions] thead th', (els) => els.map((el) => el.textContent)), ['Decision', 'Employee', 'Dates', 'Working days', 'PDF', 'Sent', 'State', 'Actions']);
    const [row] = await rowsOf(page);
    assert.equal(row.state, 'valid');
    assert.equal(row.status, 'ready');
    assert.match(row.text, /Dejan Rešenje/);
    assert.match(row.text, /3 Ready/);
    assert.doesNotMatch(row.text, /version/, 'no version line on the first version');
    assert.equal(await page.$eval('[data-testid=decision-row] [data-testid=decision-state]', (el) => el.textContent), 'Valid');
    // The tag hugs its text.
    const [tag, cell] = await page.$eval('[data-testid=decision-row] [data-testid=decision-state]', (el) => [el.getBoundingClientRect().width, el.parentElement.getBoundingClientRect().width]);
    assert.ok(tag < cell - 10, `the tag is as wide as its text (${tag} of ${cell})`);
    // Sent: whom it was emailed to, or Not emailed, never receipt text.
    const sent = await eventually(() => page.$eval('[data-testid=decision-row] [data-testid=decision-sent]', (el) => (/^Emailed to .+@/.test(el.textContent) ? el.textContent : null)), { timeout: 20_000 });
    assert.ok(sent, 'the decision was emailed');
    const body = await page.$eval('[data-testid=decisions-page]', (el) => el.innerText);
    assert.doesNotMatch(body, /Receipt|acknowledged|Generate again|Superseded|Outdated|·/);
  });

  step('the row ⋯ holds Download PDF, which downloads the decision', async () => {
    // The ⋯ is a plain icon: no background or white circle until hovered.
    assert.equal(await page.$eval('[data-testid=decision-row] [data-testid=decision-menu]', (el) => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    await click(page, '[data-testid=decision-row] [data-testid=decision-menu]');
    const items = await page.$$eval('.gs-menu [role=menuitem]', (els) => els.map((el) => el.textContent));
    assert.deepEqual(items, ['Download PDF']);
    await click(page, '[data-testid=decision-download]');
    const name = await eventually(() => existsSync(downloads) && readdirSync(downloads).find((f) => /^Resenje-.+\.pdf$/.test(f)), { timeout: 10_000 });
    assert.ok(name, 'Resenje-<number>.pdf was downloaded');
    assert.equal(readFileSync(join(downloads, name)).subarray(0, 5).toString(), '%PDF-');
  });

  step('shortening the approved vacation makes version 2 by itself, shown without a reload: Valid above version 1 Archived, both downloadable', async () => {
    const first = await readyDecision();
    // Nobody clicks Generate again (there is none): shortening an approved vacation makes the new version (CD-584).
    await api(page, `/timeoff/requests/${request.id}/shorten`, { method: 'POST', body: JSON.stringify({ endDate: shortEnd, comment: 'Back a day early' }) });
    await rowCount(page, 2);
    // Only a ready row has the ⋯ (a version still generating has none).
    assert.ok((await rowsOf(page)).every((r) => r.menu === (r.status === 'ready')), JSON.stringify(await rowsOf(page)));
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=decision-row]')].every((el) => el.dataset.status === 'ready'), { timeout: 30_000 });
    const rows = await rowsOf(page);
    assert.deepEqual(
      rows.map((r) => [r.version, r.state]),
      [
        [2, 'valid'],
        [1, 'archived'],
      ],
    );
    assert.match(rows[0].text, new RegExp(`${first.number} version 2`));
    assert.equal(await page.$$eval('[data-testid=decision-row] [data-testid=decision-state]', (els) => els.map((el) => el.textContent).join(',')), 'Valid,Archived');
    assert.ok(rows.every((r) => r.menu), 'both have the ⋯');
    assert.match(rows[0].text, /2 Ready/, 'version 2 has the shortened days');
    // Each version shows its own dates and days (CD-584): version 1 keeps the three days its PDF has.
    const dates = (d) => `${Number(d.slice(8, 10))} `;
    assert.match(rows[0].text, new RegExp(`${dates(week.from)}to ${dates(shortEnd)}`));
    assert.match(rows[1].text, new RegExp(`${dates(week.from)}to ${dates(week.to)}`));
    assert.match(rows[1].text, /3 Ready/);
    // Version 2 is emailed as the first one was.
    await page.waitForFunction(() => /^Emailed to .+@/.test(document.querySelector('[data-testid=decision-row] [data-testid=decision-sent]')?.textContent ?? ''), { timeout: 20_000 });
  });

  step('the State chip filters to Valid, Archived and Cancelled; a cancelled vacation reads Cancelled with no new version', async () => {
    const pick = async (value, label) => {
      await click(page, '[data-testid=filter-chip-state]');
      await page.waitForSelector('[data-testid=filter-pop-state]');
      await click(page, `[data-testid=filter-pop-state] [data-testid=filter-option][data-value="${value}"]`);
      await page.waitForFunction((l) => document.querySelector('[data-testid=filter-chip-state]')?.innerText.includes(l), {}, label);
    };
    assert.deepEqual(await (async () => {
      await click(page, '[data-testid=filter-chip-state]');
      await page.waitForSelector('[data-testid=filter-pop-state]');
      const options = await page.$$eval('[data-testid=filter-pop-state] [data-testid=filter-option]', (els) => els.map((el) => el.textContent));
      await page.keyboard.press('Escape');
      return options;
    })(), ['All', 'Valid', 'Archived', 'Cancelled']);
    await pick('archived', 'Archived');
    await page.waitForFunction((y) => new URL(location.href).searchParams.get('state') === 'archived' && new URL(location.href).searchParams.get('year') === y, {}, year);
    await rowCount(page, 1);
    assert.equal((await rowsOf(page))[0].version, 1);
    await pick('valid', 'Valid');
    await rowCount(page, 1);
    assert.equal((await rowsOf(page))[0].version, 2);
    await pick('cancelled', 'Cancelled');
    await page.waitForSelector('[data-testid=decisions-empty]');
    await api(page, `/timeoff/requests/${request.id}/cancel`, { method: 'POST', body: JSON.stringify({ comment: 'Plans changed' }) });
    await rowCount(page, 1);
    const [row] = await rowsOf(page);
    assert.equal(row.version, 2, 'the valid version is cancelled; no new version');
    assert.equal(await page.$eval('[data-testid=decision-row] [data-testid=decision-state]', (el) => el.textContent), 'Cancelled');
    assert.ok(row.menu, 'its PDF stays downloadable');
    await pick('', 'All');
    await rowCount(page, 2);
    assert.equal(new URL(page.url()).searchParams.get('state'), null);
  });

  step('a member opening /timeoff/decisions lands on My time off, and has no Decisions item', async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('dec-member'), role: 'member' }) });
    const member = await browser.person('dec-member');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('dec-member'), 'Mina Member');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    await member.goto(BASE_URL + '/timeoff/decisions', { waitUntil: 'networkidle0' });
    await member.waitForFunction(() => location.pathname === '/timeoff');
    assert.ok(!(await member.$$eval('[data-testid=timeoff-sidebar] .gs-nav-row .label', (els) => els.map((el) => el.textContent))).includes('Decisions'));
  });

  step('at 375 px each decision is a card with its title, name, dates, PDF line, tag and ⋯; nothing scrolls sideways', async () => {
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.goto(`${BASE_URL}/timeoff/decisions?year=${year}`, { waitUntil: 'networkidle0' });
    await rowCount(page, 2);
    assert.ok((await sideways(page)) <= 0, `scrolls sideways by ${await sideways(page)}px`);
    assert.equal(await page.$eval('[data-testid=decisions] thead', (el) => getComputedStyle(el).display), 'none');
    const cards = await page.$$eval('[data-testid=decision-row]', (els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect();
        const tag = el.querySelector('[data-testid=decision-state]').getBoundingClientRect();
        const title = el.querySelector('.tog-phone-only b').getBoundingClientRect();
        return { width: box.width, radius: getComputedStyle(el).borderTopLeftRadius, text: el.innerText.replace(/\s+/g, ' '), tagBesideTitle: Math.abs(tag.top - title.top) < 8 && tag.left > title.right, glass: getComputedStyle(el).backdropFilter };
      }),
    );
    assert.ok(cards.every((c) => c.width <= 375 && c.radius === '18px' && c.tagBesideTitle && /blur/.test(c.glass)), JSON.stringify(cards));
    assert.match(cards[0].text, /, version 2 Dejan Rešenje .+, 2 working days PDF ready, emailed to .+@.+ Cancelled/);
    assert.match(cards[1].text, /PDF ready, emailed to .+@.+ Archived/);
    await click(page, '[data-testid=decision-row] [data-testid=decision-menu]');
    await page.waitForSelector('[data-testid=decision-download]');
    assert.ok((await sideways(page)) <= 0, 'the menu fits');
    await page.keyboard.press('Escape');
    await waitForToastToClear(page);
    await page.setViewport({ width: 1400, height: 1000 });
  });

  step('a failed PDF reads "Failed: the error" with only the error in red, wrapping in its cell; no ⋯ and Sent "-"', async () => {
    const ws = await api(page, '/workspace');
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ company: { signatoryName: null } }) });
    try {
      const me = (await api(page, '/people/access')).employeeId;
      // A Tuesday in June next year (CD-600): 14 April was Orthodox Good Friday in 2028, and no public holiday falls in June.
      const june = new Date(Date.UTC(Number(year), 5, 9));
      while (june.getUTCDay() !== 2) june.setUTCDate(june.getUTCDate() + 1);
      const day = iso(june);
      const failing = await api(page, '/timeoff/requests', { method: 'POST', body: JSON.stringify({ employeeId: me, type: 'vacation', startDate: day, endDate: day, record: { reason: 'Entered from the paper form', decision: true } }) });
      await eventually(async () => (await api(page, `/timeoff/requests/${failing.id}`)).decision?.status === 'failed', { timeout: 30_000, interval: 500 });
    } finally {
      await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ company: { signatoryName: ws.company.signatoryName } }) });
    }
    await page.goto(`${BASE_URL}/timeoff/decisions?year=${year}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=decision-row][data-status=failed]');
    const failed = await page.$eval('[data-testid=decision-row][data-status=failed]', (el) => {
      const pdf = el.querySelector('[data-testid=decision-pdf]');
      const red = pdf.querySelector('.tod-failed');
      return { pdf: pdf.innerText, red: red?.textContent, redColor: red && getComputedStyle(red).color, pdfColor: getComputedStyle(pdf).color, menu: !!el.querySelector('[data-testid=decision-menu]'), sent: el.querySelector('[data-testid=decision-sent]').textContent, fits: pdf.scrollWidth <= pdf.clientWidth + 1 };
    });
    assert.match(failed.pdf, /^Failed: Company details are missing/);
    assert.match(failed.red, /^Company details are missing/);
    assert.equal(failed.redColor, 'rgb(176, 0, 26)');
    assert.notEqual(failed.pdfColor, failed.redColor, '"Failed:" itself is not red');
    assert.ok(failed.fits, 'the error wraps inside its cell');
    assert.equal(failed.menu, false);
    assert.equal(failed.sent, '-');
  });

  step('the table fits its card from 1024 px up (Working days under the dates, Sent under the PDF at 1024); below that it scrolls sideways with the ⋯ held on the card; the columns stay put when the State chip changes', async () => {
    const fit = () =>
      page.evaluate(() => {
        const scroll = document.querySelector('[data-testid=decisions] .tog-scroll');
        const cols = [...document.querySelectorAll('[data-testid=decisions] thead th')].filter((th) => getComputedStyle(th).display !== 'none');
        const box = scroll.getBoundingClientRect();
        // Every row's ⋯ is inside the card's visible part without scrolling (sticky on its right edge, CD-580 review).
        const menusOnCard = [...document.querySelectorAll('[data-testid=decision-menu]')].every((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.left >= box.left - 1 && r.right <= box.right + 1 && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-testid=decision-menu]') === b;
        });
        return { over: scroll.scrollWidth - scroll.clientWidth, menusOnCard, heads: cols.map((th) => th.textContent), widths: cols.map((th) => Math.round(th.getBoundingClientRect().width)) };
      });
    for (const width of [640, 900, 1024, 1280, 1440]) {
      await page.setViewport({ width, height: 900 });
      await page.goto(`${BASE_URL}/timeoff/decisions?year=${year}`, { waitUntil: 'networkidle0' });
      await rowCount(page, 3);
      const all = await fit();
      if (width >= 1024) assert.ok(all.over <= 0, `no sideways scroll at ${width} px (${all.over})`);
      assert.ok(all.menusOnCard, `every ⋯ is on the card at ${width} px`);
      if (width <= 1024) assert.deepEqual(all.heads, ['Decision', 'Employee', 'Dates', 'PDF', 'State', 'Actions']);
      else assert.deepEqual(all.heads, ['Decision', 'Employee', 'Dates', 'Working days', 'PDF', 'Sent', 'State', 'Actions']);
      // The decision number keeps to one line.
      assert.ok(await page.$$eval('[data-testid=decision-row] .tod-number .tod-wide b', (els) => els.every((el) => el.getClientRects().length === 1)), 'one line per number');
      await page.goto(`${BASE_URL}/timeoff/decisions?year=${year}&state=cancelled`, { waitUntil: 'networkidle0' });
      await rowCount(page, 1);
      assert.deepEqual((await fit()).widths, all.widths, `the columns don't move at ${width} px`);
    }
    await page.setViewport({ width: 1400, height: 1000 });
  });
});
