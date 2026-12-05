// Calendar performance (spec 10.4, CD-211; the week of CD-540): a month with 500 meetings, seeded
// through the API in parallel batches. A busy week of it (about 125 meetings, every day, side by
// side) is opened from the week before (the "next week" arrow, inside the app) and the time from the
// click until the grid shows every meeting of that week is measured in the page with
// performance.now(). The spec's target is under 1 s on a normal connection; CI shares a small
// machine between the database, the API, the UI and the browser, so the budget here is 3 s
// (BUDGET_MS) — a regression guard, not the product target.
// The Table view of the same month pages through them: 500 at a time, then "Load more".
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, createReadyCompany, newUserWithWorkspace, RUN, steps, useBrowser } from '../lib/harness.mjs';

const COUNT = 500;
const BATCH = 25;
const BUDGET_MS = 3_000;

/** The first day of the month `offset` months from now (UTC), YYYY-MM-DD. */
function monthStart(offset) {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
}

describe('calendar performance', () => {
  const browser = useBrowser();
  const step = steps(browser, 'calendar-performance');
  let page;
  let companyId;
  let dealId; // a meeting needs a deal (CD-213)
  // Far enough ahead that nothing else is there; 28 days fit every month.
  const MONTH = monthStart(14);
  /** Meeting `i`: one hour on day 1–28, between 07:00 and 14:00 UTC (the same day in Belgrade). */
  const meeting = (i, prefix = 'Load') => {
    const start = `${MONTH.slice(0, 8)}${String((i % 28) + 1).padStart(2, '0')}T${String(7 + (i % 8)).padStart(2, '0')}:00:00.000Z`;
    return { title: `${prefix} ${i} ${RUN}`, type: 'visit', startsAt: start, endsAt: new Date(Date.parse(start) + 3_600_000).toISOString(), companyId, dealId };
  };
  async function seed(from, to, prefix) {
    for (let i = from; i < to; i += BATCH) {
      const batch = [];
      for (let j = i; j < Math.min(i + BATCH, to); j++) batch.push(meeting(j, prefix));
      await page.evaluate(
        async (bodies) => {
          const headers = { Authorization: 'Bearer ' + localStorage.getItem('crm.devToken'), 'X-Tenant-Id': localStorage.getItem('crm.tenantId') ?? '', 'Content-Type': 'application/json' };
          const res = await Promise.all(bodies.map((body) => fetch('/api/crm/meetings', { method: 'POST', headers, body: JSON.stringify(body) })));
          const bad = res.find((r) => !r.ok);
          if (bad) throw new Error(`POST /api/crm/meetings → ${bad.status} ${await bad.text()}`);
        },
        batch,
      );
    }
  }

  step(`seeds ${COUNT} meetings in one month through the API`, async () => {
    page = await browser.person('perf');
    await newUserWithWorkspace(page, { label: 'calendar-perf', name: 'Pia Performance', workspace: 'Busy Co' });
    companyId = await createReadyCompany(page, `Busy Customer ${RUN}`);
    const funnels = await api(page, '/crm/funnels');
    dealId = (await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Busy opportunity', funnelId: funnels[0].id, companyId }) })).id;
    await seed(0, COUNT, 'Load');
    const { meetings, more } = await api(page, `/crm/meetings?companyId=${companyId}&limit=1000`);
    assert.equal(meetings.length, COUNT);
    assert.equal(more, false);
  });

  step(`a busy week shows all its meetings within ${BUDGET_MS} ms`, async () => {
    // The week of the month's 8th: all seven days fall on days 1 to 28, so every day has meetings.
    const day8 = `${MONTH.slice(0, 8)}08`;
    const monday = new Date(Date.parse(`${day8}T12:00:00Z`) - ((new Date(`${day8}T12:00:00Z`).getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    const week = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${monday}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
    const expected = Array.from({ length: COUNT }, (_, i) => meeting(i)).filter((m) => week.includes(m.startsAt.slice(0, 10))).length;
    const before = new Date(Date.parse(`${monday}T12:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
    await page.goto(`${BASE_URL}/calendar?date=${before}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=time-grid]');

    await page.evaluate(() => {
      window.__perfStart = performance.now();
      document.querySelector('[data-testid=cal-next]').click();
    });
    await page.waitForFunction(
      (count, first) => {
        if (!document.querySelector(`.cal-col[data-day="${first}"]`)) return false;
        if (document.querySelectorAll('[data-testid=time-grid] .cal-block[data-meeting-id]').length !== count) return false;
        window.__perfEnd ??= performance.now();
        return true;
      },
      { timeout: 30_000, polling: 'raf' },
      expected,
      monday,
    );
    const elapsed = await page.evaluate(() => window.__perfEnd - window.__perfStart);
    console.log(`week with ${expected} meetings: data loaded and grid rendered in ${Math.round(elapsed)} ms (budget ${BUDGET_MS} ms)`);
    assert.equal(await page.$$eval('.cal-col', (els) => els.length), 7, 'meetings on Saturday and Sunday bring those days in');
    assert.ok(elapsed < BUDGET_MS, `the week rendered in ${Math.round(elapsed)} ms, over the ${BUDGET_MS} ms budget`);
  });

  step('the table pages through a long list with "Load more"', async () => {
    await seed(COUNT, COUNT + 20, 'Extra');
    const to = `${MONTH.slice(0, 8)}28`;
    await page.goto(`${BASE_URL}/calendar?view=table&from=${MONTH}&to=${to}&company=${companyId}`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=meeting-table] tbody tr').length === 500, { timeout: 15_000 });
    await click(page, '[data-testid=meeting-table-more]');
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid=meeting-table] tbody tr').length === n, { timeout: 15_000 }, COUNT + 20);
    assert.equal(await page.$('[data-testid=meeting-table-more]'), null, 'nothing more to load');
  });
});
