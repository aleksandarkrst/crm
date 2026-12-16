// Org chart (CD-137, redesigned in glass in CD-588): an owner's org of four levels on the one chart by
// unit, the company node with the CEO the owner sets (CD-225), the filter chips (unit with the units
// inside it and old department/team links, manager direct and including indirect, status, data issues
// under "+ Filter") that the URL restores, a drag that would close a reporting loop refused, Ctrl K
// opening an employee's card, a member's view without Admin chips or dragging, and a phone without
// sideways scrolling. People join by invitation (CD-226): the page has no Add employee or Import.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, clickButton, email, finishOnboarding, newUserWithWorkspace, sidewaysOverflow, signIn, steps, text, useBrowser } from '../lib/harness.mjs';

describe('org structure', () => {
  const browser = useBrowser();
  const step = steps(browser, 'org-structure');
  let page;
  const id = {};
  const dept = {};

  const PERSON = '[data-testid=org-chart-units] [data-testid=org-person]';
  /** Names in the team boxes ("No team" included), top to bottom: the CEO sits in the company node. */
  const unitNames = (p = page) => p.$$eval('[data-testid=org-unit] [data-testid=org-person] .emo-pcard-text b', (els) => els.map((e) => e.textContent));
  const openOrg = async (query = '') => {
    await page.goto(`${BASE_URL}/org${query}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=org-chart-units]');
  };
  /** Waits until the team boxes show exactly these people, in any order. */
  const shows = (names) =>
    page.waitForFunction(
      (want) => {
        const got = [...document.querySelectorAll('[data-testid=org-unit] [data-testid=org-person] .emo-pcard-text b')].map((e) => e.textContent).sort();
        return JSON.stringify(got) === JSON.stringify([...want].sort());
      },
      {},
      names,
    );
  /** Ticks an option in a filter chip's popover and closes it, as a person does. */
  const pick = async (chip, value) => {
    await click(page, `[data-testid=${chip}]`);
    await click(page, `[data-testid=${chip}-pop] [data-testid=filter-option][data-value="${value}"]`);
    await click(page, `[data-testid=${chip}]`);
    await page.waitForFunction((chip) => !document.querySelector(`[data-testid=${chip}-pop]`), {}, chip);
  };
  const card = (who) => api(page, `/people/employees/${who}`);
  /** HTML5 drag and drop, as the browser fires it, from one element onto another. */
  const drag = (from, to) =>
    page.evaluate(
      (from, to) => {
        const source = document.querySelector(from);
        const target = document.querySelector(to);
        if (!source || !target) throw new Error(`drag: ${source ? to : from} not found`);
        const dataTransfer = new DataTransfer();
        const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
        fire(source, 'dragstart');
        fire(target, 'dragenter');
        fire(target, 'dragover');
        fire(target, 'drop');
        fire(source, 'dragend');
      },
      from,
      to,
    );

  step('an owner sets up a four-level org', async () => {
    page = await browser.person('olga');
    await newUserWithWorkspace(page, { label: 'org-olga', name: 'Olga Owner', workspace: 'Org Co' });
    // Units of the default levels Department and Team (CD-226), without leads.
    const [department, team] = await api(page, '/people/org-levels');
    const unit = async (levelId, name, parentId = null) => (await api(page, '/people/org-units', { method: 'POST', body: JSON.stringify({ levelId, name, parentId }) })).unit.id;
    dept.sales = await unit(department.id, 'Sales');
    dept.service = await unit(department.id, 'Service');
    dept.north = await unit(team.id, 'North', dept.sales);
    dept.south = await unit(team.id, 'South', dept.sales);
    // Invited in Settings → Team (the API), which creates their record (CD-226); then their details.
    let n = 0;
    const create = async (key, firstName, lastName, extra) => {
      const { invitation } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(`org-person-${++n}`), role: 'member' }) });
      id[key] = invitation.employeeId;
      await api(page, `/people/employees/${id[key]}`, { method: 'PATCH', body: JSON.stringify({ firstName, lastName, employmentStartDate: '2024-03-01', ...extra }) });
    };
    // Ana → Marko → Ivan → Mila and Sara; Petar without a manager in Service. Unit and manager in
    // one change: both stay as given (the org rules only fill in what a change leaves out).
    await create('ana', 'Ana', 'Petrović', { jobTitle: 'CEO', unitId: dept.sales });
    await create('marko', 'Marko', 'Ilić', { jobTitle: 'Sales director', unitId: dept.north, managerId: id.ana });
    await create('ivan', 'Ivan', 'Jović', { jobTitle: 'Team lead', unitId: dept.north, managerId: id.marko });
    await create('mila', 'Mila', 'Kostić', { jobTitle: 'Sales rep', unitId: dept.north, managerId: id.ivan });
    await create('sara', 'Sara', 'Nikolić', { jobTitle: 'Sales rep', unitId: dept.south, managerId: id.ivan });
    await create('petar', 'Petar', 'Lukić', { jobTitle: 'Technician', unitId: dept.service });
    id.olga = (await api(page, '/people/access')).employeeId;
  });

  step('Employees opens "Org chart", its sidebar page (CD-521, CD-590); the chart shows everyone by unit', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    // Each module has its own sidebar (CD-223): Org chart is in Employees' glass sidebar (CD-590).
    await page.waitForSelector('[data-testid=crm-sidebar] .gs-nav-row');
    assert.equal(await page.$('[data-testid=crm-sidebar] a[href="/org"]'), null, 'not in the CRM sidebar');
    // The CRM's glass sidebar has no switcher button (CD-530): its mark goes Home, whose Employees tile opens it.
    await click(page, '[data-testid=crm-sidebar] a.gs-home');
    await click(page, '[data-testid=home-modules] [data-module=employees]');
    await page.waitForFunction(() => location.pathname === '/org');
    await page.waitForSelector('[data-testid=employees-sidebar] a.gs-nav-row.on[href="/org"]');
    await page.waitForFunction((sel) => document.querySelectorAll(sel).length === 7, {}, PERSON);
    // Each unit with its own people, then the units inside it (CD-226); "No team" last.
    const boxes = await page.$$eval('[data-testid=org-unit]', (els) => els.map((e) => [e.querySelector('.emo-uname').textContent, [...e.querySelectorAll('[data-testid=org-person] .emo-pcard-text b')].map((b) => b.textContent)]));
    assert.deepEqual(boxes, [
      ['Sales', ['Ana Petrović']],
      ['North', ['Marko Ilić', 'Ivan Jović', 'Mila Kostić']],
      ['South', ['Sara Nikolić']],
      ['Service', ['Petar Lukić']],
      ['No team', ['Olga Owner']],
    ]);
    // North and South hang inside Sales: in the branch below its box.
    assert.ok(await page.$(`.emo-branch:has(> [data-unit="${dept.sales}"]) > .emo-kids [data-testid=org-unit][data-unit="${dept.north}"]`));
    // Data issues for Admins: Petar has no manager. A person card shows the name and the job title once.
    assert.equal((await page.$$(`[data-testid=org-person][data-employee="${id.petar}"] [data-testid=org-issue]`)).length, 1);
    assert.equal(await page.$eval(`[data-testid=org-person][data-employee="${id.petar}"] .emo-pcard-text`, (e) => e.innerText.replace(/\s+/g, ' ')), 'Petar Lukić Technician');
    // One way to search (the top bar): no search field on the page. Create, the legend and zoom are there.
    assert.equal(await page.$('[data-testid=org] input'), null);
    await page.waitForSelector('[data-testid=org-create]');
    await page.waitForSelector('[data-testid=org-legend]');
    await page.waitForSelector('[data-testid=org-zoom-fit]');
  });

  step('the company node shows the workspace; the owner sets the CEO, who sits there and not in a department', async () => {
    await page.waitForSelector('[data-testid=org-company]');
    assert.equal(await page.$eval('[data-testid=org-company-name]', (e) => e.textContent), 'Org Co');
    assert.match(await page.$eval('[data-testid=org-company]', (e) => e.textContent), /No CEO set/);
    // The units branch from the company node.
    const [company, firstUnit] = await page.evaluate(() => [document.querySelector('[data-testid=org-company]').getBoundingClientRect().bottom, document.querySelector('[data-testid=org-unit]').getBoundingClientRect().top]);
    assert.ok(firstUnit > company, 'units below the company');

    await click(page, '[data-testid=org-set-ceo]');
    await page.type('[data-testid=org-ceo-picker] input', 'petrovic');
    await click(page, `[data-testid=org-ceo-picker] [data-testid=org-picker-item][data-value="${id.ana}"]`);
    await page.waitForSelector(`[data-testid=org-company] [data-testid=org-person][data-employee="${id.ana}"]`);
    assert.match(await page.$eval('[data-testid=org-set-ceo]', (e) => e.textContent), /Change CEO/);
    const sales = await page.$$eval(`[data-testid=org-unit][data-unit="${dept.sales}"] [data-testid=org-person]`, (els) => els.map((p) => p.dataset.employee));
    assert.ok(!sales.includes(id.ana), 'the CEO is not repeated in Sales');
    // Saved as a workspace setting: still there after a reload, and the CEO is no "No manager" issue.
    let saved = null;
    for (let i = 0; i < 40 && !saved; i++) {
      saved = (await api(page, '/workspace')).ceoEmployeeId === id.ana;
      if (!saved) await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(saved, 'ceoEmployeeId saved');
    // Without a reload (CD-519): the CEO's "No manager" warning goes from the chart once the save is in.
    await page.waitForFunction((ana) => !document.querySelector(`[data-testid=org-person][data-employee="${ana}"] [data-testid=org-issue]`), { timeout: 5000 }, id.ana);
    // Setting the CEO fills in missing managers (CD-228): Petar, alone in Service (no lead), now reports to the CEO.
    assert.equal((await card(id.petar)).managerId, id.ana);
    assert.ok(!(await card(id.ana)).hr.dataIssues.includes('no_manager'));
    await openOrg();
    await page.waitForSelector(`[data-testid=org-company] [data-testid=org-person][data-employee="${id.ana}"]`);
  });

  step('filters: unit (with the units inside it), old department links, manager direct and including indirect', async () => {
    await openOrg(`?unit=${dept.sales}`);
    // Sales and the teams inside it; Ana is the CEO, in the company node.
    await shows(['Marko Ilić', 'Ivan Jović', 'Mila Kostić', 'Sara Nikolić']);
    assert.equal(await page.$eval('[data-testid=org-filter-unit] .fr-chip-val', (e) => e.textContent), 'Sales');
    // The Unit chip lists each unit by its path.
    await click(page, '[data-testid=org-filter-unit]');
    assert.deepEqual(await page.$$eval('[data-testid=org-filter-unit-pop] [data-testid=filter-option] .fr-opt-text', (els) => els.map((e) => e.textContent)), ['Any', 'Sales', 'Sales › North', 'Sales › South', 'Service']);
    await click(page, '[data-testid=org-filter-unit]');
    await pick('org-filter-unit', dept.service);
    await page.waitForFunction((service) => new URLSearchParams(location.search).get('unit')?.includes(service), {}, dept.service);
    await shows(['Marko Ilić', 'Ivan Jović', 'Mila Kostić', 'Sara Nikolić', 'Petar Lukić']);
    await click(page, '[data-testid=org-filter-clear]');
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('unit'));
    await shows(['Marko Ilić', 'Ivan Jović', 'Mila Kostić', 'Sara Nikolić', 'Petar Lukić', 'Olga Owner']);
    // Links from before CD-226 still work: departments and teams became units.
    await openOrg(`?dept=${dept.sales}&team=${dept.north}`);
    await shows(['Marko Ilić', 'Ivan Jović', 'Mila Kostić']);
    await openOrg(`?manager=${id.marko}`);
    await shows(['Ivan Jović']);
    // The scope is in the Manager chip once a manager is chosen (CD-225).
    await click(page, '[data-testid=org-filter-manager]');
    await click(page, '[data-testid=org-filter-scope] [data-value=indirect]');
    await shows(['Ivan Jović', 'Mila Kostić', 'Sara Nikolić']);
    assert.equal(await page.$eval('[data-testid=org-filter-manager] .fr-chip-val', (e) => e.textContent), 'Marko Ilić, all reports');
    await click(page, '[data-testid=org-filter-manager]');

    // Data issues are an Admin's chip under "+ Filter"; Status is always there. The URL restores them.
    await openOrg();
    assert.equal(await page.$('[data-testid=org-filter-issues]'), null, 'Data issues waits under + Filter');
    await click(page, '[data-testid=org-filter-add]');
    await click(page, '[data-testid=org-filter-add-issues]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-filter-add-pop]'));
    await pick('org-filter-issues', 'no_manager');
    await page.waitForFunction(() => new URLSearchParams(location.search).get('issues') === 'no_manager');
    // The CEO (Ana) is not "No manager", and Petar got the CEO when she was set (CD-228); Olga has no unit, so she keeps none.
    await shows(['Olga Owner']);
    await pick('org-filter-status', 'inactive');
    await page.waitForFunction(() => new URLSearchParams(location.search).get('status') === 'active,leaving,inactive');
    await page.reload({ waitUntil: 'networkidle0' });
    await shows(['Olga Owner']);
    assert.equal(await page.$eval('[data-testid=org-filter-issues] .fr-chip-val', (e) => e.textContent), 'No manager');
    assert.equal(await page.$eval('[data-testid=org-filter-status] .fr-chip-val', (e) => e.textContent), 'Active, Leaving, Inactive');
    await click(page, '[data-testid=org-filter-clear]');
    await page.waitForFunction(() => location.search === '');
    await shows(['Marko Ilić', 'Ivan Jović', 'Mila Kostić', 'Sara Nikolić', 'Petar Lukić', 'Olga Owner']);
  });

  step('a drag that would close a reporting loop is refused and nothing changes', async () => {
    await openOrg();
    // Mila as Marko's manager would close Marko → Mila → Ivan → Marko.
    await drag(`[data-testid=org-person][data-employee="${id.marko}"]`, `[data-testid=org-person][data-employee="${id.mila}"]`);
    await page.waitForSelector('[data-testid=org-boss-dialog]');
    assert.equal(await page.$eval('[data-testid=org-boss-dialog] h2', (e) => e.textContent), 'Make Mila Kostić the manager of Marko Ilić?');
    await click(page, '[data-testid=org-boss-save]');
    await page.waitForSelector('[data-testid=org-boss-dialog] [data-testid=org-dialog-error]');
    assert.match(await page.$eval('[data-testid=org-dialog-error]', (e) => e.textContent), /loop: Marko Ilić → Mila Kostić → Ivan Jović → Marko Ilić/);
    await clickButton(page, 'Back');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-boss-dialog]'));
    assert.equal((await card(id.marko)).managerId, id.ana);
  });

  step('an Admin exports the people the filters match from the ⋯, with personal details if ticked', async () => {
    await openOrg();
    await click(page, '[data-testid=org-more]');
    await click(page, '[data-testid=org-more-menu] [data-testid=org-export]');
    await page.waitForSelector('[data-testid=org-export-dialog]');
    assert.match(await page.$eval('[data-testid=org-export-dialog]', (e) => e.innerText), /Exports the 7 employees the filters match./);
    // Personal details and bank accounts come from the audited export endpoint.
    await click(page, '[data-testid=org-export-personal]');
    await click(page, '[data-testid=org-export-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-export-dialog]'));
    await page.waitForFunction(() => /Exported 7 employees/.test(document.querySelector('.toast')?.textContent ?? ''));
  });

  step('Ctrl K finds an employee without accents and opens their card', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await page.keyboard.down('Control');
    await page.keyboard.press('k');
    await page.keyboard.up('Control');
    await page.waitForSelector('[data-testid=palette-input]');
    await page.type('[data-testid=palette-input]', 'petrovic');
    await page.waitForSelector('[data-kind=employee]');
    assert.match(await page.$eval('[data-kind=employee]', (e) => e.textContent), /Ana Petrović/);
    await page.keyboard.press('Enter');
    await page.waitForFunction((ana) => location.pathname === `/people/${ana}`, {}, id.ana);
  });

  step('a member sees the chart without Admin chips, warnings, Create, Export or dragging', async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('org-mia'), role: 'member' }) });
    const mia = await browser.person('mia');
    await mia.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(mia, email('org-mia'), 'Mia Member');
    await clickButton(mia, 'Accept and join');
    await finishOnboarding(mia);
    await mia.goto(`${BASE_URL}/org`, { waitUntil: 'networkidle0' });
    await mia.waitForFunction((sel) => document.querySelectorAll(sel).length === 8, {}, PERSON);
    assert.ok((await unitNames(mia)).includes('Mia Member'));
    for (const admin of ['org-filter-add', 'org-filter-issues', 'org-filter-account', 'org-create', 'org-more', 'org-issue', 'org-legend', 'unit-menu', 'unit-add-person', 'org-set-ceo']) {
      assert.equal(await mia.$(`[data-testid=${admin}]`), null, `no ${admin} for a member`);
    }
    assert.equal(await mia.$('[data-testid=org-person][draggable=true]'), null, 'nothing to drag');
    await click(mia, '[data-testid=org-filter-status]');
    const statuses = await mia.$$eval('[data-testid=org-filter-status-pop] [data-testid=filter-option] .fr-opt-text', (els) => els.map((e) => e.textContent.trim()));
    assert.deepEqual(statuses, ['Active', 'Leaving']);
    assert.doesNotMatch(await text(mia), /Mar 2024|2024-03-01/, 'no start dates of others');
  });

  step('a phone gets the indented list and no sideways scrolling', async () => {
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await openOrg();
    await page.waitForSelector('[data-testid=org-chart-units].emo-list');
    assert.deepEqual(await sidewaysOverflow(page), [], 'nothing runs off the screen at 375 px');
    assert.ok((await unitNames()).includes('Marko Ilić'));
    // No dragging on a phone: the note says where to move people instead.
    assert.equal(await page.$('[data-testid=org-person][draggable=true]'), null);
    assert.match(await text(page), /add people from a team's ⋯ menu/);
    await page.setViewport({ width: 1400, height: 1100 });
  });
});
