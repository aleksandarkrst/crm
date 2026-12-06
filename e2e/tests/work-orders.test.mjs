// Work orders (CD-265; the glass Kanban since CD-568): the New work order dialog lists only Service and
// Both people, a work order with a technician, a date and a start lands in Scheduled, and dragging a card
// changes the status (On hold asks why). Kanban only: no Table.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, clickButton, email, eventually, finishOnboarding, newUserWithWorkspace, pickGlassDate, setValue, signIn, steps, useBrowser, testPib, waitForToastToClear } from '../lib/harness.mjs';

/** HTML5 drag and drop, as the browser fires it (Puppeteer's mouse doesn't start a native drag). */
async function htmlDrag(page, from, to) {
  await page.evaluate(
    (f, t) => {
      const src = document.querySelector(f);
      const dst = document.querySelector(t);
      const dataTransfer = new DataTransfer();
      src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
      dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }));
      dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      src.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
    },
    from,
    to,
  );
}
const card = (id) => `[data-testid=work-order-card][data-work-order="${id}"]`;
const column = (name) => `[data-testid=work-order-column][data-column="${name}"]`;

describe('work orders', () => {
  const browser = useBrowser();
  const step = steps(browser, 'work-orders');
  let page;
  let crew;
  let me;
  let company;

  step('sets up a service colleague and a company', async () => {
    page = await browser.person('wanda');
    await newUserWithWorkspace(page, { label: 'orders', name: 'Wanda Orders', workspace: 'Orders Co' });
    await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: `tech-${Date.now()}@example.test`, role: 'member' }) });
    me = (await api(page, '/people/access')).employeeId;
    crew = (await api(page, '/people/employees')).employees.find((e) => e.id !== me).id;
    await api(page, '/people/employees/' + crew, { method: 'PATCH', body: JSON.stringify({ workType: 'service' }) });
    company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Northwind' }) });
  });

  step('New work order: only service people are listed; with a time it is Scheduled', async () => {
    await page.goto(BASE_URL + '/work-orders', { waitUntil: 'networkidle0' });
    // Kanban only (CD-568): no view switch.
    assert.equal(await page.$('[data-testid=work-orders-view-table]'), null);
    await click(page, '[data-testid=work-orders-new]');
    await page.waitForSelector('[data-testid=technician-list] label');
    assert.ok(await page.$(`[data-testid=technician-list] label[data-employee="${crew}"]`), 'Service person listed');
    assert.equal(await page.$(`[data-testid=technician-list] label[data-employee="${me}"]`), null, 'Office person left out');
    await setValue(page, '[data-testid=work-order-title]', 'Replace the compressor');
    // The glass sheet (board W-New): the company searched, glass dropdowns, a dd.mm.yyyy calendar and a typed start.
    await click(page, '[data-testid=work-order-company]');
    await click(page, `[data-testid=work-order-company-option][value="${company.id}"]`);
    await chooseOption(page, '[data-testid=work-order-priority]', 'Urgent');
    await pickGlassDate(page, 'work-order-date', '2026-10-12');
    await page.click('[data-testid=work-order-start]');
    await page.keyboard.type('08:30');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=work-order-start]')?.dataset.value === '08:30');
    await click(page, `[data-testid=technician-list] label[data-employee="${crew}"] input`);
    await click(page, '[data-testid=create-work-order-submit]');
    await page.waitForSelector('[data-testid=work-order-card]');
    const where = await page.$eval('[data-testid=work-order-card]', (el) => ({ column: el.closest('[data-testid=work-order-column]').dataset.column, text: el.textContent }));
    assert.equal(where.column, 'Scheduled');
    assert.match(where.text, /WO-1001/);
    assert.match(where.text, /Urgent/);
    assert.match(where.text, /Northwind/);
  });

  step('without technicians it is Unscheduled', async () => {
    await api(page, '/work-orders', { method: 'POST', body: JSON.stringify({ title: 'Inspect the boiler', companyId: company.id, type: 'inspection' }) });
    assert.ok(
      await eventually(async () => {
        await page.goto(BASE_URL + '/work-orders', { waitUntil: 'networkidle0' });
        return (await page.$$eval('[data-column="Unscheduled"] [data-testid=work-order-card]', (els) => els.length)) === 1;
      }),
      'in the Unscheduled column',
    );
  });

  step('dragging a card changes the status; On hold asks why; Scheduled needs a technician and a time', async () => {
    await page.waitForSelector(card('WO-1001'));
    await waitForToastToClear(page).catch(() => {});
    await htmlDrag(page, card('WO-1001'), column('On hold'));
    await page.waitForSelector('[data-testid=hold-reasons]');
    assert.ok(await page.$eval('[data-testid=confirm-hold]', (el) => el.disabled), 'Put on hold waits for a reason');
    await click(page, 'button::-p-text(Waiting for parts)');
    await click(page, '[data-testid=confirm-hold]');
    assert.ok(await eventually(async () => (await api(page, '/work-orders')).find((w) => w.number === 1001).holdReason === 'Waiting for parts'), 'on hold with the reason');
    await page.waitForFunction((c) => document.querySelector(c)?.textContent.includes('Waiting for parts'), {}, `${column('On hold')} ${card('WO-1001')}`);
    await htmlDrag(page, card('WO-1001'), column('Completed'));
    assert.ok(await eventually(async () => (await api(page, '/work-orders')).find((w) => w.number === 1001).status === 'completed'), 'completed');
    // The unscheduled one can't go to Scheduled: it stays, with the server's reason.
    await htmlDrag(page, card('WO-1002'), column('Scheduled'));
    await page.waitForFunction(() => /Scheduling needs/.test(document.querySelector('.toast')?.textContent ?? ''));
    assert.ok(await page.$(`${column('Unscheduled')} ${card('WO-1002')}`), 'still unscheduled');
  });

  // QA on staging (CD-568): a card that can't be dragged showed the grab cursor. Only a card that can be
  // dragged shows it; the others get the normal pointer of a link.
  step("a member who can't move a card gets the normal pointer, not the grab cursor", async () => {
    const cursor = (p, id) => p.$eval(card(id), (el) => ({ draggable: el.getAttribute('draggable'), cursor: getComputedStyle(el).cursor }));
    assert.deepEqual(await cursor(page, 'WO-1002'), { draggable: 'true', cursor: 'grab' }, 'the owner drags it');
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('orders-member'), role: 'member' }) });
    const member = await browser.person('orders-member');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('orders-member'), 'Mia Member');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    await member.goto(BASE_URL + '/work-orders', { waitUntil: 'networkidle0' });
    await member.waitForSelector(card('WO-1002'));
    assert.deepEqual(await cursor(member, 'WO-1002'), { draggable: 'false', cursor: 'pointer' }, 'not a technician: no grab');
  });

  // QA on staging (CD-568): the Date could only be picked from the calendar. It is typed as dd.mm.yyyy
  // too (the shared glass date field), and an impossible date says so under the field.
  step('New work order: the Date is typed as dd.mm.yyyy; an impossible date says so under the field', async () => {
    await waitForToastToClear(page).catch(() => {});
    await click(page, '[data-testid=work-orders-new]');
    await page.waitForSelector('[data-testid=technician-list] label');
    await setValue(page, '[data-testid=work-order-title]', 'Service the lift');
    await click(page, '[data-testid=work-order-company]');
    await click(page, `[data-testid=work-order-company-option][value="${company.id}"]`);
    const date = '[data-testid=work-order-date-input]';
    await page.click(date);
    await page.keyboard.type('31.02.2027');
    await page.keyboard.press('Tab');
    await page.waitForSelector('[data-testid=work-order-date-error]');
    assert.match(await page.$eval('[data-testid=work-order-date-error]', (el) => el.textContent), /31\.02\.2027 isn't a date/);
    assert.equal(await page.$eval(date, (el) => el.getAttribute('aria-invalid')), 'true');
    assert.equal(await page.$eval(date, (el) => el.value), '', 'no date kept');
    // Escape drops a half-typed date and leaves the dialog open (review of #280).
    await page.click(date);
    await page.keyboard.type('15.3.');
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval(date, (el) => el.value), '');
    assert.ok(await page.$('[data-testid=new-work-order-dialog]'), 'the dialog stays open');
    // A real date clears the error; the calendar opens on it.
    await page.click(date);
    await page.keyboard.type('15.03.2027');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !document.querySelector('[data-testid=work-order-date-error]'));
    assert.equal(await page.$eval(date, (el) => el.value), '15.03.2027');
    await click(page, '[data-testid=work-order-date-open]');
    await page.waitForSelector('[data-testid=work-order-date-calendar] .drp-day.edge[data-date="2027-03-15"]');
    await click(page, '[data-testid=work-order-date-open]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=work-order-date-calendar]'));
    await page.click('[data-testid=work-order-start]');
    await page.keyboard.type('09:00');
    await page.keyboard.press('Enter');
    await click(page, `[data-testid=technician-list] label[data-employee="${crew}"] input`);
    await click(page, '[data-testid=create-work-order-submit]');
    const order = await eventually(async () => (await api(page, '/work-orders')).find((w) => w.title === 'Service the lift'));
    assert.equal(order.scheduledDate, '2027-03-15');
    assert.equal(order.status, 'scheduled');
  });
});
