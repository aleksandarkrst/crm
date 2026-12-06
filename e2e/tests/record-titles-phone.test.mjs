// Record titles at phone width (CD-565 QA on staging, 6 Dec): the project's, the task's and the work order's name
// wrap at 375 px instead of being cut at the right edge (Aleksandar: titles wrap at 375 px). The editable title
// (owner, lead) is one shared text box that grows with its lines (TitleField), still saves on leaving it or Enter and
// stays required; the read-only title (a member) wraps too.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, clickButton, createReadyCompany, email, eventually, finishOnboarding, newUserWithWorkspace, setValue, signIn, sleep, steps, useBrowser } from '../lib/harness.mjs';

const LONG = 'TEST-QA1204-Projekat Šćepan đak čćž, rekonstrukcija ventilacije';
const TASK = 'TEST-QA1204-Zadatak čćšžđ, montaža spoljnih jedinica na krovu';
const ORDER = 'TEST-QA1204-Radni nalog Šćepan, zamena kompresora u kotlarnici';

/**
 * How a title sits at the current width: its box against the window, whether its text is cut (wider or taller
 * than the box) and how many lines it takes. Glass pages clip overflow, so the page's own scrollWidth can't tell.
 */
function measure(page, selector) {
  return page.$eval(selector, (el) => {
    const box = el.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(el).lineHeight);
    return {
      tag: el.tagName,
      left: Math.round(box.left),
      right: Math.round(box.right),
      window: document.documentElement.clientWidth,
      cutSideways: el.scrollWidth > el.clientWidth + 1,
      cutBelow: el.scrollHeight > el.clientHeight + 1,
      lines: Math.round(el.clientHeight / line),
    };
  });
}

async function assertWraps(page, selector, what) {
  // The text box is sized after it renders: wait for it to reach its lines.
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    return el && el.scrollHeight <= el.clientHeight + 1;
  }, { timeout: 5_000 }, selector).catch(() => {});
  const m = await measure(page, selector);
  assert.equal(m.cutSideways, false, `${what}: no text cut at the right edge (${JSON.stringify(m)})`);
  assert.equal(m.cutBelow, false, `${what}: no line hidden below (${JSON.stringify(m)})`);
  assert.ok(m.left >= 0 && m.right <= m.window, `${what}: inside the window (${JSON.stringify(m)})`);
  assert.ok(m.lines >= 2, `${what}: the long name takes more than one line (${JSON.stringify(m)})`);
}

