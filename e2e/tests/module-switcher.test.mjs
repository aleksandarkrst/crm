// The module and workspace switcher (CD-214) and modules as separate apps (CD-223): each module has
// its own glass sidebar (the CRM since CD-530, Projects CD-564, Timesheet CD-571, Time off CD-576,
// Employees CD-590), without a switcher button, "More" or Settings; Ctrl+J opens the switcher there
// (Workspace settings has no sidebar since CD-524, Profile settings since CD-525); picking
// navigates, locked modules do nothing; Escape and an outside click close it; it switches and
// creates workspaces. CD-279: Workspace settings is a tile (owners and admins; members don't see
// it, CD-523), modules turned off for a workspace say "Not in this workspace" (Employees is always
// on, CD-590), and switching workspace lands on Home (CD-288).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// Visit plans and Reports are switched off for now (CD-522); these steps come back with the flag.
import { VISIT_PLANS_ENABLED } from '../../frontend/src/lib/features.ts';
import { api, BASE_URL, click, clickButton, email, finishOnboarding, newUserWithWorkspace, RUN, signIn, steps, useBrowser, waitForToastToClear, sidewaysOverflow } from '../lib/harness.mjs';

const POP = '[data-testid=module-switcher-pop]';
const LOGO = '[data-testid=module-switcher]';
const MORE = '[data-testid=sidebar-more]';
const CRM_SIDEBAR = '[data-testid=crm-sidebar]';
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true };
// The CRM's glass sidebar (CD-530): its mark goes Home (no Home row), and the Calendar is "Meetings".
const CRM_PAGES = ['Overview', 'Today', 'Companies', 'Pipeline', ...(VISIT_PLANS_ENABLED ? ['Visit plans'] : []), 'Contacts', 'Products', 'Meetings', ...(VISIT_PLANS_ENABLED ? ['Reports'] : [])];
// Home is the rail's first item in every other module (CD-288).
// Projects is in the glass shell (CD-564): its pages, without Home (its mark goes Home).
const PROJECTS_PAGES = ['Projects', 'Tasks', 'Work orders'];
// Timesheet too since CD-571.
const TIMESHEET_PAGES = ['Timesheet', 'Approvals'];
// And Time off since CD-576: the owner's pages (Decisions only in a Serbian workspace).
const TIMEOFF_PAGES = ['My time off', 'Approvals', 'Timeline', 'Balances'];
// Workforce split into Employees, Timesheet and Time off (CD-521); Employees is in the glass shell since CD-590 (Org structure is now Org chart).
const EMPLOYEES_PAGES = ['Team', 'Org chart', "Today's status"];
const EMPLOYEES_SIDEBAR = '[data-testid=employees-sidebar]';

