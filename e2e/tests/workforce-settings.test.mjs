// Workforce settings (CD-153; on the Timesheet, Employees and Time off pages since CD-524): time
// format and max hours per day, the standard working day, Holidays (add, spans, remove) and the
// deadline with its live line, auto submit and the reminders (CD-154), and what they change in the
// Timesheet: Expected, the hours' format, the holiday row and header, and "Submit by".
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, chooseOption, clearPreloadedHolidays, click, confirmGlass, disabledAsShown, eventually, fillField, newUserWithWorkspace, setValue, steps, useBrowser, waitForToastToClear, testPib } from '../lib/harness.mjs';

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (date) => `${DAY[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]} ${Number(date.slice(8))} ${MONTH[Number(date.slice(5, 7)) - 1]}`;

describe('workforce settings', () => {
  const browser = useBrowser();
  const step = steps(browser, 'workforce-settings');
  let page;
  let task;
  let monday;
  /** Picks `from` and `to` in the holiday form's range picker (CD-318): opens it, pages to each month, clicks the day. */
  const pickDates = async (from, to) => {
    await click(page, '[data-testid=holiday-add-dates-open]');
    for (const date of [from, to]) {
      for (let i = 0; i < 24 && !(await page.$(`[data-testid=holiday-add-dates-calendar] .drp-day:not(.other)[data-date="${date}"]`)); i++) {
        const shown = await page.$eval('[data-testid=holiday-add-dates-calendar] .drp-month', (el) => el.textContent);
        const shownIso = new Date(`1 ${shown} 00:00:00Z`).toISOString().slice(0, 7);
        await click(page, `[data-testid=holiday-add-dates-calendar] [aria-label="${date.slice(0, 7) > shownIso ? 'Next month' : 'Previous month'}"]`);
      }
      await click(page, `[data-testid=holiday-add-dates-calendar] .drp-day:not(.other)[data-date="${date}"]`);
    }
    await page.waitForFunction(() => !document.querySelector('[data-testid=holiday-add-dates-calendar]'));
  };
  const timesheet = async () => (await api(page, '/workspace')).timesheet;
  /** Shows a year in Time off → Holidays (a glass dropdown of last, this and next year, CD-582). */
  const showYear = async (year) => {
    if ((await page.$eval('[data-testid=holidays-year]', (el) => el.dataset.value)) === String(year)) return;
    await chooseOption(page, '[data-testid=holidays-year]', String(year));
    await page.waitForFunction((y) => document.querySelector('[data-testid=holidays-year]')?.dataset.value === y, {}, String(year));
  };

  step('sets up a task to log time on', async () => {
    page = await browser.person('wanda');
    await newUserWithWorkspace(page, { label: 'wf-settings', name: 'Wanda Admin', workspace: 'Workforce Co' });
    // The Expected hours below count every working day of the real current week (CD-513).
    await clearPreloadedHolidays(page);
    const me = (await api(page, '/people/access')).employeeId;
    const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ pib: testPib(), name: 'Kovin Pančevo' }) });
    const [type] = await api(page, '/project-types');
    const project = await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: 'Service contract 2026', projectTypeId: type.id, companyId: company.id }) });
    task = await api(page, '/tasks', { method: 'POST', body: JSON.stringify({ projectId: project.id, name: 'Parts price list', assigneeIds: [me] }) });
    monday = (await api(page, '/timesheet/week')).thisWeek;
  });

  step('Timesheet and Employees: time format, max hours per day and the standard working day save as you change them', async () => {
    // Time entry is on the Timesheet page; text fields save when they are left (CD-524).
    await page.goto(BASE_URL + '/settings/timesheet', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=time-format-clock]');
    await fillField(page, '[data-testid=max-day-hours]', '10');
    assert.ok(await eventually(async () => (await timesheet()).maxDayHours === 10), 'max hours saved');
    // The standard working day is a summary row on the Employees page; Edit opens its modal.
    await page.goto(BASE_URL + '/settings/employees', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=working-day-summary] button');
    await page.waitForSelector('[data-testid=working-day-modal]');
    await fillField(page, '[data-testid=day-hours]', '7.5');
    await click(page, '[data-testid=working-days] [data-day=Sat]');
    const saved = await eventually(async () => {
      const t = await timesheet();
      return t.timeFormat === 'clock' && t.maxDayHours === 10 && t.dayMinutes === 450 && t.workingDays.includes(6) && t;
    });
    assert.ok(saved, 'saved');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => /7\.5 hours a day, .*Mon, Tue, Wed, Thu, Fri, Sat/.test(document.querySelector('[data-testid=working-day-summary]')?.textContent ?? ''));
  });

  step('the Timesheet follows them: 7:30 a day Monday to Saturday, hours shown as 7:30', async () => {
    await api(page, '/timesheet/cells', { method: 'PUT', body: JSON.stringify({ date: monday, taskId: task.id, minutes: 450 }) });
    await page.goto(BASE_URL + '/timesheet', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=ts-total-entered]');
    // Expected hours sit on the Total row's day cells (CD-351: no Expected row).
    const expected = await page.$$eval('[data-testid=ts-day-total]', (els) => els.map((el) => el.dataset.expected));
    assert.deepEqual(expected, ['7:30', '7:30', '7:30', '7:30', '7:30', '7:30', '0:00']);
    assert.equal(await page.$eval(`[data-testid=ts-cell][data-row="${task.id}"][data-date="${monday}"]`, (el) => el.value), '7:30');
  });

  step('Holidays: add one this week; it shows as a row and its hours off count in the day total (CD-571)', async () => {
    // Holidays are on the Time off page; Add holiday opens a modal (CD-524).
    await page.goto(BASE_URL + '/settings/timeoff', { waitUntil: 'networkidle0' });
    const wed = addDays(monday, 2);
    await showYear(wed.slice(0, 4));
    await click(page, '[data-testid=holiday-add]');
    await pickDates(wed, wed);
    await setValue(page, '[data-testid=holiday-add-name]', 'Statehood Day');
    await click(page, '[data-testid=holiday-add-go]');
    await page.waitForSelector(`[data-testid=holiday-row][data-date="${wed}"]`);
    await waitForToastToClear(page);
    await page.goto(BASE_URL + '/timesheet', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-testid=ts-holiday-row]');
    assert.match(await page.$eval('[data-testid=ts-holiday-row]', (el) => el.textContent), /Public holiday, Statehood Day/);
    assert.match(await page.$eval(`[data-testid=ts-day][data-date="${wed}"]`, (el) => el.textContent), /Holiday/);
    const expected = await page.$$eval('[data-testid=ts-day-total]', (els) => els.map((el) => el.dataset.expected));
    // The week's full expected hours, the holiday's 7:30 counted as hours like time off (CD-571 review).
    assert.equal(expected[2], '7:30');
    assert.equal(await page.$eval(`[data-testid=ts-day-total][data-date="${wed}"]`, (el) => el.textContent), '7:30');
    assert.equal(await page.$eval('[data-testid=ts-expected-note]', (el) => el.textContent), 'Expected 45:00 h');
  });

  step('a holiday spans days and repeats every year (CD-318): no Copy from last year', async () => {
    await page.goto(BASE_URL + '/settings/timeoff', { waitUntil: 'networkidle0' });
    const year = Number(await page.$eval('[data-testid=holidays-year]', (el) => el.dataset.value));
    assert.equal(year, new Date().getFullYear(), 'the current year by default');
    // The year dropdown offers only last, this and next year (CD-582).
    await click(page, '[data-testid=holidays-year]');
    await page.waitForSelector('.gs-menu [role=option]');
    assert.deepEqual(await page.$$eval('.gs-menu [role=option]', (els) => els.map((el) => el.textContent.trim())), [String(year - 1), String(year), String(year + 1)]);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.gs-menu [role=option]'));
    await click(page, '[data-testid=holiday-add]');
    // The dates are typed this time (CD-582: the glass range field takes "dd.mm.yyyy – dd.mm.yyyy").
    const dates = '[data-testid=holiday-add-dates-input]';
    const leave = () => page.$eval(dates, (el) => el.blur());
    // A date that isn't one stays in the field and says so.
    await page.focus(dates);
    await setValue(page, dates, '32.13.2027');
    await leave();
    await page.waitForSelector('[data-testid=holiday-add-dates-error]');
    assert.equal(await page.$eval(dates, (el) => el.value), '32.13.2027');
    // A typed range can be cleared: emptied, the dialog asks for the dates again.
    await page.focus(dates);
    await setValue(page, dates, `24.12.${year} – 25.12.${year}`);
    await leave();
    await page.focus(dates);
    await setValue(page, dates, '');
    await leave();
    await click(page, '[data-testid=holiday-add-go]');
    await page.waitForSelector('::-p-text(Pick the dates.)');
    // A good range, then a bad date over it: Add waits, the error stays and nothing is created (CD-582 review),
    // never the last good range the field no longer shows.
    await page.focus(dates);
    await setValue(page, dates, `24.12.${year} – 25.12.${year}`);
    await leave();
    await setValue(page, '[data-testid=holiday-add-name]', 'Christmas');
    await page.focus(dates);
    await setValue(page, dates, `31.04.${year}`);
    // Add holds in the same moment the line shows (CD-587: it held a task later, and the v1.0.6 promote read it first).
    assert.equal(await disabledAsShown(page, '[data-testid=holiday-add-dates-error]', '[data-testid=holiday-add-go]', leave), true, 'Add holds as the line shows');
    assert.equal(await page.$eval('[data-testid=holiday-add-go]', (el) => el.disabled), true, 'Add waits while the field holds a bad date');
    await page.$eval('[data-testid=holiday-add-go]', (el) => el.click());
    await new Promise((r) => setTimeout(r, 800));
    assert.ok(await page.$('[data-testid=holiday-dialog]'), 'the dialog stays open');
    assert.ok(await page.$('[data-testid=holiday-add-dates-error]'), 'the error stays');
    const christmas = (await api(page, `/timesheet/holidays?year=${year}`)).filter((h) => h.name === 'Christmas' || h.date === `${year}-12-24`);
    assert.deepEqual(christmas, [], 'nothing created');
    await page.focus(dates);
    await setValue(page, dates, `31.12.${year} – 01.01.${year + 1}`);
    await setValue(page, '[data-testid=holiday-add-name]', 'New Year');
    await click(page, '[data-testid=holiday-add-go]');
    await page.waitForSelector(`[data-testid=holiday-row][data-date="${year}-12-31"]`);
    assert.match(await page.$eval(`[data-testid=holiday-row][data-date="${year}-12-31"]`, (el) => el.textContent), /31 Dec – .* 1 Jan/);
    await waitForToastToClear(page);
    await showYear(year + 1);
    await page.waitForSelector(`[data-testid=holiday-row][data-date="${year + 1}-12-31"]`);
    assert.match(await page.$eval(`[data-testid=holiday-row][data-date="${year + 1}-12-31"]`, (el) => el.textContent), new RegExp(`every year since ${year}`));
    // Deleted with the row's × (CD-524: no ⋯ menu, holidays aren't edited any more).
    await click(page, `[data-testid=holiday-row][data-date="${year + 1}-12-31"] [data-testid=holiday-remove]`);
    assert.equal(await confirmGlass(page), 'Delete New Year?');
    await page.waitForFunction((d) => !document.querySelector(`[data-testid=holiday-row][data-date="${d}"]`), {}, `${year + 1}-12-31`);
  });

  step('Submission and approval: the deadline day and time, the live line, and "Submit by" in the Timesheet', async () => {
    await page.goto(BASE_URL + '/settings/timesheet', { waitUntil: 'networkidle0' });
    // The deadline is a summary row; Edit opens its modal (CD-524).
    await click(page, '[data-testid=deadline-card] button');
    await page.waitForSelector('[data-testid=deadline-modal]');
    // Sunday 23:30: still ahead whatever day the test runs (a passed deadline shows "Deadline passed", CD-155).
    await chooseOption(page, '[data-testid=deadline-day]', 'Sunday');
    await fillField(page, '[data-testid=deadline-time]', '23:30');
    assert.ok(
      await eventually(async () => {
        const t = await timesheet();
        return t.deadlineWeekday === 7 && t.deadlineTime === '23:30';
      }),
      'deadline saved',
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid=deadline-modal]'));
    await page.waitForFunction(() => /is due Sun \d+ \w{3}, 23:30\./.test(document.querySelector('[data-testid=deadline-next]')?.textContent ?? ''));
    await click(page, '[data-setting=auto-submit] [role=switch]');
    assert.ok(await eventually(async () => (await timesheet()).autoSubmit === true));
    // Reminders (CD-154): 2 hours before by default; 4 hours, and the after-deadline emails off.
    assert.equal(await page.$eval('[data-testid=reminder-hours]', (el) => el.dataset.value), '2');
    await chooseOption(page, '[data-testid=reminder-hours]', '4 hours before');
    await click(page, '[data-setting=after-deadline-emails] [role=switch]');
    assert.ok(await eventually(async () => {
      const t = await timesheet();
      return t.reminderHours === 4 && t.afterDeadlineEmails === false;
    }));
    await chooseOption(page, '[data-testid=reminder-hours]', 'Off');
    assert.ok(await eventually(async () => (await timesheet()).reminderHours === null));
    await page.goto(BASE_URL + '/timesheet', { waitUntil: 'networkidle0' });
    await page.waitForSelector('.tsg-due');
    assert.equal(await page.$eval('.tsg-due', (el) => el.textContent), `Submit by ${label(addDays(monday, 6))}, 23:30`);
  });
});