describe('record titles at phone width', () => {
  const browser = useBrowser();
  const step = steps(browser, 'record-titles-phone');
  let page;
  let member;
  let project;
  let task;
  let order;

  step('sets up a project, a task and a work order with long names', async () => {
    page = await browser.person('olja');
    await newUserWithWorkspace(page, { label: 'titles', name: 'Olja Owner', workspace: 'Titles Co' });
    const [type] = await api(page, '/project-types');
    const companyId = await createReadyCompany(page, 'Šumadija Klima');
    project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: LONG, projectTypeId: type.id, companyId }) });
    task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: TASK }) });
    order = await api(page, '/work-orders', { method: 'POST', body: JSON.stringify({ title: ORDER, companyId, projectId: project.id }) });
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
  });

  step("the owner's project title wraps at 375 px", async () => {
    await page.goto(BASE_URL + '/projects/' + project.id, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=project-title]');
    assert.equal(await page.$eval('[data-testid=project-title]', (el) => el.value), LONG);
    await assertWraps(page, '[data-testid=project-title]', 'project title (owner)');
  });

  step("it still saves on leaving it and on Enter, stays one line of text, is required, Escape undoes and spacing alone is no change", async () => {
    const title = '[data-testid=project-title]';
    const renamed = LONG + ', faza 2';
    await page.focus(title);
    await setValue(page, title, renamed);
    await page.$eval(title, (el) => el.blur());
    assert.ok(await eventually(async () => (await api(page, '/projects/' + project.id)).name === renamed), 'saved on blur');
    await assertWraps(page, title, 'project title after the rename');

    // Enter saves instead of adding a line break.
    await page.focus(title);
    await page.keyboard.press('End');
    await page.keyboard.type(' A');
    await page.keyboard.press('Enter');
    assert.ok(await eventually(async () => (await api(page, '/projects/' + project.id)).name === renamed + ' A'), 'saved on Enter');
    assert.equal(await page.$eval(title, (el) => el.value.includes('\n')), false, 'no line break in the name');

    // Required: emptied and left, the saved name comes back and nothing is saved.
    await page.focus(title);
    await setValue(page, title, '   ');
    await page.$eval(title, (el) => el.blur());
    await page.waitForFunction((sel, name) => document.querySelector(sel).value === name, {}, title, renamed + ' A');
    assert.equal((await api(page, '/projects/' + project.id)).name, renamed + ' A');

    // Escape puts the saved name back; leaving it then saves nothing.
    await page.focus(title);
    await page.keyboard.press('End');
    await page.keyboard.type(' typo');
    await page.keyboard.press('Escape');
    await page.waitForFunction((sel, name) => document.querySelector(sel).value === name, {}, title, renamed + ' A');
    await page.$eval(title, (el) => el.blur());

    // A saved name with a double space (made elsewhere): focusing and leaving it is not a rename (review of #277).
    const spaced = 'Klima  Beograd, faza 2';
    const before = await api(page, '/projects/' + project.id, { method: 'PATCH', body: JSON.stringify({ name: spaced }) });
    assert.equal(before.name, spaced, 'the API keeps the double space, so the check below means something');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction((sel, name) => document.querySelector(sel)?.value === name, {}, title, spaced);
    await page.focus(title);
    await page.$eval(title, (el) => el.blur());
    await sleep(1_500);
    const after = await api(page, '/projects/' + project.id);
    assert.deepEqual([after.name, after.updatedAt], [spaced, before.updatedAt], 'no save without a real change');

    await api(page, '/projects/' + project.id, { method: 'PATCH', body: JSON.stringify({ name: LONG }) });
  });

  step("the owner's task title wraps at 375 px", async () => {
    await page.goto(BASE_URL + '/tasks/' + task.id, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=task-title]');
    assert.equal(await page.$eval('[data-testid=task-title]', (el) => el.value), TASK);
    await assertWraps(page, '[data-testid=task-title]', 'task title (owner)');
  });

  step("the owner's work order title wraps at 375 px", async () => {
    await page.goto(BASE_URL + '/work-orders/' + order.id, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=work-order-title]');
    assert.equal(await page.$eval('[data-testid=work-order-title]', (el) => el.value), ORDER);
    await assertWraps(page, '[data-testid=work-order-title]', 'work order title (owner)');
  });

  step("a member's read-only project title wraps at 375 px", async () => {
    const { token } = await api(page, '/team/invitations', { method: 'POST', body: JSON.stringify({ email: email('titles-member'), role: 'member' }) });
    member = await browser.person('titles-member');
    await member.goto(`${BASE_URL}/invite/${token}`, { waitUntil: 'networkidle0' });
    await signIn(member, email('titles-member'), 'Mila Member');
    await clickButton(member, 'Accept and join');
    await finishOnboarding(member);
    await member.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });

    await member.goto(BASE_URL + '/projects/' + project.id, { waitUntil: 'networkidle0' });
    await member.waitForSelector('[data-testid=project-title-text]');
    assert.equal(await member.$('[data-testid=project-title]'), null, 'no editable title for a member');
    await assertWraps(member, '[data-testid=project-title-text]', 'project title (member)');
    // A read-only task title is the same text box, disabled: only an indirect manager of an assignee reads a task
    // without changing it (task-access.ts), and a member outside the project doesn't see the task at all.
  });

  step('throws no uncaught errors in the page', async () => {
    assert.deepEqual(browser.errors, []);
  });
});