describe('module and workspace switcher', () => {
  const browser = useBrowser();
  const step = steps(browser, 'module-switcher');
  const firstWorkspace = `Switch Studio ${RUN}`;
  const secondWorkspace = `Second Switch ${RUN}`;
  let page;

  /** The modules as { id, current, locked, sub } in grid order. */
  const modules = () =>
    page.$$eval(`${POP} [data-module]`, (els) =>
      els.map((el) => ({
        id: el.getAttribute('data-module'),
        current: el.getAttribute('aria-current') === 'true',
        locked: el.getAttribute('aria-disabled') === 'true',
        sub: el.querySelector('.mod-desc').textContent.trim(),
      })),
    );
  /** In Employees: its glass sidebar with its pages (CD-590), and no switcher button, "More" or old sidebar. */
  const inEmployees = async (p = page, pages = EMPLOYEES_PAGES) => {
    await p.waitForFunction((sel, pages) => [...document.querySelectorAll(`${sel} .gs-nav-row .label`)].map((el) => el.textContent).join() === pages.join(), {}, EMPLOYEES_SIDEBAR, pages);
    assert.equal(await p.$(LOGO), null, 'no switcher button in Employees');
    assert.equal(await p.$(MORE), null, 'no "More" in Employees');
    assert.equal(await p.$('.app-sidebar'), null, 'no module sidebar in Employees');
  };
  /** In the CRM: its glass sidebar with its pages, and no switcher button, "More", Settings link or old sidebar (CD-530). */
  const inCrm = async () => {
    await page.waitForSelector(`${CRM_SIDEBAR} .gs-nav-row`);
    assert.deepEqual(await page.$$eval(`${CRM_SIDEBAR} .gs-nav-row .label`, (els) => els.map((el) => el.textContent)), CRM_PAGES);
    assert.equal(await page.$(LOGO), null, 'no switcher button in the CRM');
    assert.equal(await page.$(MORE), null, 'no "More" in the CRM');
    assert.equal(await page.$(`${CRM_SIDEBAR} a[href^="/settings"]`), null, 'no Settings in the CRM sidebar');
    assert.equal(await page.$('.app-sidebar'), null, 'no module sidebar in the CRM');
  };
  const closed = () => page.waitForFunction((sel) => !document.querySelector(sel), {}, POP);
  /** In this workspace: a glass sidebar says so, or Home's workspace switcher (Home has no sidebar, CD-288). */
  const inWorkspace = (name) =>
    page.waitForFunction(
      (name) => (document.querySelector('.gs-side .gs-side-who')?.textContent ?? document.querySelector('[data-testid=home-workspace]')?.textContent ?? '').includes(name),
      {},
      name,
    );
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-module') ?? document.activeElement?.getAttribute('data-testid'));
  const ctrlJ = async (p = page) => {
    await p.keyboard.down('Control');
    await p.keyboard.press('j');
    await p.keyboard.up('Control');
  };
  /**
   * The glass modules have no switcher button (CD-530, CD-590): Ctrl+J opens the switcher there. After a switch inside
   * the app pass the new screen's `heading`: the URL changes first and the old screen's h1 stays a moment before the
   * Loading screen replaces it (Team → Org chart keeps the same sidebar), so a bare `h1` can be the one about to go.
   */
  const openFromCrm = async (p = page, heading) => {
    // The page's heading comes with its screen, which can still be loading after a module switch.
    const h1 = heading ? (await p.waitForFunction((text) => [...document.querySelectorAll('h1')].find((el) => el.textContent === text), {}, heading)).asElement() : await p.waitForSelector('h1');
    await h1.click();
    await ctrlJ(p);
    await p.waitForSelector(POP);
  };

  step('sets up a workspace', async () => {
    page = await browser.person('maja');
    await newUserWithWorkspace(page, { label: 'modsw', name: 'Maja Modules', workspace: firstWorkspace });
  });

  step('the CRM, Projects, Timesheet, Time off and Employees have glass sidebars; in Employees Ctrl+J opens the switcher with Employees marked', async () => {
    await page.goto(BASE_URL + '/companies', { waitUntil: 'networkidle0' });
    await waitForToastToClear(page);
    await inCrm();
    assert.equal(await page.$eval(`${CRM_SIDEBAR} a.gs-nav-row.on[aria-current=page] .label`, (el) => el.textContent), 'Companies');
    await page.goto(BASE_URL + '/projects', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=projects-sidebar] .gs-nav-row');
    assert.deepEqual(await page.$$eval('[data-testid=projects-sidebar] .gs-nav-row .label', (els) => els.map((el) => el.textContent)), PROJECTS_PAGES);
    assert.equal(await page.$(LOGO), null, 'no switcher button in Projects');
    assert.equal(await page.$('.app-sidebar'), null, 'no module sidebar in Projects');
    // Timesheet is in the glass shell too (CD-571): its two pages, the logo tile goes Home.
    await page.goto(BASE_URL + '/timesheet', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=timesheet-sidebar] .gs-nav-row');
    assert.deepEqual(await page.$$eval('[data-testid=timesheet-sidebar] .gs-nav-row .label', (els) => els.map((el) => el.textContent)), TIMESHEET_PAGES);
    assert.equal(await page.$(LOGO), null, 'no switcher button in Timesheet');
    assert.equal(await page.$('.app-sidebar'), null, 'no module sidebar in Timesheet');
    // Time off too (CD-576): its pages, My time off the current one.
    await page.goto(BASE_URL + '/timeoff', { waitUntil: 'networkidle0' });
    await page.waitForFunction((pages) => [...document.querySelectorAll('[data-testid=timeoff-sidebar] .gs-nav-row .label')].map((el) => el.textContent).join() === pages.join(), {}, TIMEOFF_PAGES);
    assert.equal(await page.$eval('[data-testid=timeoff-sidebar] a.gs-nav-row.on[aria-current=page] .label', (el) => el.textContent), 'My time off');
    assert.equal(await page.$(LOGO), null, 'no switcher button in Time off');
    assert.equal(await page.$('.app-sidebar'), null, 'no module sidebar in Time off');
    // Employees too since CD-590: Team, Org chart and Today's status.
    await page.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
    await inEmployees();
    assert.equal(await page.$eval(`${EMPLOYEES_SIDEBAR} a.gs-nav-row.on[aria-current=page] .label`, (el) => el.textContent), 'Team');
    await openFromCrm();
    const rows = await modules();
    assert.deepEqual(
      rows.map((m) => m.id),
      ['crm', 'projects', 'employees', 'timesheet', 'timeoff', 'settings', 'planning', 'finance', 'reporting'],
    );
    assert.deepEqual(rows.find((m) => m.current)?.id, 'employees');
    // One workspace: no workspace row, its name next to "Modules".
    assert.equal(await page.$(`${POP} .mod-ws-row`), null);
    assert.ok((await page.$eval(`${POP} .mod-label-ws`, (el) => el.textContent)).includes(firstWorkspace));
    // Modules that aren't built yet are locked; an owner opens Workspace settings.
    assert.deepEqual(
      rows.filter((m) => m.locked).map((m) => [m.id, m.sub]),
      [
        ['planning', 'Coming soon'],
        ['finance', 'Coming soon'],
        ['reporting', 'Coming soon'],
      ],
    );
  });

  step('picking Employees opens Org chart with its own glass sidebar; picking CRM opens its glass sidebar', async () => {
    await click(page, `${POP} [data-module=employees]`);
    await page.waitForFunction(() => location.pathname === '/org');
    await closed();
    await inEmployees();
    // Org chart's own screen, not Team's heading on its way out (the v1.0.7 promote failed on that).
    await openFromCrm(page, 'Org chart');
    assert.equal((await modules()).find((m) => m.current)?.id, 'employees');
    await click(page, `${POP} [data-module=crm]`);
    await page.waitForFunction(() => location.pathname === '/pipeline');
    // The URL changes first; the sidebar follows once the screen has loaded (a transition).
    await page.waitForSelector(`${CRM_SIDEBAR} a.gs-nav-row.on[href="/pipeline"]`);
    await closed();
    await inCrm();
  });

  step('an employee card is Employees; Workspace and Profile settings have no module sidebar', async () => {
    const { employeeId } = await api(page, '/people/access');
    assert.ok(employeeId, 'the owner has an employee card');
    await page.goto(`${BASE_URL}/people/${employeeId}`, { waitUntil: 'networkidle0' });
    await inEmployees();
    assert.equal(await page.$(`${EMPLOYEES_SIDEBAR} a[href^="/settings"]`), null, 'no Settings in the Employees sidebar');
    await page.goto(BASE_URL + '/settings', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => location.pathname.startsWith('/settings/'));
    // Workspace settings is an area of its own, without a module sidebar (CD-524).
    await page.waitForSelector('[data-testid=settings-nav]');
    assert.equal(await page.$('.app-sidebar'), null, 'no module sidebar on Settings');
    // So is Profile settings, in the same glass shell (CD-525).
    await page.goto(BASE_URL + '/profile', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=account-nav]');
    assert.equal(await page.$('.app-sidebar'), null, 'no module sidebar on Profile settings');
    await page.goto(BASE_URL + '/today', { waitUntil: 'networkidle0' });
    await inCrm();
  });

  step('locked modules are not clickable', async () => {
    await page.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    await inEmployees();
    await openFromCrm();
    await click(page, `${POP} [data-module=planning]`);
    assert.ok(await page.$(POP), 'still open');
    assert.equal(new URL(page.url()).pathname, '/org', 'still on Org chart');
  });

  step('Escape closes it; an outside click closes it', async () => {
    await page.keyboard.press('Escape');
    await closed();
    await openFromCrm();
    // The popover opens beside the sidebar: click the empty part of the sidebar, below its pages.
    await page.mouse.click(48, 950);
    await closed();
    assert.equal(new URL(page.url()).pathname, '/org');
  });

  step('Ctrl+J opens it in the CRM too; arrow keys move between the modules', async () => {
    await page.goto(BASE_URL + '/overview', { waitUntil: 'networkidle0' });
    await page.click('h1');
    await ctrlJ();
    await page.waitForSelector(POP);
    assert.equal(await focused(), 'crm', 'the current module has focus');
    await page.keyboard.press('ArrowRight');
    assert.equal(await focused(), 'projects');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'timesheet');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'settings');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'finance');
    await page.keyboard.press('Enter');
    assert.ok(await page.$(POP), 'a locked module does nothing on Enter');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await focused(), 'timeoff');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.pathname === '/timeoff');
    await closed();
  });

  step('creates a second workspace from the switcher', async () => {
    await page.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    await inEmployees();
    await openFromCrm();
    await click(page, `${POP} [data-testid=workspace-row]`);
    await page.waitForSelector(`${POP} [data-testid=workspace-list]`);
    const items = await page.$$eval(`${POP} [data-workspace]`, (els) => els.map((el) => ({ name: el.getAttribute('data-workspace'), current: el.getAttribute('aria-current') === 'true', sub: el.querySelector('.mod-desc')?.textContent })));
    assert.deepEqual(items, [{ name: firstWorkspace, current: true, sub: '1 member' }]);
    await clickButton(page, 'New workspace');
    await page.type('input[placeholder="Workspace name"]', secondWorkspace);
    await clickButton(page, 'Create workspace');
    await inWorkspace(secondWorkspace);
    const me = await api(page, '/me');
    assert.equal(me.tenants.length, 2);
  });

  step('with two workspaces the row shows the current one and switches back', async () => {
    await page.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    await inEmployees();
    await openFromCrm();
    const row = await page.waitForSelector(`${POP} .mod-ws-row`);
    assert.match(await row.evaluate((el) => el.textContent), new RegExp(`Workspace${secondWorkspace}Switch ›`));
    await row.click();
    const items = await page.$$eval(`${POP} [data-workspace]`, (els) => els.map((el) => ({ name: el.getAttribute('data-workspace'), current: el.getAttribute('aria-current') === 'true' })));
    assert.deepEqual(
      items,
      [
        { name: firstWorkspace, current: false },
        { name: secondWorkspace, current: true },
      ].sort((a, b) => a.name.localeCompare(b.name)),
    );
    // Back to the modules, then over again.
    await clickButton(page, '‹ Modules');
    await page.waitForSelector(`${POP} [data-module]`);
    await click(page, `${POP} .mod-ws-row`);
    await click(page, `${POP} [data-workspace="${firstWorkspace}"]`);
    await inWorkspace(firstWorkspace);
  });

  /** Sets a workspace's modules through the API, as its owner (whichever workspace is open). */
  const setModules = (tenantName, modules) =>
    page.evaluate(
      async (tenantName, modules) => {
        const auth = { Authorization: 'Bearer ' + localStorage.getItem('crm.devToken') };
        const me = await (await fetch('/api/me', { headers: auth })).json();
        const t = me.tenants.find((x) => x.name === tenantName);
        const res = await fetch('/api/workspace', { method: 'PATCH', headers: { ...auth, 'X-Tenant-Id': t.id, 'Content-Type': 'application/json' }, body: JSON.stringify({ modules }) });
        if (!res.ok) throw new Error('PATCH /workspace ' + res.status);
      },
      tenantName,
      modules,
    );

  step('switching workspace lands on its Home, whatever module you were in (CD-288)', async () => {
    // Employees is always on (CD-590): the API refuses a list without it.
    await setModules(secondWorkspace, ['crm', 'employees']);
    await page.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    await inEmployees();
    await openFromCrm();
    await click(page, `${POP} .mod-ws-row`);
    await click(page, `${POP} [data-workspace="${secondWorkspace}"]`);
    await inWorkspace(secondWorkspace);
    await page.waitForSelector('[data-testid=home-modules]');
    assert.equal(new URL(page.url()).pathname, '/');
    assert.deepEqual(await page.$$eval('[data-testid=home-modules] [data-module]', (els) => els.map((el) => el.dataset.module)), ['crm', 'employees', 'settings']);
  });

  step('modules turned off show "Not in this workspace"; Settings → Modules turns them on (CD-318)', async () => {
    // Only the CRM and Employees are on here; the CRM has no switcher button (CD-530): Ctrl+J opens the switcher.
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await openFromCrm();
    const rows = await modules();
    assert.deepEqual(
      rows.filter((m) => m.locked && m.sub === 'Not in this workspace').map((m) => m.id),
      ['projects', 'timesheet', 'timeoff', 'planning', 'finance', 'reporting'],
    );
    await click(page, `${POP} [data-module=settings]`);
    await page.waitForFunction(() => location.pathname.startsWith('/settings'));
    // Modules is a section of General (CD-524); turning one on needs no confirm.
    await click(page, '[data-testid=settings-nav] [data-section=general]');
    await page.waitForSelector('[data-testid=workspace-modules]');
    await click(page, '[data-testid=workspace-modules] [data-module=projects] [role=switch]');
    await page.waitForFunction(async () => (await (await fetch('/api/workspace', { headers: { Authorization: 'Bearer ' + localStorage.getItem('crm.devToken'), 'X-Tenant-Id': localStorage.getItem('crm.tenantId') } })).json()).modules.includes('projects'));
    // Settings has no sidebar, so no switcher button (CD-524): its "current" tile can't be checked there.
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await openFromCrm();
    assert.equal((await modules()).find((m) => m.id === 'projects').locked, false, 'Projects opens now');
    await page.keyboard.press('Escape');
    await closed();
  });

  step("a workspace with only Employees that opens: its Home shows it; Home's own switcher goes back (CD-288, CD-590)", async () => {
    // Employees is always on (CD-590), so a workspace always has a module that opens.
    await setModules(firstWorkspace, ['planning', 'finance', 'employees']);
    await page.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    await inEmployees();
    await openFromCrm();
    await click(page, `${POP} .mod-ws-row`);
    await click(page, `${POP} [data-workspace="${firstWorkspace}"]`);
    await inWorkspace(firstWorkspace);
    await page.waitForSelector('[data-testid=home-modules]');
    assert.equal(new URL(page.url()).pathname, '/');
    assert.deepEqual(await page.$$eval('[data-testid=home-modules] [data-module]', (els) => els.map((el) => el.dataset.module)), ['employees', 'settings']);
    await setModules(firstWorkspace, ['planning', 'crm', 'projects', 'employees', 'timesheet', 'timeoff', 'finance', 'reporting']);
    // Home's workspace switcher: the workspaces, the current one ticked; picking one opens its Home.
    await click(page, '[data-testid=home-workspace]');
    const rows = await page.$$eval('.home-menu [role=menuitemradio]', (els) => els.map((el) => [el.querySelector('.home-menu-text span').textContent, el.getAttribute('aria-checked')]));
    assert.deepEqual(rows, [[firstWorkspace, 'true'], [secondWorkspace, 'false']].sort((a, b) => a[0].localeCompare(b[0])));
    await click(page, `.home-menu [role=menuitemradio]::-p-text(${secondWorkspace})`);
    await page.waitForFunction((name) => document.querySelector('[data-testid=home-workspace]')?.textContent.includes(name), {}, secondWorkspace);
    await page.waitForSelector('[data-testid=home-modules]');
  });

  step("a member doesn't see Workspace settings in the switcher or the sidebar (CD-523)", async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('modsw-member'), role: 'member' }) });
    const member = await browser.person('modsw-member');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('modsw-member'), 'Mo Member');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    // In the CRM (Ctrl+J, CD-530) and in Employees (Ctrl+J and its glass sidebar, CD-590).
    await member.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await openFromCrm(member);
    await member.waitForSelector(`${POP} [data-module=crm]`);
    assert.equal(await member.$(`${POP} [data-module=settings]`), null, 'no Workspace settings tile');
    await member.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    // A member sees the Org chart only: Team is for Admins, Today's status for managers.
    await inEmployees(member, ['Org chart']);
    await openFromCrm(member);
    await member.waitForSelector(`${POP} [data-module=crm]`);
    assert.equal(await member.$(`${POP} [data-module=settings]`), null, 'no Workspace settings tile');
    assert.equal(await member.$(`${EMPLOYEES_SIDEBAR} a[href^="/settings"]`), null, 'no Settings in the sidebar');
    // Every module back on for the steps after.
    await setModules(secondWorkspace, ['planning', 'crm', 'projects', 'employees', 'timesheet', 'timeoff', 'finance', 'reporting']);
    await page.reload({ waitUntil: 'networkidle0' });
  });

  step('on a phone Employees and Time off have a row of icons above the page, no bottom bar and no sideways scroll; the switcher opens on screen', async () => {
    await page.setViewport(PHONE);
    // Employees is in the glass shell since CD-590, Time off since CD-576: no module has the bottom bar now.
    for (const [path, sidebar] of [
      ['/org', EMPLOYEES_SIDEBAR],
      ['/timeoff', '[data-testid=timeoff-sidebar]'],
    ]) {
      await page.goto(BASE_URL + path, { waitUntil: 'networkidle0' });
      await page.waitForSelector(`${sidebar} .gs-nav-row`);
      assert.equal(await page.$('[data-testid=nav-more]'), null, `no bottom bar on ${path}`);
      // Glass pages clip overflow, so look for what sticks out rather than at scrollWidth (CD-590).
      assert.deepEqual(await sidewaysOverflow(page), [], `nothing on ${path} runs off the screen`);
    }
    await page.goto(BASE_URL + '/org', { waitUntil: 'networkidle0' });
    await openFromCrm();
    const box = await page.$eval(POP, (el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), width: window.innerWidth };
    });
    assert.ok(box.left >= 0 && box.right <= box.width, `the switcher is on screen: ${JSON.stringify(box)}`);
    await page.keyboard.press('Escape');
    await closed();
    await page.setViewport({ width: 1400, height: 1100 });
  });

  step('Ctrl+J opens the switcher on screen in the CRM, where a click picks a module', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await openFromCrm();
    const box = await page.$eval(POP, (el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: window.innerWidth };
    });
    assert.ok(box.left >= 0 && box.right <= box.width && box.top >= 0, `the switcher is on screen: ${JSON.stringify(box)}`);
    await click(page, `${POP} [data-module=projects]`);
    await page.waitForFunction(() => location.pathname === '/projects');
    await closed();
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
