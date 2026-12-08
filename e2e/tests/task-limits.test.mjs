// People and hours (CD-147 TC 5, 6, 10): the card under Details with stand-in hours (POST
// /api/dev/tasks/:id/hours until time entries), the Used bar's levels, "over" in red, the inline
// limit edit (Enter saves, Escape cancels) with its history row, and a limit set while assigning.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, newUserWithWorkspace, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

describe('task limits', () => {
  const browser = useBrowser();
  const step = steps(browser, 'task-limits');
  let page;
  let task;
  let me;
  let crew;

  const logHours = (hours) => api(page, `/dev/tasks/${task.id}/hours`, { method: 'POST', body: JSON.stringify({ employeeId: me, hours }) });
  const level = () => page.$eval(`[data-testid=hours-row][data-employee="${me}"] [data-testid=used-bar]`, (el) => el.getAttribute('data-level'));
  // People and hours is checked in the page's own font and in the widest common sans: Verdana (Windows, macOS) or
  // DejaVu Sans (Linux, where CI's Chrome falls back; it cut "Approved" and "Remaining" at 1024 px in the v1.0.4
  // promote while the page fitted on Windows). A layout that holds in both holds wherever the tests run.
  const fonts = ['the page font', "Verdana, 'DejaVu Sans', sans-serif"];
  const eachFont = async (check) => {
    for (const font of fonts) {
      const tag = font === fonts[0] ? null : await page.addStyleTag({ content: `:root, .gs, .gs-tokens { --gs-font: ${font} !important; }` });
      await check(font);
      await tag?.evaluate((el) => el.remove());
    }
  };
  const reopen = async () => {
    // People and hours is a tab of the task page since CD-566.
    await page.goto(BASE_URL + '/tasks/' + task.id + '?tab=people', { waitUntil: 'networkidle0' });
    await page.waitForSelector(`[data-testid=hours-row][data-employee="${me}"]`);
  };

  step('sets up a task with the owner on it, limit 10 h', async () => {
    page = await browser.person('lina');
    await newUserWithWorkspace(page, { label: 'limits', name: 'Lina Limits', workspace: 'Limits Co' });
    me = (await api(page, '/people/access')).employeeId;
    // An invited colleague (no account yet): listed in the org chart, so the picker offers them.
    await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: `crew-${Date.now()}@example.test`, role: 'member' }) });
    crew = (await api(page, '/people/employees')).employees.find((e) => e.id !== me).id;
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Delta Engines' }) });
    const [type] = await api(page, '/project-types');
    const project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Engine overhaul', projectTypeId: type.id, companyId: company.id }) });
    task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Overhaul engine 2' }) });
    await api(page, `/tasks/${task.id}/assignees`, { method: 'POST', body: JSON.stringify({ employeeIds: [me], hourLimits: { [me]: 10 } }) });
  });

  step('the Used bar: neutral at 7.75 of 10, amber at 8, red at 10 (TC 6)', async () => {
    await logHours(7.75);
    await reopen();
    assert.equal(await level(), 'neutral');
    await logHours(0.25);
    await reopen();
    assert.equal(await level(), 'amber');
    await logHours(2);
    await reopen();
    assert.equal(await level(), 'red');
    assert.match(await page.$eval('[data-testid=hours-total]', (el) => el.textContent), /Total10 h10 h0 h0 h/);
  });

  step('the lead edits the limit inline: Escape cancels, Enter saves; 8 h with 10.5 logged is "2.5 h over" (TC 5, TC 10)', async () => {
    await logHours(0.5);
    await reopen();
    await click(page, `[data-testid=hours-row][data-employee="${me}"] [data-testid=limit-edit]`);
    await page.$eval('[data-testid=limit-input]', (el) => el.select());
    await page.type('[data-testid=limit-input]', '7.3');
    await page.waitForFunction(() => document.querySelector('[data-testid=people-hours]')?.textContent.includes('Use steps of 0.25 h'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid=limit-edit]');
    await waitForToastToClear(page);
    await click(page, `[data-testid=hours-row][data-employee="${me}"] [data-testid=limit-edit]`);
    await page.$eval('[data-testid=limit-input]', (el) => el.select());
    await page.type('[data-testid=limit-input]', '8');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=hours-remaining]')?.textContent === '2.5 h over');
    const color = await page.$eval('[data-testid=hours-remaining]', (el) => getComputedStyle(el).color);
    // The glass red (CD-566).
    assert.equal(color, 'rgb(215, 0, 21)');
    await click(page, '[data-testid=task-tab-activity]');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=change-row]')].some((r) => r.textContent.includes('Hour limit for Lina Limits: 10 h → 8 h')));
    await click(page, '[data-testid=task-tab-people]');
    await page.waitForSelector(`[data-testid=hours-row][data-employee="${me}"]`);
  });

  step('"Add people" stays the same button while the hours load (CD-575)', async () => {
    // The v1.0.4 promote clicked "Add people" while the tab was loading; the hours arrived, the
    // card was rebuilt around a new button and the click hit the old one. A slow hours read makes
    // that moment certain here.
    await click(page, '[data-testid=task-tab-activity]');
    let release;
    const held = new Promise((resolve) => (release = resolve));
    const slow = (req) => {
      if (req.isInterceptResolutionHandled()) return;
      if (req.method() === 'GET' && req.url().endsWith(`/api/tasks/${task.id}/hours`)) return void held.then(() => req.continue());
      void req.continue();
    };
    await page.setRequestInterception(true);
    page.on('request', slow);
    try {
      await click(page, '[data-testid=task-tab-people]');
      await page.waitForFunction(() => document.querySelector('[data-testid=people-hours]')?.textContent.includes('Loading'));
      const add = await page.waitForSelector('[data-testid=people-add]');
      release();
      await page.waitForSelector(`[data-testid=hours-row][data-employee="${me}"]`);
      assert.ok(await add.evaluate((el) => el.isConnected), '"Add people" was replaced when the hours arrived');
      await add.dispose();
    } finally {
      release();
      page.off('request', slow);
      await page.setRequestInterception(false);
    }
  });

  step('assigning someone asks for their limit; a wrong one stops it', async () => {
    await click(page, '[data-testid=people-add]');
    await page.waitForSelector(`[data-testid=assign-list] label[data-employee="${crew}"]`);
    await click(page, `[data-testid=assign-list] label[data-employee="${crew}"] input`);
    await page.waitForSelector('[data-testid=assign-limit]');
    await page.type('[data-testid=assign-limit]', '0.1');
    await page.waitForFunction(() => document.querySelector('[data-testid=assign-submit]')?.disabled);
    await page.$eval('[data-testid=assign-limit]', (el) => el.select());
    await page.type('[data-testid=assign-limit]', '6');
    await click(page, '[data-testid=assign-submit]');
    await page.waitForFunction((id) => document.querySelector(`[data-testid=hours-row][data-employee="${id}"]`)?.textContent.includes('6 h'), {}, crew);
    // Both have a limit: the task limit is their sum.
    await page.waitForFunction(() => document.querySelector('[data-testid=hours-total]')?.textContent.startsWith('Total14 h'));
  });

  step("the limits can't add up to more than the estimate: 2 h on a 1.75 h estimate is refused (CD-566)", async () => {
    const t = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: task.projectId, name: 'Calibrate the sensor', estimateHours: 1.75 }) });
    await page.goto(BASE_URL + '/tasks/' + t.id + '?tab=people', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=people-add]');
    await page.waitForSelector(`[data-testid=assign-list] label[data-employee="${crew}"]`);
    await click(page, `[data-testid=assign-list] label[data-employee="${crew}"] input`);
    // Checkboxes on the Projects pages are the module blue (CD-566 local check).
    assert.equal(await page.$eval(`[data-testid=assign-list] label[data-employee="${crew}"] input`, (el) => getComputedStyle(el).backgroundColor), 'rgb(21, 80, 184)');
    await page.type('[data-testid=assign-limit]', '2');
    await page.waitForFunction(() => document.querySelector('[data-testid=assign-limit-help]')?.textContent.trim() === 'Limits add up to 2 h, more than the 1.75 h estimate.');
    assert.ok(await page.$eval('[data-testid=assign-submit]', (el) => el.disabled), 'Assign waits for a limit within the estimate');
    await page.$eval('[data-testid=assign-limit]', (el) => el.select());
    await page.type('[data-testid=assign-limit]', '1.5');
    await page.waitForFunction(() => document.querySelector('[data-testid=assign-room]')?.textContent.startsWith('0.25 h left to share'));
    await click(page, '[data-testid=assign-submit]');
    await page.waitForFunction((id) => document.querySelector(`[data-testid=hours-row][data-employee="${id}"]`)?.textContent.includes('1.5 h'), {}, crew);
    // The inline edit says the same, and Enter doesn't save it.
    // Opening a limit moves no column (fixed widths, CD-566 local check).
    const columns = () => page.$$eval('[data-testid=people-hours] th', (els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    const before = await columns();
    await click(page, `[data-testid=hours-row][data-employee="${crew}"] [data-testid=limit-edit]`);
    assert.deepEqual(await columns(), before);
    await page.$eval('[data-testid=limit-input]', (el) => el.select());
    await page.type('[data-testid=limit-input]', '2');
    await page.waitForFunction(() => document.querySelector('[data-testid=limit-error]')?.textContent === 'Limits add up to 2 h, more than the 1.75 h estimate.');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.waitForFunction((id) => document.querySelector(`[data-testid=hours-row][data-employee="${id}"] [data-testid=limit-edit]`)?.textContent === '1.5 h', {}, crew);
    // An estimate below the limits set is refused, and the field goes back.
    await waitForToastToClear(page);
    await page.$eval('[data-testid=task-estimate]', (el) => el.select());
    await page.type('[data-testid=task-estimate]', '1');
    await page.$eval('[data-testid=task-estimate]', (el) => el.blur());
    await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('The limits on this task add up to 1.5 h. Lower them first, or keep the estimate at 1.5 h or more.')));
    await page.waitForFunction(() => document.querySelector('[data-testid=task-estimate]')?.value === '1.75');
  });

  step('People and hours fits its card from 1024 px up, a limit open too: Used and the × in view (CD-566 staging QA)', async () => {
    // At 1280 px the table scrolled inside its card and hid Used and the ×. 1181 px is the narrowest main column
    // (the side column starts there); phones may still scroll inside the card. One row without a limit (the default):
    // "No limit" stays on one line in the narrow Limit column (the reviewer's Must on #286: "No / limit" in DejaVu).
    await api(page, `/tasks/${task.id}/assignees/${crew}`, { method: 'PATCH', body: JSON.stringify({ hourLimit: null }) });
    await page.goto(BASE_URL + '/tasks/' + task.id + '?tab=people', { waitUntil: 'networkidle0' });
    await page.waitForSelector(`[data-testid=hours-row][data-employee="${me}"] [data-testid=used-bar]`);
    await page.waitForFunction((id) => document.querySelector(`[data-testid=hours-row][data-employee="${id}"] [data-testid=limit-edit]`)?.textContent === 'No limit', {}, crew);
    const fits = () =>
      page.$eval('[data-testid=people-hours] .cl-scroll', (box) => {
        const right = box.getBoundingClientRect().right + 1;
        const out = [...box.querySelectorAll('[data-testid=hours-row]')].flatMap((row) => [
          ...[...row.querySelectorAll('[data-testid=used-bar], .pj-x-cell button')].filter((el) => el.getBoundingClientRect().right > right).map((el) => el.className),
          ...[...row.querySelectorAll('[data-testid=limit-edit]')]
            .filter((el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size > 1;
            })
            .map((el) => `${el.textContent} wraps`),
        ]);
        return { scrolls: box.scrollWidth > box.clientWidth + 1, out };
      });
    // Every column of CD-566 shows (person, limit, logged, approved, remaining, used): Approved, the first to step out,
    // only goes on the narrowest cards (windows of about 1181 to 1270 px), so it is there at 1024, 1280 and 1366 px
    // (the reviewer's Must on #278). A shown header's text fits inside its column's padding, whole: a word that runs
    // into the padding or past the column is "cut" (the v1.0.4 promote; scrollWidth alone missed a word in the padding).
    const headers = () =>
      page.$$eval('[data-testid=people-hours] th', (ths) =>
        ths
          .filter((th) => th.textContent && getComputedStyle(th).visibility === 'visible' && th.getBoundingClientRect().width > 0)
          .map((th) => {
            const style = getComputedStyle(th);
            const box = th.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(th);
            const text = range.getBoundingClientRect();
            const cut = text.left < box.left + parseFloat(style.paddingLeft) - 0.5 || text.right > box.right - parseFloat(style.paddingRight) + 0.5;
            return cut ? `${th.textContent} (cut)` : th.textContent;
          }),
      );
    const all = ['Person', 'Limit', 'Logged', 'Approved', 'Remaining', 'Used'];
    const before = page.viewport();
    await eachFont(async (font) => {
      for (const width of [1024, 1100, 1181, 1200, 1240, 1270, 1280, 1366, 1400, 1600]) {
        await page.setViewport({ width, height: 900 });
        assert.deepEqual(await fits(), { scrolls: false, out: [] }, `${width} px, ${font}`);
        const shown = await headers();
        if (width >= 1181 && width <= 1270) assert.deepEqual(shown.filter((h) => h !== 'Approved'), all.filter((h) => h !== 'Approved'), `${width} px headers, ${font}`);
        else assert.deepEqual(shown, all, `${width} px headers, ${font}`);
        await click(page, `[data-testid=hours-row][data-employee="${me}"] [data-testid=limit-edit]`);
        await page.waitForSelector('[data-testid=limit-input]');
        assert.deepEqual(await fits(), { scrolls: false, out: [] }, `${width} px, a limit open, ${font}`);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('[data-testid=limit-input]'));
      }
    });
    await page.setViewport(before);
  });

  step('a long name breaks only between words, never inside one, from 1024 px up (CD-566 staging QA)', async () => {
    // At 1280 px "Aleksandar Krstic" broke as "Aleksand / ar Krstic". A Serbian name with a long surname and a long job
    // title: every word of the name stays on one line, and the name and the title stay inside the Person cell (not cut,
    // not over the Limit column). A name of one word longer than the column (an invite named after its email, the
    // reviewer on #281) may wrap inside the word, but stays inside the cell too.
    await api(page, `/people/employees/${crew}`, { method: 'PATCH', body: JSON.stringify({ firstName: 'Aleksandar', lastName: 'Radosavljević', jobTitle: 'Senior infrastructure project coordinator' }) });
    await api(page, `/people/employees/${me}`, { method: 'PATCH', body: JSON.stringify({ firstName: 'Aleksandarkrstic1987', lastName: 'Aleksandarkrstic1987' }) });
    await page.goto(BASE_URL + '/tasks/' + task.id + '?tab=people', { waitUntil: 'networkidle0' });
    await page.waitForFunction((id) => document.querySelector(`[data-testid=hours-row][data-employee="${id}"] b`)?.textContent.startsWith('Aleksandar Radosavljević'), {}, crew);
    await page.waitForFunction((id) => document.querySelector(`[data-testid=hours-row][data-employee="${id}"] b`)?.textContent.startsWith('Aleksandarkrstic1987'), {}, me);
    const wrong = () =>
      page.$$eval('[data-testid=people-hours] [data-testid=hours-row]', (rows) =>
        rows.flatMap((row) => {
          const td = row.querySelector('td');
          const b = td.querySelector('b');
          const sub = td.querySelector('.cp-sub');
          const style = getComputedStyle(td);
          const cell = td.getBoundingClientRect();
          const left = cell.left + parseFloat(style.paddingLeft) - 1;
          const right = cell.right - parseFloat(style.paddingRight) + 1;
          const outside = (r) => r.width > 0 && (r.left < left || r.right > right);
          // A word's own width on one line, to tell a name word that fits the cell from one that can't.
          const probe = document.createElement('span');
          probe.style.cssText = `position: absolute; white-space: nowrap; font: ${getComputedStyle(b).font}`;
          document.body.append(probe);
          const text = b.firstChild;
          const out = [];
          let at = 0;
          for (const word of text.textContent.split(' ')) {
            const range = document.createRange();
            range.setStart(text, at);
            range.setEnd(text, at + word.length);
            const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
            probe.textContent = word;
            // The name's room: from its left edge (after the face) to the cell's right padding.
            const fits = probe.getBoundingClientRect().width <= right - b.getBoundingClientRect().left - 1;
            if (lines.size > 1 && (fits || word === 'Radosavljević')) out.push(`${word} broken`);
            if (outside(range.getBoundingClientRect())) out.push(`${word} cut`);
            at += word.length + 1;
          }
          probe.remove();
          if (sub.textContent && outside(sub.getBoundingClientRect())) out.push(`${sub.textContent} cut`);
          return out;
        }),
      );
    const before = page.viewport();
    await eachFont(async (font) => {
      for (const width of [1024, 1100, 1181, 1200, 1240, 1270, 1280, 1366, 1400, 1440, 1600]) {
        await page.setViewport({ width, height: 900 });
        assert.deepEqual(await wrong(), [], `${width} px, ${font}`);
      }
    });
    await page.setViewport(before);
  });
});
