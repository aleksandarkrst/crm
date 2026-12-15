// The Person page (CD-140; one Save for the whole page since CD-225; redesigned by CD-589): a member
// opens their own page, sees it under the Org chart with an Active tag and no Bank account card,
// changes their work phone and address inline and saves once; leaving with unsaved changes asks
// "Discard your changes?" in the glass confirm; they don't see a colleague's personal details and
// can't edit them; someone invited in Settings → Team is on the Org structure with a Pending tag
// (CD-226) and the owner edits several cards with one Save, under Team; the page has no App access,
// History, Roles or "Timesheet required", and its "⋯" menu has no Invite, Link or Unlink (CD-226);
// the owner deactivates someone with a direct report from the "⋯" menu, who moves to the chosen
// manager, and Delete appears only then (back to Team); withdrawing an invitation takes the person
// off the Org structure; on a phone the page fits the screen.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, confirmGlass, createWorkspace, email, eventually, finishOnboarding, setValue, signIn, steps, text, useBrowser, sidewaysOverflow } from '../lib/harness.mjs';

const PHONE = { width: 375, height: 812, isMobile: true, hasTouch: true };

describe('employee card', () => {
  const browser = useBrowser();
  const step = steps(browser, 'employee-card');
  let olga;
  let mia;
  let olgaEmployee;
  let miaEmployee;
  let leaver;
  let report;
  let nova;

  /** The text of an element. */
  const textOf = (page, selector) => page.$eval(selector, (el) => el.textContent);
  /** How far the page scrolls sideways (0 when everything fits). */
  // The Person page is in the glass shell, which clips overflow: list what sticks out instead (CD-590).
  const sideways = (page) => sidewaysOverflow(page);
  /** The value of a card input. */
  const valueOf = (page, selector) => page.$eval(selector, (el) => el.value);
  /** Clicks the card's one Save (highlighted when there are changes) and waits until it is clean again. */
  async function save(page) {
    await page.waitForSelector('[data-testid=emp-save][data-dirty]:not([disabled])');
    await click(page, '[data-testid=emp-save]');
    await page.waitForSelector('[data-testid=emp-save]:not([data-dirty])');
  }
  /** Opens the header's "⋯" menu and picks an item. */
  async function menu(page, item) {
    await click(page, '[data-testid=emp-menu]');
    await click(page, `[role=menu] [role=menuitem]::-p-text(${item})`);
  }
  /** The "⋯" menu's items in order, "---" for the separator before the red ones (CD-589). */
  const menuItems = async (page) => {
    await click(page, '[data-testid=emp-menu]');
    await page.waitForSelector('[role=menu] [role=menuitem]');
    const items = await page.$$eval('[role=menu] [role=menuitem], [role=menu] [role=separator]', (els) => els.map((b) => (b.getAttribute('role') === 'separator' ? '---' : b.textContent.trim())));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[role=menu]'));
    return items;
  };
  /** Picks the option starting with `label` in a glass Dropdown (people read "Name, Job title"). */
  async function choose(page, testId, label) {
    await click(page, `[data-testid=${testId}]`);
    await page.waitForSelector('.gs-menu [role=option]');
    const found = await page.evaluate((label) => {
      const opt = [...document.querySelectorAll('.gs-menu [role=option]')].find((el) => el.textContent.trim() === label || el.textContent.trim().startsWith(label + ','));
      opt?.click();
      return !!opt;
    }, label);
    assert.ok(found, `no option "${label}" in ${testId}`);
    await page.waitForFunction(() => !document.querySelector('.gs-menu [role=option]'));
  }
  /** Types a date (dd.mm.yyyy) into a glass date field and leaves it (CD-568). */
  async function typeDate(page, testId, ddmmyyyy) {
    await click(page, `[data-testid=${testId}-input]`);
    await page.keyboard.down('Control');
    await page.keyboard.press('a');
    await page.keyboard.up('Control');
    await page.type(`[data-testid=${testId}-input]`, ddmmyyyy);
    await page.keyboard.press('Tab');
  }
  /** The labels of a card's rows, in order. */
  const rowLabels = (page, card) => page.$$eval(`[data-testid=${card}] .emr-row > .emr-k`, (els) => els.map((el) => el.textContent.trim()));
  /** Invites `label`'s address in Settings → Team (the API), which creates their record (CD-226); fills `fields` on it. */
  async function invited(label, fields = {}) {
    const { invitation } = await api(olga, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email(label), role: 'member' }) });
    assert.ok(invitation.employeeId, 'the invitation made an employee record');
    if (Object.keys(fields).length) await api(olga, `/people/employees/${invitation.employeeId}`, { method: 'PATCH', body: JSON.stringify(fields) });
    return invitation.employeeId;
  }

  step('an owner and a member share a workspace', async () => {
    olga = await browser.person('olga');
    await olga.goto(BASE_URL, { waitUntil: 'networkidle0' });
    await signIn(olga, email('card-olga'), 'Olga Owner');
    await createWorkspace(olga, 'Card Co');
    const { token } = await api(olga, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('card-mia'), role: 'member' }) });
    mia = await browser.person('mia');
    await mia.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(mia, email('card-mia'), 'Mia Member');
    await click(mia, 'button::-p-text(Accept and join)');
    await finishOnboarding(mia);
    olgaEmployee = (await api(olga, '/people/access')).employeeId;
    miaEmployee = (await api(mia, '/people/access')).employeeId;
    assert.ok(olgaEmployee && miaEmployee, 'both are employees');
  });

  step('the member opens their own card', async () => {
    await mia.goto(`${BASE_URL}/people/${miaEmployee}`, { waitUntil: 'networkidle0' });
    await mia.waitForSelector('[data-testid=emp-name]');
    assert.equal(await textOf(mia, '[data-testid=emp-name]'), 'Mia Member');
    // One status tag from the account (CD-589); the page sits under the Org chart for a member.
    assert.equal(await textOf(mia, '[data-testid=emp-status]'), 'Active');
    assert.match(await textOf(mia, '.cp-crumb'), /^Org chart/);
    assert.equal(await mia.$('[data-testid=emp-account]'), null, 'no account line');
    // No Bank account card (CD-589); their personal details on the Personal tab (CD-361).
    await mia.waitForSelector('[data-testid=employee-timeoff]');
    assert.equal(await mia.$('[data-testid=emp-bank]'), null, 'no bank account card');
    assert.equal(await mia.$('[data-testid=emp-personal]'), null, 'personal details are not on Overview');
    await mia.waitForSelector('[data-testid=emp-tab-personal]');
    // Nothing to save yet.
    await mia.waitForSelector('[data-testid=emp-save][disabled]');
  });

  step('they change their work phone and address inline, then one Save', async () => {
    // Only the phone is theirs to change; the job title isn't an input.
    await mia.waitForSelector('[data-testid=emp-work] input[name=workPhone]');
    assert.equal(await mia.$('[data-testid=emp-work] input[name=jobTitle]'), null, 'job title is read-only');
    await setValue(mia, '[data-testid=emp-work] input[name=workPhone]', '+381 64 123 4567');
    // The address is on the Personal tab; one draft and one Save cover both tabs (CD-361).
    await click(mia, '[data-testid=emp-tab-personal]');
    await mia.waitForSelector('[data-testid=emp-personal] input[name=addressStreet]');
    await setValue(mia, '[data-testid=emp-personal] input[name=addressStreet]', 'Knez Mihailova 1');
    await setValue(mia, '[data-testid=emp-personal] input[name=addressPostalCode]', '11000');
    await setValue(mia, '[data-testid=emp-personal] input[name=addressCity]', 'Beograd');
    await save(mia);
    const card = await api(mia, `/people/employees/${miaEmployee}`);
    assert.equal(card.workPhone, '+381 64 123 4567');
    assert.equal(card.personal.addressCity, 'Beograd');
    assert.equal(card.personal.addressStreet, 'Knez Mihailova 1');
    // Still there after a reload.
    await mia.reload({ waitUntil: 'networkidle0' });
    await mia.waitForSelector('[data-testid=emp-work] input[name=workPhone]');
    assert.equal(await valueOf(mia, '[data-testid=emp-work] input[name=workPhone]'), '+381 64 123 4567');
    await click(mia, '[data-testid=emp-tab-personal]');
    await mia.waitForSelector('[data-testid=emp-personal] input[name=addressCity]');
    assert.equal(await valueOf(mia, '[data-testid=emp-personal] input[name=addressCity]'), 'Beograd');
    await click(mia, '[data-testid=emp-tab-overview]');
  });

  step('the Personal tab has the birthday (their date of birth) in Personal details, and spouse, children and pets in Family information (CD-361)', async () => {
    await click(mia, '[data-testid=emp-tab-personal]');
    // The date of birth is Birthday in Personal details, below the private phone; Family information has no second one.
    await mia.waitForSelector('[data-testid=emp-dateOfBirth-input]');
    assert.equal(await mia.$eval('[data-testid=emp-dateOfBirth-input]', (el) => el.getAttribute('aria-label')), 'Birthday');
    const order = await rowLabels(mia, 'emp-personal');
    assert.equal(order.indexOf('Birthday'), order.indexOf('Private phone') + 1, order.join(','));
    assert.ok(!(await rowLabels(mia, 'emp-family')).some((l) => /birth/i.test(l)), 'no second date of birth');
    assert.match(await mia.$eval('[data-testid=emp-family]', (el) => el.innerText), /^Family information/);
    await typeDate(mia, 'emp-dateOfBirth', '01.05.1990');
    await setValue(mia, '[data-testid=emp-family] input[name=spouse]', 'Jovana');
    await setValue(mia, '[data-testid=emp-family] input[name=children]', 'Luka (6)');
    await setValue(mia, '[data-testid=emp-family] input[name=pets]', 'Cat Mica');
    await save(mia);
    const card = await api(mia, `/people/employees/${miaEmployee}`);
    assert.deepEqual([card.personal.dateOfBirth, card.personal.spouse, card.personal.children, card.personal.pets], ['1990-05-01', 'Jovana', 'Luka (6)', 'Cat Mica']);
    await click(mia, '[data-testid=emp-tab-overview]');
    await mia.waitForSelector('[data-testid=emp-work]');
  });

  step('leaving the card with unsaved changes asks "Discard your changes?"', async () => {
    await setValue(mia, '[data-testid=emp-work] input[name=workPhone]', '+381 64 000 0000');
    await mia.waitForSelector('[data-testid=emp-save][data-dirty]');
    // The Person page is in the Employees glass shell (CD-590): its sidebar's Org chart link leaves it.
    await click(mia, '[data-testid=employees-sidebar] a.gs-nav-row[href="/org"]');
    assert.equal(await confirmGlass(mia), 'Discard your changes?');
    await mia.waitForFunction(() => location.pathname === '/org');
    // Discarded: nothing was saved.
    assert.equal((await api(mia, `/people/employees/${miaEmployee}`)).workPhone, '+381 64 123 4567');
  });

  step("the member doesn't see a colleague's personal details or bank account, and can't edit them", async () => {
    await mia.goto(`${BASE_URL}/people/${olgaEmployee}`, { waitUntil: 'networkidle0' });
    await mia.waitForSelector('[data-testid=emp-work]');
    assert.equal(await textOf(mia, '[data-testid=emp-name]'), 'Olga Owner');
    assert.equal(await mia.$('[data-testid=emp-personal]'), null, 'no personal details section');
    assert.equal(await mia.$('[data-testid=emp-tabs]'), null, 'no Personal tab (CD-361)');
    assert.equal(await mia.$('[data-testid=emp-work] input'), null, "can't edit a colleague");
    assert.equal(await mia.$('[data-testid=emp-save]'), null, 'no Save');
    const card = await api(mia, `/people/employees/${olgaEmployee}`);
    assert.equal(card.personal, undefined);
    assert.equal(card.bank, undefined);
  });

  step('someone invited in Settings → Team is on the Org structure as Invited; the owner edits several sections with one Save', async () => {
    nova = await invited('card-nova', { firstName: 'Nova', lastName: 'Zaposlena' });
    await olga.goto(`${BASE_URL}/org?tab=list`, { waitUntil: 'networkidle0' });
    await olga.waitForFunction(() => document.body.innerText.includes('Nova Zaposlena'));
    await olga.goto(`${BASE_URL}/people/${nova}`, { waitUntil: 'networkidle0' });
    await olga.waitForFunction(() => document.querySelector('[data-testid=emp-name]')?.textContent === 'Nova Zaposlena');
    assert.equal(await textOf(olga, '[data-testid=emp-status]'), 'Pending');
    assert.match(await textOf(olga, '.cp-crumb'), /^Team/, 'the owner opens it from Team (CD-589)');
    assert.equal((await api(olga, `/people/employees/${nova}`)).workEmail, email('card-nova'));

    // Work (with the manager) and Personal details at once.
    await olga.waitForSelector('[data-testid=emp-work] input[name=jobTitle]');
    await setValue(olga, '[data-testid=emp-work] input[name=jobTitle]', 'Office manager');
    await setValue(olga, '[data-testid=emp-work] input[name=weeklyHours]', '32');
    // The manager is chosen in Work (CD-228).
    await choose(olga, 'emp-managerId', 'Olga Owner');
    await click(olga, '[data-testid=emp-tab-personal]');
    await olga.waitForSelector('[data-testid=emp-personal] input[name=addressCity]');
    await setValue(olga, '[data-testid=emp-personal] input[name=addressCity]', 'Novi Sad');
    await save(olga);
    await olga.reload({ waitUntil: 'networkidle0' });
    await olga.waitForSelector('[data-testid=emp-work] input[name=jobTitle]');
    assert.equal(await valueOf(olga, '[data-testid=emp-work] input[name=jobTitle]'), 'Office manager');
    assert.equal(await valueOf(olga, '[data-testid=emp-work] input[name=weeklyHours]'), '32');
    assert.match(await textOf(olga, '[data-testid=emp-managerId]'), /^Olga Owner/);
    await click(olga, '[data-testid=emp-tab-personal]');
    await olga.waitForSelector('[data-testid=emp-personal] input[name=addressCity]');
    assert.equal(await valueOf(olga, '[data-testid=emp-personal] input[name=addressCity]'), 'Novi Sad');
    const card = await api(olga, `/people/employees/${nova}`);
    assert.equal(card.jobTitle, 'Office manager');
    assert.equal(card.managerId, olgaEmployee);
  });

  /** A figure of the Time off card's balance, by its label ("Entitlement"); waits until it reads `want`. */
  const figureIs = (page, label, want) =>
    page.waitForFunction((label, want) => [...document.querySelectorAll('[data-testid=balance-card] .emr-fig')].find((el) => el.firstElementChild?.textContent === label)?.querySelector('b')?.textContent === want, {}, label, want);
  /** Sets a year's individual days (and reason) in the Time off card's Edit, then Save (CD-589). */
  async function individualDays(page, year, days, reason) {
    await click(page, '[data-testid=timeoff-edit]');
    await page.waitForSelector('[data-testid=timeoff-profile-dialog] [data-testid=timeoff-individual-days]');
    // From October next year's entitlement is there too: the dialog then asks which year.
    if (await page.$('[data-testid=timeoff-individual-year]')) await choose(page, 'timeoff-individual-year', String(year));
    await setValue(page, '[data-testid=timeoff-individual-days]', String(days));
    if (reason !== undefined) await setValue(page, '[data-testid=timeoff-individual-reason]', reason);
    await click(page, '[data-testid=timeoff-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=timeoff-profile-dialog]'));
  }

  step("the owner gives individual days in the Time off card's Edit: the year's note and the Entitlement show them; then back to none (CD-589)", async () => {
    await api(olga, `/people/employees/${nova}`, { method: 'PATCH', body: JSON.stringify({ employmentStartDate: '2024-03-01' }) });
    await olga.goto(`${BASE_URL}/people/${nova}`, { waitUntil: 'networkidle0' });
    await olga.waitForSelector('[data-testid=balance-card] .emr-fig');
    // No "Vacation days <year>" rows any more: the figures carry the year.
    assert.equal(await olga.$('[data-testid=timeoff-year]'), null, 'no year rows');
    const year = Number(await olga.$eval('[data-testid=balance-card]', (el) => el.dataset.year));
    const before = Number(await olga.$$eval('[data-testid=balance-card] .emr-fig', (els) => els.find((el) => el.firstElementChild?.textContent === 'Entitlement')?.querySelector('b')?.textContent));
    await individualDays(olga, year, 2, 'Collective agreement');
    await olga.waitForFunction((y) => document.querySelector(`[data-testid=timeoff-year-note][data-year="${y}"]`)?.textContent.includes(`${y}: 2 individual days (Collective agreement).`), {}, year);
    await figureIs(olga, 'Entitlement', String(before + 2));
    const saved = (await api(olga, `/timeoff/employees/${nova}/profile`)).entitlements.find((e) => e.year === year);
    assert.deepEqual([saved.individualDays, saved.individualReason], [2, 'Collective agreement']);

    await individualDays(olga, year, 0);
    await olga.waitForFunction((y) => !document.querySelector(`[data-testid=timeoff-year-note][data-year="${y}"]`), {}, year);
    await figureIs(olga, 'Entitlement', String(before));
    const back = (await api(olga, `/timeoff/employees/${nova}/profile`)).entitlements.find((e) => e.year === year);
    assert.deepEqual([back.individualDays, back.individualReason], [0, null]);
  });

  step('the owner reports sick leave for someone else from their page: the dialog has only that type (CD-589)', async () => {
    await olga.goto(`${BASE_URL}/people/${nova}`, { waitUntil: 'networkidle0' });
    await click(olga, '[data-testid=sick-report]');
    await olga.waitForSelector('[data-testid=request-dialog] [data-testid=sick-dates-open]');
    assert.equal(await textOf(olga, '[data-testid=request-dialog] h2'), 'Report sick leave');
    assert.equal(await olga.$('[data-testid=request-type]'), null, 'no Request type picker');
    assert.equal(await olga.$('[data-testid=request-employee]'), null, 'no employee picker: it is for this person');
    await click(olga, '[data-testid=sick-dates-open]');
    await olga.waitForSelector('[data-testid=sick-dates-calendar]');
    const [day] = await olga.$$eval('[data-testid=sick-dates-calendar] .drp-day:not(.other)', (els) =>
      els.map((el) => el.dataset.date).filter((d) => {
        const w = new Date(`${d}T00:00:00Z`).getUTCDay();
        return w >= 1 && w <= 5;
      }),
    );
    await click(olga, `[data-testid=sick-dates-calendar] .drp-day[data-date="${day}"]`);
    await olga.waitForFunction(() => !document.querySelector('[data-testid=sick-dates-calendar]'));
    assert.equal((await textOf(olga, '[data-testid=request-submit]')).trim(), 'Report');
    await click(olga, '[data-testid=request-submit]');
    await olga.waitForFunction(() => !document.querySelector('[data-testid=request-dialog]'));
    // The record is Nova's, and shows on her page's Sick leave card.
    await olga.waitForSelector('[data-testid=employee-sick-leave] [data-testid=sick-row-menu]');
    const records = await api(olga, `/timeoff/sick-leave?employeeId=${nova}`);
    assert.deepEqual(
      records.map((r) => [r.employee.id, r.startDate]),
      [[nova, day]],
    );
  });

  step('"No team" in the Work card\'s Team picker takes someone out of their team (CD-589)', async () => {
    const [top] = await api(olga, '/people/org-levels');
    const unit = (await api(olga, '/people/org-units', { method: 'POST', body: JSON.stringify({ levelId: top.id, name: 'Kancelarija' }) })).unit.id;
    await api(olga, `/people/employees/${nova}`, { method: 'PATCH', body: JSON.stringify({ unitId: unit }) });
    await olga.goto(`${BASE_URL}/people/${nova}`, { waitUntil: 'networkidle0' });
    await olga.waitForFunction(() => document.querySelector('[data-testid=emp-team]')?.textContent.includes('Kancelarija'));
    await click(olga, '[data-testid=emp-team]');
    await olga.waitForSelector('[data-testid=team-picker] [data-testid=team-picker-none]');
    // "No team" comes last, after the teams.
    assert.equal(await olga.$eval('[data-testid=team-picker]', (pop) => [...pop.querySelectorAll('[role=option]')].pop()?.dataset.testid), 'team-picker-none');
    await click(olga, '[data-testid=team-picker-none]');
    await olga.waitForFunction(() => !document.querySelector('[data-testid=team-picker]'));
    assert.match(await textOf(olga, '[data-testid=emp-team]'), /No team/);
    await save(olga);
    const card = await api(olga, `/people/employees/${nova}`);
    assert.equal(card.unitId, null);
    assert.equal(card.managerId, olgaEmployee, 'the manager stays');
  });

  step('the page has no History, Reporting or "Timesheet required"', async () => {
    for (const section of ['emp-history', 'emp-reporting']) assert.equal(await olga.$(`[data-testid=${section}]`), null, `${section} hidden`);
    const body = await text(olga);
    assert.ok(!/Timesheet required/.test(body), 'no Timesheet required row');
    assert.ok(!/Sign-in email|Workspace role/.test(body), 'no sign-in email or workspace role');
    // The menu has the pending invitation's actions, then the red ones after a separator; no Invite, Link or Unlink (CD-226).
    const items = await menuItems(olga);
    assert.deepEqual(items, ['Resend invitation', 'Copy invite link', '---', 'Withdraw invitation', 'Deactivate']);
    for (const item of ['Resend invitation', 'Copy invite link', 'Withdraw invitation', 'Deactivate']) assert.ok(items.includes(item), `${item}: ${items.join(', ')}`);
    for (const item of ['Invite to Pultly', 'Link to member', 'Unlink account', 'Delete']) assert.ok(!items.includes(item), `no ${item}: ${items.join(', ')}`);
    // A member's card: Deactivate, no Unlink.
    await olga.goto(`${BASE_URL}/people/${miaEmployee}`, { waitUntil: 'networkidle0' });
    await olga.waitForSelector('[data-testid=emp-menu]');
    const member = await menuItems(olga);
    assert.ok(member.includes('Deactivate') && !member.includes('Unlink account') && !member.includes('Link to member'), member.join(', '));
  });

  step('the owner deactivates someone with a direct report from the menu; Delete appears only then', async () => {
    const start = '2024-03-01';
    leaver = await invited('card-rade', { firstName: 'Rade', lastName: 'Odlazić', employmentStartDate: start });
    report = await invited('card-petar', { firstName: 'Petar', lastName: 'Ostaje', employmentStartDate: start, managerId: leaver });
    await olga.goto(`${BASE_URL}/people/${leaver}`, { waitUntil: 'networkidle0' });
    await olga.waitForSelector('[data-testid=emp-status]');
    assert.equal(await textOf(olga, '[data-testid=emp-status]'), 'Pending');
    assert.ok(!(await menuItems(olga)).includes('Delete'), 'no Delete while active');
    await menu(olga, 'Deactivate');
    await olga.waitForSelector('[data-testid=deactivate-dialog] [data-testid=deactivate-manager]');
    // The pickers load: Olga is offered as the new manager.
    await choose(olga, 'deactivate-manager', 'Olga Owner');
    await choose(olga, 'deactivate-reason', 'Resigned');
    assert.equal((await textOf(olga, '[data-testid=deactivate-confirm]')).trim(), 'Deactivate', 'today: Deactivate, not Schedule');
    await click(olga, '[data-testid=deactivate-confirm]');
    await olga.waitForFunction(() => !document.querySelector('[data-testid=deactivate-dialog]'));
    await olga.waitForFunction(() => document.querySelector('[data-testid=emp-status]')?.textContent === 'Inactive');
    const moved = await eventually(async () => (await api(olga, `/people/employees/${report}`)).managerId === olgaEmployee);
    assert.ok(moved, 'the report now reports to Olga');

    // Now Delete is offered, and works.
    const items = await menuItems(olga);
    assert.deepEqual(items, ['Reactivate', '---', 'Delete']);
    await menu(olga, 'Delete');
    assert.equal(await confirmGlass(olga), 'Delete Rade Odlazić?');
    // Back to Team (CD-589).
    await olga.waitForFunction(() => location.pathname === '/team');
    await assert.rejects(api(olga, `/people/employees/${leaver}`), /404/, 'the record is gone');
    const list = await api(olga, '/people/employees?status=active,leaving,inactive');
    assert.ok(!list.employees.some((e) => e.id === leaver), 'not in the directory');
  });

  step('withdrawing an invitation from the card takes the person off the Org structure', async () => {
    const gone = await invited('card-withdrawn', { firstName: 'Vera', lastName: 'Povučena' });
    await olga.goto(`${BASE_URL}/people/${gone}`, { waitUntil: 'networkidle0' });
    await olga.waitForSelector('[data-testid=emp-menu]');
    await menu(olga, 'Withdraw invitation');
    assert.equal(await confirmGlass(olga), 'Withdraw the invitation to Vera Povučena?');
    await olga.waitForFunction(() => location.pathname === '/team');
    await assert.rejects(api(olga, `/people/employees/${gone}`), /404/, 'the record went with the invitation');
    const list = await api(olga, '/people/employees');
    assert.ok(!list.employees.some((e) => e.id === gone), 'not in the directory');
  });

  step('on a phone the card fits and its actions are in the menu', async () => {
    await mia.setViewport(PHONE);
    await mia.goto(`${BASE_URL}/people/${miaEmployee}`, { waitUntil: 'networkidle0' });
    await mia.waitForSelector('[data-testid=emp-work]');
    assert.deepEqual(await sideways(mia), [], 'nothing on the page runs off the screen');

    await olga.setViewport(PHONE);
    await olga.goto(`${BASE_URL}/people/${report}`, { waitUntil: 'networkidle0' });
    await olga.waitForSelector('[data-testid=emp-header]');
    assert.deepEqual(await sideways(olga), [], "nothing in the owner's view runs off the screen");
    await olga.waitForSelector('[data-testid=emp-save]', { visible: true });
    await click(olga, '[data-testid=emp-menu]');
    await olga.waitForSelector('[role=menu] [role=menuitem]::-p-text(Deactivate)', { visible: true });
  });
});
