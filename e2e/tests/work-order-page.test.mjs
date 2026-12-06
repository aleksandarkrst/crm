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
  let project;

  step('sets up a scheduled work order', async () => {
    page = await browser.person('willa');
    await newUserWithWorkspace(page, { label: 'wo-page', name: 'Willa Works', workspace: 'Works Co' });
    me = (await api(page, '/people/access')).employeeId;
    await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: `crew-${Date.now()}@example.test`, role: 'member' }) });
    crew = (await api(page, '/people/employees')).employees.find((e) => e.id !== me).id;
    for (const id of [me, crew]) await api(page, '/people/employees/' + id, { method: 'PATCH', body: JSON.stringify({ workType: 'service' }) });
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Northwind Logistics' }) });
    const [type] = await api(page, '/project-types');
    project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Cooling upgrade', projectTypeId: type.id, companyId: company.id }) });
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
    // Read only, the Schedule's date still reads dd.mm.yyyy, not the API's 2026-11-04 (QA on staging, CD-569).
    await click(page, '[data-testid=work-order-tab-schedule]');
    await page.waitForSelector('[data-testid=work-order-schedule]');
    const dateRow = await page.$$eval('[data-testid=work-order-schedule] .pj-srow', (rows) =>
      rows.filter((r) => r.querySelector('.pj-slabel')?.textContent === 'Date').map((r) => ({ text: r.querySelector('.pj-sval').textContent, picker: !!r.querySelector('.drp') })),
    );
    assert.deepEqual(dateRow, [{ text: '04.11.2026', picker: false }]);
    await click(page, '[data-testid=work-order-tab-job]');
    await click(page, '[data-testid=reopen-work-order]');
    await page.waitForFunction(() => document.querySelector('[data-testid=work-order-status-bar] .current')?.textContent === 'In progress');
    await page.waitForFunction(() => !document.querySelector('[data-testid=work-order-locked]') && !document.querySelector('[data-testid=work-order-equipment]').disabled);
  });

  step('the project is set on the Project card only, with Change (CD-569, round 3)', async () => {
    assert.equal(await page.$('[data-testid=work-order-details] [data-testid=work-order-project]'), null, 'no Project select in Details');
    assert.equal(await page.$eval('[data-testid=work-order-no-project]', (el) => el.textContent), 'Not part of a project.');
    await click(page, '[data-testid=work-order-project-change]');
    await page.waitForSelector('[data-testid=work-order-project-menu]');
    assert.deepEqual(await page.$$eval('[data-testid=work-order-project-menu] [role^=menuitem]', (els) => els.map((el) => el.textContent)), ['No project', 'Cooling upgradePlanning stage']);
    await click(page, '[data-testid=work-order-project-option]::-p-text(Cooling upgrade)');
    assert.ok(await eventually(async () => (await api(page, '/work-orders/' + order.id)).projectId === project.id), 'saved');
    await page.waitForFunction(() => document.querySelector('[data-testid=work-order-project-card]')?.textContent.includes('Cooling upgrade'));
    await waitForToastToClear(page);
    await click(page, '[data-testid=work-order-project-change]');
    await click(page, '[data-testid=work-order-project-none]');
    await page.waitForSelector('[data-testid=work-order-no-project]');
    assert.equal((await api(page, '/work-orders/' + order.id)).projectId, null);
    await waitForToastToClear(page);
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

  step('Site contact: the site address saves on blur and links to Google Maps (CD-377); a new contact of the company is picked (CD-569)', async () => {
    assert.equal(await page.$('[data-testid=work-order-site-map]'), null, 'no Map link without a site');
    await page.$eval('[data-testid=work-order-site]', (el) => el.focus());
    await page.type('[data-testid=work-order-site]', 'Bulevar Mihajla Pupina 10, Beograd');
    await page.$eval('[data-testid=work-order-site]', (el) => el.blur());
    assert.ok(await eventually(async () => (await api(page, '/work-orders/' + order.id)).location === 'Bulevar Mihajla Pupina 10, Beograd'), 'saved on blur');
    await page.waitForSelector('[data-testid=work-order-site-map]');
    const map = await page.$eval('[data-testid=work-order-site-map]', (el) => ({ text: el.innerText.trim(), href: el.getAttribute('href'), target: el.target }));
    assert.deepEqual(map, { text: 'Map', href: 'https://www.google.com/maps/search/?api=1&query=Bulevar%20Mihajla%20Pupina%2010%2C%20Beograd', target: '_blank' });
    assert.match(await page.$eval('[data-testid=work-order-site-card]', (el) => el.textContent), /No site contact yet\./);
    // The company has no contacts yet: New contact (the glass dialog, the company fixed) comes back picked.
    await click(page, '[data-testid=work-order-site-contact-change]');
    await page.waitForSelector('[data-testid=site-contact-menu]');
    assert.deepEqual(await page.$$eval('[data-testid=site-contact-menu] [role^=menuitem]', (els) => els.map((el) => el.textContent)), ['No site contact', 'Northwind Logistics has no contacts yet.', 'New contact']);
    await click(page, '[data-testid=site-contact-new]');
    await page.waitForSelector('[data-testid=company-contact-dialog]');
    await page.type('[data-testid=contact-dialog-name]', 'Sara Site');
    await page.type('[data-testid=contact-dialog-title]', 'Facility manager');
    await click(page, '[data-testid=contact-dialog-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=work-order-site-contact]')?.textContent.includes('Sara Site'));
    // The glass menu: "No site contact" first, then each contact with the job title under the name, the picked one ticked.
    await waitForToastToClear(page);
    await click(page, '[data-testid=work-order-site-contact-change]');
    await page.waitForSelector('[data-testid=site-contact-menu]');
    assert.deepEqual(
      await page.$$eval('[data-testid=site-contact-menu] [role^=menuitem]', (els) => els.map((el) => [el.textContent, el.getAttribute('aria-checked')])),
      [
        ['No site contact', 'false'],
        ['Sara SiteFacility manager', 'true'],
        ['New contact', null],
      ],
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=site-contact-menu]'));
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
    // Everyone with the Service work type is on it now: the dialog says so (round 3).
    await click(page, '[data-testid=add-technician]');
    await page.waitForFunction(() => document.querySelector('[data-testid=assign-empty]')?.textContent === 'Everyone is already on this work order.');
    assert.doesNotMatch(await page.$eval('[data-testid=add-technicians-dialog]', (el) => el.textContent), /The first technician leads/);
    await click(page, '[data-testid=add-technicians-dialog] button::-p-text(Cancel)');
    await page.waitForFunction(() => !document.querySelector('[data-testid=add-technicians-dialog]'));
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

  step('typing right after Enter starts the next item, even while the last one is saving (QA on staging, CD-569)', async () => {
    // A slow network: each new item takes 400 ms to reach the API, so the next one is typed before the first comes back.
    const slow = (req) => {
      if (req.isInterceptResolutionHandled()) return;
      if (req.method() === 'POST' && req.url().endsWith(`/api/work-orders/${order.id}/checklist`)) return void setTimeout(() => void req.continue(), 400);
      void req.continue();
    };
    await page.setRequestInterception(true);
    page.on('request', slow);
    try {
      await page.$eval('[data-testid=checklist-input]', (el) => el.focus());
      await page.keyboard.type('Replace filter');
      await page.keyboard.press('Enter');
      assert.equal(await page.$eval('[data-testid=checklist-input]', (el) => el.value), '', 'cleared at once');
      await page.keyboard.type('Check pressure');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelector('[data-testid=checklist-count]')?.textContent === '1 of 3 done');
    } finally {
      page.off('request', slow);
      await page.setRequestInterception(false);
    }
    assert.deepEqual(await page.$$eval('[data-testid=checklist-item] input', (els) => els.map((el) => el.value)), ['Check the refrigerant', 'Replace filter', 'Check pressure']);
    assert.deepEqual(
      (await api(page, `/work-orders/${order.id}/checklist`)).map((i) => i.text),
      ['Check the refrigerant', 'Replace filter', 'Check pressure'],
    );
    assert.equal(await page.$eval('[data-testid=checklist-input]', (el) => el.value), '');
  });

  step('two adds refused in a row: neither text is lost, and Enter sends both again (the reviewer on #279)', async () => {
    // The API refuses new items for a moment (as for a full checklist), slowly, so the second is typed before the first is refused.
    const posts = [];
    const refuse = (req) => {
      if (req.isInterceptResolutionHandled()) return;
      if (req.method() === 'POST' && req.url().endsWith(`/api/work-orders/${order.id}/checklist`)) {
        posts.push(JSON.parse(req.postData()).text);
        return void setTimeout(() => void req.respond({ status: 409, contentType: 'application/json', body: JSON.stringify({ message: 'Simulated refusal' }) }), 400);
      }
      void req.continue();
    };
    await page.setRequestInterception(true);
    page.on('request', refuse);
    try {
      await page.$eval('[data-testid=checklist-input]', (el) => el.focus());
      await page.keyboard.type('Bleed the lines');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Label the units');
      await page.keyboard.press('Enter');
      await page.waitForSelector('[data-testid=checklist-pending]');
    } finally {
      page.off('request', refuse);
      await page.setRequestInterception(false);
    }
    // The first refused text is back in the field, the one queued behind it is listed under it and was never sent.
    assert.deepEqual(posts, ['Bleed the lines']);
    assert.equal(await page.$eval('[data-testid=checklist-input]', (el) => el.value), 'Bleed the lines');
    assert.equal(await page.$eval('[data-testid=checklist-pending]', (el) => el.textContent), 'Not added yet: “Label the units”. Enter adds it after the item above.');
    // Enter in the field sends both, in order.
    await page.$eval('[data-testid=checklist-input]', (el) => el.focus());
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=checklist-count]')?.textContent === '1 of 5 done');
    assert.equal(await page.$('[data-testid=checklist-pending]'), null);
    assert.equal(await page.$eval('[data-testid=checklist-input]', (el) => el.value), '');
    assert.deepEqual(
      (await api(page, `/work-orders/${order.id}/checklist`)).map((i) => i.text),
      ['Check the refrigerant', 'Replace filter', 'Check pressure', 'Bleed the lines', 'Label the units'],
    );
  });

  step('Report and sign-off: the customer is picked from the contacts (the site contact by default), then sign off and undo', async () => {
    await click(page, '[data-testid=work-order-tab-report]');
    await page.waitForSelector('[data-testid=sign-off]');
    // The site contact signs unless someone else is picked (round 3).
    assert.equal(await page.$eval('[data-testid=work-order-customer]', (el) => el.textContent), 'Sara Site');
    assert.equal(await page.$eval('[data-testid=sign-off]', (el) => el.disabled), false);
    await click(page, '[data-testid=work-order-customer]');
    await page.waitForSelector('[data-testid=customer-menu]');
    assert.deepEqual(await page.$$eval('[data-testid=customer-menu] [role^=menuitem]', (els) => els.map((el) => [el.textContent, el.getAttribute('aria-checked')])), [
      ['Sara SiteFacility manager', 'true'],
      ['New contact', null],
    ]);
    await click(page, '[data-testid=customer-new]');
    await page.waitForSelector('[data-testid=company-contact-dialog]');
    await page.type('[data-testid=contact-dialog-name]', 'Petra Customer');
    await click(page, '[data-testid=contact-dialog-save]');
    assert.ok(await eventually(async () => (await api(page, '/work-orders/' + order.id)).customerName === 'Petra Customer'), 'the new contact signs');
    await page.waitForFunction(() => document.querySelector('[data-testid=work-order-customer]')?.textContent === 'Petra Customer');
    await waitForToastToClear(page);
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
