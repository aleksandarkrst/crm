// The work order page (CD-266; the glass page with tabs since CD-569): opened from the list; header with the meta line, the
// status bar's On hold step (reason), Mark completed (locks the order, CD-148) and Reopen; Details; the site address and the
// site contact; Schedule with technicians (Service and Both only, the first leads); the shared checklist; Report and sign-off
// (needs the customer's name); history.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, eventually, newUserWithWorkspace, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

describe('work order page', () => {
  const browser = useBrowser();
  const step = steps(browser, 'work-order-page');
  let page;
  let me;
  let crew;
  let order;

  step('sets up a scheduled work order', async () => {
    page = await browser.person('willa');
    await newUserWithWorkspace(page, { label: 'wo-page', name: 'Willa Works', workspace: 'Works Co' });
    me = (await api(page, '/people/access')).employeeId;
    await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: `crew-${Date.now()}@example.test`, role: 'member' }) });
    crew = (await api(page, '/people/employees')).employees.find((e) => e.id !== me).id;
    for (const id of [me, crew]) await api(page, '/people/employees/' + id, { method: 'PATCH', body: JSON.stringify({ workType: 'service' }) });
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Northwind Logistics' }) });
    order = await api(page, '/work-orders', {
      method: 'POST',
      body: JSON.stringify({ title: 'Install 3 split AC units', companyId: company.id, technicianIds: [me], scheduledDate: '2026-11-04', scheduledStart: '08:00', durationHours: 8 }),
    });
  });

  step('opens from the list: crumb, title and the status bar (the glass page, CD-569)', async () => {
    await page.goto(BASE_URL + '/work-orders', { waitUntil: 'networkidle0' });
    // The whole card is the link (CD-568).
    await click(page, `a[data-testid=work-order-card][data-work-order="WO-${order.number}"]`);
    await page.waitForSelector('[data-testid=work-order-page]');
    assert.equal(await page.$eval('.cp-crumb', (el) => el.textContent), `Work orders/WO-${order.number}`);
    // No meta line under the title (Aleksandar's local check, 6 Dec): the status bar has the status, Details the priority.
    assert.equal(await page.$('[data-testid=work-order-meta]'), null);
    assert.equal(await page.$eval('[data-testid=work-order-status-bar] .current', (el) => el.textContent), 'Scheduled');
    // No Put on hold button in the header (Aleksandar's local check, 6 Dec): the status bar's On hold step does it.
    assert.equal(await page.$('[data-testid=hold-work-order]'), null);
    // The tabs, Job first; Details, Project and Site contact on the right, no Company card.
    assert.deepEqual(await page.$$eval('[role=tab]', (els) => els.map((el) => el.textContent)), ['Job', 'Schedule', 'Report and sign-off', 'Time', 'Activity']);
    for (const card of ['work-order-details', 'work-order-project-card', 'work-order-site-card']) assert.ok(await page.$(`aside [data-testid=${card}]`), card);
    assert.match(await page.$eval('[data-testid=work-order-created]', (el) => el.textContent), /^\d\d\.\d\d\.\d{4}, Willa Works$/);
  });

  step('the On hold step asks why; Mark completed, then Reopen', async () => {
    await click(page, '[data-testid=work-order-status-bar] button[title="Move to On hold"]');
    await click(page, '[data-testid=hold-reasons] button::-p-text(Waiting for parts)');
    await click(page, '[data-testid=confirm-hold]');
    await page.waitForSelector('[data-testid=hold-box]');
    await waitForToastToClear(page);
    await click(page, '[data-testid=complete-work-order]');
    await page.waitForSelector('[data-testid=reopen-work-order]');
    assert.equal((await api(page, '/work-orders/' + order.id)).status, 'completed');
    // CD-148: Completed locks the order until it is reopened.
    assert.match(await page.$eval('[data-testid=work-order-locked]', (el) => el.textContent), /^Completed on \d\d\.\d\d\.\d{4}\. Reopen it to change it\.$/);
    assert.ok(await page.$eval('[data-testid=work-order-equipment]', (el) => el.disabled));
    await click(page, '[data-testid=reopen-work-order]');
    await page.waitForFunction(() => document.querySelector('[data-testid=work-order-status-bar] .current')?.textContent === 'In progress');
    await page.waitForFunction(() => !document.querySelector('[data-testid=work-order-locked]') && !document.querySelector('[data-testid=work-order-equipment]').disabled);
  });

  step('Details: where, equipment', async () => {
    await chooseOption(page, '[data-testid=work-order-place]', 'In the workshop');
    await page.$eval('[data-testid=work-order-equipment]', (el) => el.focus());
    await page.type('[data-testid=work-order-equipment]', '3 × split unit 3.5 kW');
    await page.keyboard.press('Enter');
    assert.ok(await eventually(async () => {
      const w = await api(page, '/work-orders/' + order.id);
      return w.workPlace === 'workshop' && w.equipment === '3 × split unit 3.5 kW';
    }));
  });

  step('Site contact: the site address saves on blur and links to Google Maps (CD-377); a contact of the company is picked (CD-569)', async () => {
    assert.equal(await page.$('[data-testid=work-order-site-map]'), null, 'no Map link without a site');
    await page.$eval('[data-testid=work-order-site]', (el) => el.focus());
    await page.type('[data-testid=work-order-site]', 'Bulevar Mihajla Pupina 10, Beograd');
    await page.$eval('[data-testid=work-order-site]', (el) => el.blur());
    assert.ok(await eventually(async () => (await api(page, '/work-orders/' + order.id)).location === 'Bulevar Mihajla Pupina 10, Beograd'), 'saved on blur');
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ companyId: order.companyId, fullName: 'Sara Site', jobTitle: 'Facility manager' }) });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=work-order-site-map]');
    const map = await page.$eval('[data-testid=work-order-site-map]', (el) => ({ text: el.innerText.trim(), href: el.getAttribute('href'), target: el.target }));
    assert.deepEqual(map, { text: 'Map', href: 'https://www.google.com/maps/search/?api=1&query=Bulevar%20Mihajla%20Pupina%2010%2C%20Beograd', target: '_blank' });
    assert.match(await page.$eval('[data-testid=work-order-site-card]', (el) => el.textContent), /No site contact yet\./);
    await click(page, '[data-testid=work-order-site-contact-change]');
    // The glass menu: "No site contact" first (ticked while there is none), then each contact with the job title under the name.
    await page.waitForSelector('[data-testid=site-contact-menu]');
    assert.deepEqual(
      await page.$$eval('[data-testid=site-contact-menu] [role^=menuitem]', (els) => els.map((el) => [el.textContent, el.getAttribute('aria-checked')])),
      [
        ['No site contact', 'true'],
        ['Sara SiteFacility manager', 'false'],
      ],
    );
    await click(page, '[data-testid=site-contact-option]::-p-text(Sara Site)');
    await page.waitForFunction(() => document.querySelector('[data-testid=work-order-site-contact]')?.textContent.includes('Sara Site'));
    assert.match(await page.$eval('[data-testid=work-order-site-contact]', (el) => el.textContent), /Facility manager, Northwind Logistics/);
    assert.ok((await api(page, '/work-orders/' + order.id)).siteContactId, 'saved');
  });

  step('Schedule: add a technician (Service people only); the first one leads', async () => {
    await waitForToastToClear(page);
    await click(page, '[data-testid=work-order-tab-schedule]');
    await page.waitForSelector('[data-testid=add-technician]');
    await click(page, '[data-testid=add-technician]');
    await page.waitForSelector(`[data-testid=assign-list] label[data-employee="${crew}"]`);
    await click(page, `[data-testid=assign-list] label[data-employee="${crew}"] input`);
    await click(page, '[data-testid=add-technician-submit]');
    const chip = `[data-testid=work-order-technicians] [data-employee="${crew}"]`;
    await page.waitForSelector(chip);
    // The lead is the first technician, with no control to change it (Aleksandar's local check, 6 Dec).
    assert.equal(await page.$eval('[data-testid=work-order-technicians] [data-employee]', (el) => el.getAttribute('data-employee')), me);
    assert.equal((await api(page, '/work-orders/' + order.id)).technicians.find((t) => t.isLead)?.employeeId, me);
    assert.doesNotMatch(await page.$eval('[data-testid=work-order-schedule]', (el) => el.textContent), /Make lead/);
    assert.match(await page.$eval('[data-testid=work-order-schedule]', (el) => el.parentElement.textContent), /The first technician leads\./);
  });

  step('the checklist works as on tasks', async () => {
    await click(page, '[data-testid=work-order-tab-job]');
    await page.waitForSelector('[data-testid=checklist-input]');
    await page.type('[data-testid=checklist-input]', 'Check the refrigerant');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=checklist-count]')?.textContent === '0 of 1 done');
    await click(page, '[data-testid=checklist-item] [role=checkbox]');
    await page.waitForFunction(() => document.querySelector('[data-testid=checklist-count]')?.textContent === '1 of 1 done');
  });

  step("Report and sign-off: the customer's name first, then sign off and undo", async () => {
    await click(page, '[data-testid=work-order-tab-report]');
    await page.waitForSelector('[data-testid=sign-off]');
    assert.ok(await page.$eval('[data-testid=sign-off]', (el) => el.disabled), 'no name, no sign-off');
    await page.$eval('[data-testid=work-order-customer]', (el) => el.focus());
    await page.type('[data-testid=work-order-customer]', 'Petra Customer');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('[data-testid=sign-off]')?.disabled);
    await click(page, '[data-testid=sign-off]');
    await page.waitForSelector('[data-testid=signed-off]');
    assert.match(await page.$eval('[data-testid=signed-off]', (el) => el.textContent), /Signed off by Petra Customer on .*, recorded by Willa Works/);
    await click(page, '[data-testid=signed-off] button');
    await page.waitForSelector('[data-testid=sign-off]');
  });

  step('the Activity tab names the changes', async () => {
    await click(page, '[data-testid=work-order-tab-activity]');
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('[data-testid=change-row]')].map((r) => r.textContent);
      return rows.some((t) => t.includes('Where: At the customer → In the workshop')) && rows.some((t) => t.includes('Added '));
    });
  });
});
