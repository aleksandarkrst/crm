// Work orders (CD-265; the glass Kanban since CD-568): the New work order dialog lists only Service and
// Both people, a work order with a technician, a date and a start lands in Scheduled, and dragging a card
// changes the status (On hold asks why). Kanban only: no Table.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, eventually, newUserWithWorkspace, pickGlassDate, setValue, steps, useBrowser, testPib, waitForToastToClear } from '../lib/harness.mjs';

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
});
