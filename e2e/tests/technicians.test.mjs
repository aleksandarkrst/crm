// Work type per person (CD-268, design v2 §8): Settings → Technicians changes it inline, the
// employee card shows the same field, and task pickers leave out Service people (Office and Both
// only).
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, click, eventually, newUserWithWorkspace, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

describe('technicians', () => {
  const browser = useBrowser();
  const step = steps(browser, 'technicians');
  let page;
  let crew;
  let project;

  step('sets up a colleague and a project', async () => {
    page = await browser.person('tess');
    await newUserWithWorkspace(page, { label: 'techs', name: 'Tess Techs', workspace: 'Techs Co' });
    await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: `crew-${Date.now()}@example.test`, role: 'member' }) });
    const me = (await api(page, '/people/access')).employeeId;
    crew = (await api(page, '/people/employees')).employees.find((e) => e.id !== me).id;
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Northwind' }) });
    const [type] = await api(page, '/project-types');
    project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Fit-out', projectTypeId: type.id, companyId: company.id }) });
  });

  step('Settings → Projects → Technicians: everyone starts as Office; the work type changes inline', async () => {
    // Technicians are a section of Settings → Projects; the work type is a dropdown (CD-524).
    await page.goto(BASE_URL + '/settings/projects', { waitUntil: 'networkidle0' });
    await page.waitForSelector(`[data-testid=technician-row][data-employee="${crew}"]`);
    assert.match(await page.$eval('[data-testid=technicians]', (el) => el.textContent), /What each person can be given: project tasks, work orders or both/);
    assert.equal(await page.$eval(`[data-testid=technician-row][data-employee="${crew}"] [data-testid=work-type]`, (el) => el.dataset.value), 'office');
    await chooseOption(page, `[data-testid=technician-row][data-employee="${crew}"] [data-testid=work-type]`, 'Service, work orders');
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Changes saved'));
    assert.equal((await api(page, '/people/employees/' + crew)).workType, 'service');
  });

  step('the Person page has the same field, and saves it', async () => {
    await page.goto(BASE_URL + '/people/' + crew, { waitUntil: 'networkidle0' });
    // An owner's Person page opens in edit mode; Work type is a glass dropdown (CD-589).
    await page.waitForSelector('[data-testid=emp-work] [data-testid=emp-workType]');
    assert.match(await page.$eval('[data-testid=emp-workType]', (el) => el.textContent), /^Service/);
    await chooseOption(page, '[data-testid=emp-workType]', 'Office');
    await click(page, '[data-testid=emp-save]');
    assert.ok(await eventually(async () => (await api(page, '/people/employees/' + crew)).workType === 'office'), 'saved from the card');
    await api(page, '/people/employees/' + crew, { method: 'PATCH', body: JSON.stringify({ workType: 'service' }) });
  });

  step('task pickers leave out Service people, and list them again as Both', async () => {
    const pickerHas = async () => {
      await page.goto(BASE_URL + '/tasks', { waitUntil: 'networkidle0' });
      // The glass New task (CD-567): the project from its glass dropdown.
      await click(page, '[data-testid=tasks-new]');
      await chooseOption(page, '[data-testid=task-project]', 'Fit-out, Northwind');
      await page.waitForSelector('[data-testid=assign-list] label');
      const has = !!(await page.$(`[data-testid=assign-list] label[data-employee="${crew}"]`));
      await click(page, 'button::-p-text(Cancel)');
      return has;
    };
    assert.equal(await pickerHas(), false, 'Service: not for tasks');
    await api(page, '/people/employees/' + crew, { method: 'PATCH', body: JSON.stringify({ workType: 'both' }) });
    await waitForToastToClear(page);
    assert.equal(await pickerHas(), true, 'Both: tasks too');
  });
});
