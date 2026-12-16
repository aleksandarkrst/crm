// Organization levels and units (CD-226; departments and teams before, CD-138; glass in CD-588): an
// Admin names the levels Sector, Department and Team in Settings → Employees, creates a Sector, a
// Department in it and a Team in that from the Org chart's Create menu (each lead reports to the lead
// above, the top one to the CEO), changes a lead from the unit's ⋯ menu and sees the derived manager,
// drags a person onto another person and onto a unit, adds people and renames a unit, and filters by
// unit. The chart branches from the company node; a level with units can't be removed; the ⋯ menu
// fits a phone.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, confirmGlass, email, signIn, createWorkspace, steps, useBrowser, waitForToastToClear, sidewaysOverflow } from '../lib/harness.mjs';

describe('org levels and units', () => {
  const browser = useBrowser();
  const step = steps(browser, 'org-units');
  let page;
  const id = {};
  const unit = {};

  // Invited in Settings → Team (the API), which creates their record (CD-226); then their names.
  const person = async (firstName, lastName) => {
    const { invitation } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(`ou-${firstName}-${lastName}`.toLowerCase()), role: 'member' }) });
    await api(page, `/people/employees/${invitation.employeeId}`, { method: 'PATCH', body: JSON.stringify({ firstName, lastName, employmentStartDate: '2024-03-01' }) });
    return invitation.employeeId;
  };
  const employee = (employeeId) => api(page, `/people/employees/${employeeId}`);
  const unitId = async (name) => (await api(page, '/people/org-units')).find((u) => u.name === name).id;
  const openOrg = async (query = '') => {
    await page.goto(`${BASE_URL}/org${query}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=org-chart-units], [data-testid=org-no-units]');
  };
  const box = (unitId) => `[data-testid=org-unit][data-unit="${unitId}"]`;
  /** Picks a person in a glass person field (a button that opens a searchable list); returns the ids it offered. */
  const pickPerson = async (field, employeeId) => {
    await click(page, `[data-testid=${field}]`);
    await page.waitForSelector(`[data-testid=${field}-pop] [data-testid=org-picker-item]`);
    const offered = await page.$$eval(`[data-testid=${field}-pop] [data-testid=org-picker-item]`, (els) => els.map((e) => e.dataset.value));
    await click(page, `[data-testid=${field}-pop] [data-testid=org-picker-item][data-value="${employeeId}"]`);
    await page.waitForFunction((field) => !document.querySelector(`[data-testid=${field}-pop]`), {}, field);
    return offered;
  };
  /** An item of a unit's ⋯ menu. */
  const unitMenu = async (unitId, item) => {
    await click(page, `${box(unitId)} [data-testid=unit-menu]`);
    await click(page, `[data-testid=unit-menu-list] [data-testid=unit-menu-${item}]`);
  };
  const levelNames = () => page.$$eval('[data-testid=org-level-row]', (els) => els.map((e) => e.dataset.name));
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
  /** "New <level>" from the Org chart's Create menu: name, the unit it is in (by path), the lead. */
  const create = async (level, name, { parent = null, lead = null } = {}) => {
    await click(page, '[data-testid=org-create]');
    await click(page, `[data-testid="org-create-${level}"]`);
    await page.type('[data-testid=unit-create-name]', name);
    if (parent) {
      // The units load with the sheet: wait for the one to pick.
      await click(page, '[data-testid=unit-create-parent]');
      await page.waitForFunction((label) => [...document.querySelectorAll('[role=option]')].some((o) => o.textContent.trim() === label), {}, parent);
      await page.evaluate((label) => [...document.querySelectorAll('[role=option]')].find((o) => o.textContent.trim() === label).click(), parent);
    }
    // The CEO sits in the company node: never offered as a unit's lead.
    if (lead) assert.ok(!(await pickPerson('unit-create-lead', lead)).includes(id.ceo), 'the CEO is not offered as a lead');
    await click(page, '[data-testid=unit-create-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=unit-create-save]'));
    return unitId(name);
  };

  step('an Admin with six people', async () => {
    page = await browser.person('dora');
    await page.goto(BASE_URL, { waitUntil: 'networkidle0' });
    await signIn(page, email('ou-dora'), 'Dora Director');
    await createWorkspace(page, 'Units Co');
    id.dora = (await api(page, '/people/access')).employeeId;
    id.ceo = await person('Cira', 'Ceo');
    id.sara = await person('Sara', 'Sector');
    id.lena = await person('Lena', 'Lead');
    id.ivo = await person('Ivo', 'Team');
    id.bo = await person('Bo', 'Member');
    id.nina = await person('Nina', 'Member');
  });

  step('Settings → Employees: the levels become Sector, Department and Team', async () => {
    await page.goto(`${BASE_URL}/settings/employees`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=org-level-row]');
    assert.deepEqual(await levelNames(), ['Department', 'Team']);
    /** Renames a level inline: Enter saves. */
    const rename = async (from, to) => {
      const name = `[data-testid=org-level-row][data-name="${from}"] [data-testid=org-level-name]`;
      await page.$eval(name, (el) => el.select());
      await page.type(name, to);
      await page.keyboard.press('Enter');
      await page.waitForSelector(`[data-testid=org-level-row][data-name="${to}"]`);
      await waitForToastToClear(page);
    };
    /** "Add level" adds "New level" at the bottom (CD-524: no name field), renamed after. */
    const add = async (as) => {
      const before = (await levelNames()).length;
      await click(page, '[data-testid=org-level-add]');
      await page.waitForFunction((n) => document.querySelectorAll('[data-testid=org-level-row]').length === n, {}, before + 1);
      await page.waitForSelector('[data-testid=org-level-row][data-name="New level"]');
      await waitForToastToClear(page);
      await rename('New level', as);
    };
    // Renamed inline (Team → Squad), removed when it has no units (only the lowest level can be).
    await rename('Team', 'Squad');
    await click(page, '[data-testid=org-level-row][data-name=Squad] [data-testid=org-level-remove]');
    assert.equal(await confirmGlass(page), 'Remove the level Squad?');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=org-level-row]').length === 1);
    await waitForToastToClear(page);
    // Levels can't be moved any more (CD-524): Sector goes on top by renaming, the rest are added below.
    await rename('Department', 'Sector');
    await add('Department');
    await add('Team');
    assert.deepEqual(await levelNames(), ['Sector', 'Department', 'Team']);
    assert.deepEqual(
      (await api(page, '/people/org-levels')).map((l) => [l.name, l.position]),
      [
        ['Sector', 1],
        ['Department', 2],
        ['Team', 3],
      ],
    );
  });

  step('Create → New sector with a lead: in a CEO-only org the lead reports to the CEO', async () => {
    await api(page, '/workspace', { method: 'PATCH', body: JSON.stringify({ ceoEmployeeId: id.ceo }) });
    await openOrg();
    // No units yet: the card says so, and Create is the one way in (it has one entry per level).
    await page.waitForSelector('[data-testid=org-no-units]');
    assert.equal(await page.$('[data-testid=org-no-units] button'), null, 'no button of its own');
    await click(page, '[data-testid=org-create]');
    assert.deepEqual(await page.$$eval('[data-testid=org-create-menu] [data-testid^=org-create-]', (els) => els.map((e) => e.textContent)), ['New sector', 'New department', 'New team']);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-create-menu]'));
    unit.commercial = await create('Sector', 'Commercial', { lead: id.sara });
    const sara = await employee(id.sara);
    assert.equal(sara.unitId, unit.commercial, 'the lead joins the unit');
    assert.equal(sara.managerId, id.ceo, 'and reports to the CEO');
    assert.deepEqual(sara.leadsUnit, { id: unit.commercial, name: 'Commercial' });
  });

  step('a Department inside it and a Team inside that: each lead reports to the lead above', async () => {
    unit.sales = await create('Department', 'Sales', { parent: 'Commercial', lead: id.lena });
    unit.north = await create('Team', 'North', { parent: 'Commercial › Sales', lead: id.ivo });
    assert.equal((await employee(id.lena)).managerId, id.sara);
    const ivo = await employee(id.ivo);
    assert.deepEqual([ivo.unitId, ivo.managerId], [unit.north, id.lena]);
  });

  step('the chart branches from the company node: Sector → Department → Team, each lead once on top', async () => {
    await openOrg();
    const branch = (u) => `.emo-branch:has(> ${box(u)})`;
    const north = `.emo-top > ${branch(unit.commercial)} > .emo-kids > ${branch(unit.sales)} > .emo-kids > ${branch(unit.north)} > ${box(unit.north)}`;
    await page.waitForSelector(north);
    assert.equal(await page.$eval(`${north} .emo-ulevel`, (e) => e.textContent), 'Team');
    assert.equal(await page.$eval(`${north} [data-testid=org-person].lead`, (e) => e.dataset.employee), id.ivo);
    assert.equal((await page.$$(`[data-testid=org-person][data-employee="${id.ivo}"]`)).length, 1, 'Ivo once');
    // Add people only where no unit hangs below; a Sector's ⋯ menu adds a Department inside it.
    assert.ok(await page.$(`${box(unit.north)} [data-testid=unit-add-person]`));
    assert.equal(await page.$(`${box(unit.commercial)} [data-testid=unit-add-person]`), null);
    await click(page, `${box(unit.commercial)} [data-testid=unit-menu]`);
    assert.deepEqual(await page.$$eval('[data-testid=unit-menu-list] [data-testid^=unit-menu-]', (els) => els.map((e) => e.textContent)), ['Add department inside', 'Change lead', 'Rename', 'Move', 'Delete']);
    await page.keyboard.press('Escape');
    // The units hang below the company node, which holds the CEO.
    const [company, top] = await page.evaluate(() => [document.querySelector('[data-testid=org-company]').getBoundingClientRect().bottom, document.querySelector('.emo-top [data-testid=org-unit]').getBoundingClientRect().top]);
    assert.ok(top > company, 'units below the company');
    await page.waitForSelector(`[data-testid=org-company] [data-testid=org-person][data-employee="${id.ceo}"]`);
  });

  step("a unit's ⋯ menu changes the lead: the sheet shows who they will report to, and applies it", async () => {
    unit.service = (await api(page, '/people/org-units', { method: 'POST', body: JSON.stringify({ levelId: (await api(page, '/people/org-levels'))[1].id, name: 'Service' }) })).unit.id;
    await openOrg();
    await unitMenu(unit.service, 'lead');
    assert.ok(!(await pickPerson('unit-lead', id.nina)).includes(id.ceo), 'the CEO is not offered as a lead');
    await page.waitForSelector('[data-testid=unit-lead-preview]');
    assert.match(await page.$eval('[data-testid=unit-lead-preview]', (e) => e.textContent), /Nina Member will report to Cira Ceo\./);
    await click(page, '[data-testid=unit-lead-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=unit-lead-dialog]'));
    const nina = await employee(id.nina);
    assert.deepEqual([nina.unitId, nina.managerId], [unit.service, id.ceo]);
    await page.waitForSelector(`${box(unit.service)} [data-testid=org-person].lead[data-employee="${id.nina}"]`);
  });

  step('dragging a person onto a person makes them the manager; the sheet says which team they move to', async () => {
    await openOrg();
    await page.waitForSelector(`[data-testid=org-person][data-employee="${id.bo}"]`);
    await drag(`[data-testid=org-person][data-employee="${id.bo}"]`, `[data-testid=org-person][data-employee="${id.ivo}"]`);
    await page.waitForSelector('[data-testid=org-boss-dialog]');
    const dialog = await page.$eval('[data-testid=org-boss-dialog]', (e) => e.textContent);
    assert.match(dialog, /Make Ivo Team the manager of Bo Member\?/);
    assert.match(dialog, /Bo Member moves to Commercial › Sales › North\./);
    await click(page, '[data-testid=org-boss-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-boss-dialog]'));
    const bo = await employee(id.bo);
    assert.deepEqual([bo.managerId, bo.unitId], [id.ivo, unit.north]);
    await page.waitForSelector(`${box(unit.north)} [data-testid=org-person][data-employee="${id.bo}"]`);
  });

  step('… and a lead dropped on another person stays in the team they lead', async () => {
    await drag(`[data-testid=org-person][data-employee="${id.nina}"]`, `[data-testid=org-person][data-employee="${id.lena}"]`);
    await page.waitForSelector('[data-testid=org-boss-dialog]');
    assert.match(await page.$eval('[data-testid=org-boss-dialog]', (e) => e.textContent), /Nina Member stays in their team\./);
    await click(page, '[data-testid=org-boss-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-boss-dialog]'));
    const nina = await employee(id.nina);
    assert.deepEqual([nina.managerId, nina.unitId], [id.lena, unit.service]);
  });

  step("dropping a person on a team moves them; the sheet shows the Team and Manager change", async () => {
    await openOrg();
    await page.waitForSelector(`[data-testid=org-person][data-employee="${id.dora}"]`);
    await drag(`[data-testid=org-person][data-employee="${id.dora}"]`, box(unit.sales));
    await page.waitForSelector('[data-testid=org-move-dialog]');
    const sheet = await page.$eval('[data-testid=org-move-dialog]', (e) => e.innerText);
    assert.match(sheet, /Move Dora Director to Commercial › Sales\?/);
    assert.match(sheet, /Lena Lead becomes their manager\./);
    assert.match(sheet, /Team\s+No team\s+Commercial › Sales/);
    await click(page, '[data-testid=org-move-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-move-dialog]'));
    const dora = await employee(id.dora);
    assert.deepEqual([dora.unitId, dora.managerId], [unit.sales, id.lena]);
  });

  step('the Unit filter: a unit takes in the units inside it', async () => {
    await openOrg();
    await click(page, '[data-testid=org-filter-unit]');
    assert.deepEqual(await page.$$eval('[data-testid=org-filter-unit-pop] [data-testid=filter-option] .fr-opt-text', (els) => els.map((e) => e.textContent)), ['Any', 'Commercial', 'Commercial › Sales', 'Commercial › Sales › North', 'Service']);
    await click(page, `[data-testid=org-filter-unit-pop] [data-testid=filter-option][data-value="${unit.sales}"]`);
    await page.waitForFunction((sales) => new URLSearchParams(location.search).get('unit') === sales, {}, unit.sales);
    // Lena, Dora (Sales), Ivo and Bo (North).
    await page.waitForFunction(() => {
      const ids = [...document.querySelectorAll('[data-testid=org-unit] [data-testid=org-person]')].map((e) => e.dataset.employee);
      return ids.length === 4;
    });
    const ids = await page.$$eval('[data-testid=org-unit] [data-testid=org-person]', (els) => els.map((e) => e.dataset.employee).sort());
    assert.deepEqual(ids, [id.lena, id.dora, id.ivo, id.bo].sort());
  });

  step("the Person page's Team shows the team in its parent; a level with units can't be removed", async () => {
    await page.goto(`${BASE_URL}/people/${id.bo}`, { waitUntil: 'networkidle0' });
    // An Admin edits it with the Team picker (CD-589): "North in Sales".
    await page.waitForFunction(() => /North in Sales/.test(document.querySelector('[data-testid=emp-work] [data-testid=emp-team]')?.textContent ?? ''));
    await page.goto(`${BASE_URL}/settings/employees`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=org-level-row][data-name=Team]');
    // The lowest level has units: no Remove, an "In use" badge instead (CD-524).
    assert.equal(await page.$('[data-testid=org-level-row][data-name=Team] [data-testid=org-level-remove]'), null);
    assert.match(await page.$eval('[data-testid=org-level-row][data-name=Team]', (el) => el.textContent), /In use/);
  });

  step("a team's Add people moves people in; its ⋯ menu renames it", async () => {
    await openOrg();
    await click(page, `${box(unit.service)} [data-testid=unit-add-person]`);
    await page.waitForSelector('[data-testid=unit-add-dialog]');
    // Its own people are not offered; the rest show their title and team.
    assert.equal(await page.$(`[data-testid=unit-add-candidate][data-employee="${id.nina}"]`), null);
    await page.type('[data-testid=unit-add-search]', 'bo');
    await click(page, `[data-testid=unit-add-candidate][data-employee="${id.bo}"]`);
    assert.equal(await page.$eval('[data-testid=unit-add-save]', (e) => e.textContent), 'Add 1 person');
    await click(page, '[data-testid=unit-add-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=unit-add-dialog]'));
    const bo = await employee(id.bo);
    assert.deepEqual([bo.unitId, bo.managerId], [unit.service, id.nina]);

    await unitMenu(unit.service, 'rename');
    await page.$eval('[data-testid=unit-rename-name]', (el) => el.select());
    await page.type('[data-testid=unit-rename-name]', 'Field service');
    await click(page, '[data-testid=unit-rename-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=unit-rename-dialog]'));
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent === 'Field service', {}, `${box(unit.service)} .emo-uname`);
  });

  step('the units can be set up on a phone', async () => {
    await page.setViewport({ width: 375, height: 800 });
    await openOrg();
    // Create is a + on the filter row, level with the first chip, not on a line of its own.
    const [chip, plus] = await page.evaluate(() => ['.emo-filters > *', '[data-testid=org-create]'].map((s) => document.querySelector(s).getBoundingClientRect().top));
    assert.equal(plus, chip, 'Create stays on the filter row');
    assert.equal(await page.$eval('[data-testid=org-create]', (e) => [e.textContent.trim(), e.getAttribute('aria-label')].join('|')), '|Create');
    await click(page, `[data-testid=org-unit][data-unit="${unit.commercial}"] [data-testid=unit-menu]`);
    // On a phone people are added from the ⋯ menu (there is no dragging).
    await page.waitForSelector('[data-testid=unit-menu-addPeople]');
    await page.waitForSelector('[data-testid=unit-menu-rename]');
    // The glass shell clips overflow, so look for what sticks out rather than at scrollWidth (CD-590).
    assert.deepEqual(await sidewaysOverflow(page), [], 'nothing runs off the screen at 375 px');
    await page.setViewport({ width: 1400, height: 1100 });
  });

  step(`dragging a unit's lead to another team asks "Change the lead?" first; Continue moves them`, async () => {
    await openOrg();
    await page.waitForSelector(`${box(unit.north)} [data-testid=org-person].lead[data-employee="${id.ivo}"]`);
    await drag(`[data-testid=org-person][data-employee="${id.ivo}"]`, box(unit.service));
    await page.waitForSelector('[data-testid=org-move-dialog]');
    await click(page, '[data-testid=org-move-save]');
    // The server refuses to move a lead silently: the glass ask stacks over the sheet with its message.
    await page.waitForSelector('[data-testid=org-ask]');
    const ask = await page.$eval('[data-testid=org-ask]', (e) => e.innerText);
    assert.match(ask, /Change the lead?/);
    assert.match(ask, /Ivo Team is lead of North/);
    await click(page, '[data-testid=org-ask] button::-p-text(Continue)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=org-move-dialog]') && !document.querySelector('[data-testid=org-ask]'));
    const ivo = await employee(id.ivo);
    assert.equal(ivo.unitId, unit.service);
    assert.equal((await api(page, '/people/org-units')).find((u) => u.id === unit.north).leadEmployeeId, null, 'North has no lead now');
  });
});
