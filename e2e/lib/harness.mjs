// Shared helpers for the browser tests: one Chrome per test file, one browser context per person.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, it } from 'node:test';
import puppeteer from 'puppeteer';

/** Where the UI runs (Vite dev server or preview, proxying /api to the API). */
export const BASE_URL = (process.env.E2E_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const HEADLESS = process.env.E2E_HEADLESS !== 'false';
const SLOW_MO = Number(process.env.E2E_SLOW_MO) || 0;
const NO_SANDBOX = process.env.E2E_NO_SANDBOX === '1' || !!process.env.CI;
const ARTIFACTS = process.env.E2E_ARTIFACTS_DIR || join(import.meta.dirname, '..', 'artifacts');
const TIMEOUT = Number(process.env.E2E_TIMEOUT) || 10_000;
const STEP_TIMEOUT = 90_000;
/**
 * Every page runs in the app's time zone (new workspaces use Europe/Belgrade), whatever the machine's:
 * the tests compute "today" there, and a CI browser in UTC sat on the day before between 23:00 and
 * 24:00 UTC, so date steps failed in that hour (CD-575).
 */
export const TIME_ZONE = 'Europe/Belgrade';

/** Unique per run so tests can share a database with other runs and with people using it. */
export const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const email = (label) => `${label}-${RUN}@example.test`;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sets up a browser for the current test file and returns a `person()` factory.
 * Each person gets an isolated browser context (own localStorage), like a private window.
 */
export function useBrowser() {
  const state = { browser: null, pages: [], errors: [] };

  before(
    async () => {
      state.browser = await puppeteer.launch({
        headless: HEADLESS,
        slowMo: SLOW_MO,
        args: ['--window-size=1400,1100', ...(NO_SANDBOX ? ['--no-sandbox', '--disable-setuid-sandbox'] : [])],
      });
      // A tab the app opens by itself (a link with target=_blank) gets the time zone too. The pages the
      // harness opens (person, newTab) set it themselves before they are used, so they never wait on this.
      state.browser.on('targetcreated', (target) => {
        if (target.type() !== 'page') return;
        void target
          .page()
          .then((p) => p?.emulateTimezone(TIME_ZONE))
          .catch(() => {}); // the tab was closed meanwhile
      });
    },
    { timeout: 60_000 },
  );

  after(
    async () => {
      const browser = state.browser;
      if (!browser) return;
      await Promise.race([browser.close(), sleep(10_000)]);
      if (browser.connected) browser.process()?.kill('SIGKILL');
    },
    { timeout: 30_000 },
  );

  return {
    /** Opens a new isolated browser context (a person) with one page. */
    async person(name) {
      const ctx = await state.browser.createBrowserContext();
      const page = await ctx.newPage();
      await page.emulateTimezone(TIME_ZONE);
      await page.setViewport({ width: 1400, height: 1100 });
      page.setDefaultTimeout(TIMEOUT);
      page.on('pageerror', (e) => state.errors.push(`${name}: ${e.message}`));
      // Anything a Content-Security-Policy blocks counts as an error too (CD-92: run the suite
      // against `vite preview` with CSP_PREVIEW to check the production policy).
      page.on('console', (m) => {
        if (/Content Security Policy/i.test(m.text())) state.errors.push(`${name}: ${m.text()}`);
      });
      // The app has its own dialogs (CD-490): a browser dialog is a bug.
      page.on('dialog', (d) => {
        state.errors.push(`${name}: browser ${d.type()} "${d.message()}"`);
        void d.dismiss();
      });
      state.pages.push({ name, page });
      return page;
    },
    /** Uncaught errors thrown in any page so far. */
    get errors() {
      return state.errors;
    },
    /** Saves a full-page screenshot of every open page (called when a step fails). */
    async screenshots(label) {
      mkdirSync(ARTIFACTS, { recursive: true });
      for (const { name, page } of state.pages) {
        const file = join(ARTIFACTS, `${label}-${name}.png`.replace(/[^\w.-]+/g, '_'));
        // Best effort: a page stuck mid-navigation must not hang the run.
        await Promise.race([page.screenshot({ path: file, fullPage: true }).catch(() => {}), sleep(10_000)]);
      }
    },
  };
}

/**
 * Sequential steps that share state (a user journey). After the first failure, a screenshot is
 * saved and the remaining steps are skipped instead of failing for the same reason.
 *
 * `step.skip(name, reason, fn)` keeps a step of a feature that is hidden for now and comes back
 * (CD-575): it is listed as skipped with the reason, which names the issue, and its body waits in
 * place for the feature. Take `.skip` off when the feature is back.
 */
export function steps(browser, suite) {
  let failed = null;
  const step = (name, fn) =>
    it(name, { timeout: STEP_TIMEOUT }, async (t) => {
      if (failed) return t.skip(`skipped: "${failed}" failed`);
      try {
        await fn();
      } catch (err) {
        failed = name;
        await browser.screenshots(`${suite}-${name}`);
        throw err;
      }
    });
  // A skip says why (the issue); without a reason node:test would count the step as passed.
  step.skip = (name, reason, fn) => {
    if (!reason) throw new Error(`step.skip("${name}") needs a reason naming the issue`);
    return it(name, { skip: reason }, () => {});
  };
  return step;
}

// ------------------------------------------------------------------ page helpers

/** Opens a second tab of the same person (same browser context, so the same session), in the app's time zone. */
export async function newTab(page) {
  const tab = await page.browserContext().newPage();
  await tab.emulateTimezone(TIME_ZONE);
  return tab;
}

export const text = (page) => page.evaluate(() => document.body.innerText);

/**
 * What runs past the screen's right edge, as "tag.class: text" (at most 5): the glass shell (`.gs`) clips its
 * overflow, so `documentElement.scrollWidth` stays at the screen width even when a row is cut off (CD-590
 * review). An element counts when it is partly on screen and sticks out on the right, unless an ancestor below
 * the shell scrolls or clips sideways itself (a table in its own scroll box), or it is aria-hidden decoration.
 * Empty when everything fits.
 */
export const sidewaysOverflow = (page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const root = document.querySelector('.gs') ?? document.body;
    const contained = (el) => {
      for (let p = el.parentElement; p && p !== root && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true;
      return false;
    };
    const out = [];
    for (const el of root.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.left >= vw || r.right <= vw + 1) continue;
      // Decoration (the shell's background blobs) is aria-hidden and may bleed past the edge on purpose.
      if (el.closest('[aria-hidden="true"]') || getComputedStyle(el).visibility === 'hidden' || contained(el)) continue;
      out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}: ${(el.textContent ?? '').trim().slice(0, 30)} (${Math.round(r.right - vw)}px)`);
      if (out.length === 5) break;
    }
    return out;
  });

/**
 * Clicks the first element matching a CSS/Puppeteer selector once it is there. If a re-render
 * replaced the element between finding and clicking it ("Node is detached from document", raised
 * before any mouse event, so nothing was clicked), it finds the selector again and clicks that,
 * up to three times (CD-575). Each retry is logged, so a new loading race shows in the test log.
 */
export async function click(page, selector) {
  for (let attempt = 1; ; attempt++) {
    const el = await page.waitForSelector(selector);
    try {
      await el.click();
      return;
    } catch (err) {
      if (attempt >= 3 || err?.message !== 'Node is detached from document') throw err;
      console.warn(`click: ${selector} was replaced before the click on ${page.url()}, finding it again (try ${attempt + 1} of 3)`);
    } finally {
      await el.dispose().catch(() => {});
    }
  }
}

/** Clicks a <button> by its text content (not innerText, since some labels are CSS-uppercased). */
export const clickButton = (page, label) => click(page, `button::-p-text(${label})`);

/** Waits until the toast (bottom of the screen, ~2.6 s) is gone, since it can cover buttons. */
export async function waitForToastToClear(page) {
  await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 6_000 });
}

/** Sets a React-controlled input/select/textarea: native value setter + input and change events. */
export function setValue(page, selector, value) {
  return page.$eval(
    selector,
    (el, value) => {
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

/**
 * Runs `act` and returns whether `button` was disabled in the very DOM change that showed `line` (CD-587: a form's
 * button holds as its field's error shows, not a task later, when a fast click or a slow runner gets there first).
 * With `value`, `line` is a field that must hold that value (one that a DOM change brings, such as a field mounted
 * anew): the button is read as it does. Returns null when nothing shows within 10 s. It must not show before `act`.
 */
export async function disabledAsShown(page, line, button, act, value) {
  await page.evaluate(
    (line, button, value) => {
      const shows = () => {
        const el = document.querySelector(line);
        return !!el && (value === undefined || el.value === value);
      };
      if (shows()) throw new Error(`${line} already shows`);
      window.__disabledAsShown = new Promise((resolve) => {
        const obs = new MutationObserver(() => {
          if (!shows()) return;
          obs.disconnect();
          resolve(document.querySelector(button)?.disabled ?? null);
        });
        obs.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => {
          obs.disconnect();
          resolve(null);
        }, 10_000);
      });
    },
    line,
    button,
    value,
  );
  await act();
  return page.evaluate(() => window.__disabledAsShown);
}

/**
 * Sets the input/select that sits next to a label (a <span> with exactly `label` as its text, or
 * the icon of a deal summary row named `label`). Returns false if there is no such field.
 */
export function setByLabel(page, label, value, tag = 'input') {
  return page.evaluate(
    (label, value, tag) => {
      const row = [...document.querySelectorAll('.icon-row')].find((el) => el.dataset.label === label);
      const span = row ? null : [...document.querySelectorAll('span')].find((el) => el.textContent.trim() === label);
      const el = (row ?? span?.closest('.account-row, .ws-row') ?? span?.parentElement)?.querySelector(tag);
      if (!el) return false;
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    label,
    value,
    tag,
  );
}

/**
 * Picks an option in a Workspace settings dropdown (CD-524: a button, not a <select>): opens it and
 * clicks the option whose text is `label` (or starts with `label `, so 'RSD' finds 'RSD (дин)').
 */
export async function chooseOption(page, button, label) {
  await click(page, button);
  await page.waitForSelector('.gs-menu [role=option]');
  const found = await page.evaluate((label) => {
    const opts = [...document.querySelectorAll('.gs-menu [role=option]')];
    const opt = opts.find((el) => el.textContent.trim() === label) ?? opts.find((el) => el.textContent.trim().startsWith(label + ' '));
    opt?.click();
    return !!opt;
  }, label);
  if (!found) throw new Error(`no option "${label}" in ${button}`);
  await page.waitForFunction(() => !document.querySelector('.gs-menu [role=option]'));
}

/**
 * Fills a Workspace settings text field and leaves it (CD-524: they save on blur or Enter, not
 * per keystroke).
 */
export async function fillField(page, selector, value) {
  await page.focus(selector);
  await setValue(page, selector, value);
  await page.$eval(selector, (el) => el.blur());
}

/** Calls the API from inside the page, with the page's own session and workspace. */
export function api(page, path, init = {}) {
  return page.evaluate(
    async (path, init) => {
      const headers = {
        Authorization: 'Bearer ' + localStorage.getItem('crm.devToken'),
        'X-Tenant-Id': localStorage.getItem('crm.tenantId') ?? '',
        'Content-Type': 'application/json',
      };
      const res = await fetch('/api' + path, { ...init, headers });
      if (!res.ok) throw new Error(`${init.method ?? 'GET'} /api${path} → ${res.status} ${await res.text()}`);
      return res.status === 204 ? null : res.json();
    },
    path,
    init,
  );
}

/** Polls `fn` until it returns a truthy value (for saves that are debounced or asynchronous). */
export async function eventually(fn, { timeout = 8_000, interval = 200 } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  for (;;) {
    last = await fn();
    if (last) return last;
    if (Date.now() > deadline) return last;
    await sleep(interval);
  }
}

// ------------------------------------------------------------------ flows

/** Dev sign-in: any email, no password. Expects the sign-in form to be on screen. */
export async function signIn(page, address, name) {
  // The first screen after a page load or an invite link: twice the usual wait, since a loaded machine
  // took over 10 s here in the full run (CD-575: module-switcher and onboarding failed on it, passed alone).
  await page.waitForSelector('[data-testid=signin-email]', { timeout: TIMEOUT * 2 });
  await page.type('[data-testid=signin-email]', address);
  if (name) await page.type('input[placeholder="Your name"]', name);
  await click(page, '[data-testid=signin-submit]');
}

/**
 * The app's own confirm dialog (CD-228: not the browser's `window.confirm`): waits for it, presses
 * its confirm button (or Cancel with `ok: false`) and resolves to its title.
 */
export async function confirmInApp(page, { ok = true } = {}) {
  await page.waitForSelector('[data-testid=confirm-dialog]');
  const title = await page.$eval('[data-testid=confirm-dialog] .modal-title', (e) => e.textContent);
  await click(page, ok ? '[data-testid=confirm-ok]' : '[data-testid=confirm-cancel]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=confirm-dialog]'));
  return title;
}

/**
 * The glass confirm of Workspace settings (CD-524: removes and deletes there, not the app's
 * confirm-dialog): waits for it, presses its red button (or Cancel with `ok: false`) and
 * resolves to its title.
 */
export async function confirmGlass(page, { ok = true } = {}) {
  const dialog = await page.waitForSelector('[data-testid=glass-confirm]');
  const title = await dialog.evaluate((el) => el.querySelector('h2').textContent);
  await click(page, ok ? '[data-testid=glass-confirm] [data-testid=gs-confirm]' : '[data-testid=glass-confirm] .gs-sheet-actions .gs-btn:not(.red)');
  await page.waitForFunction(() => !document.querySelector('[data-testid=glass-confirm]'));
  return title;
}

/**
 * Creates the first workspace of a newly signed-in user, finishes onboarding and waits for the pipeline.
 * A new workspace's stages need their to-dos done before a deal moves on (CD-363); unless `gated`, the
 * gate is switched off so tests that move deals don't have to tick every to-do first.
 */
export async function createWorkspace(page, name, currency, { gated = false } = {}) {
  // Right after sign-in: twice the usual wait, as in signIn (CD-575).
  await page.waitForSelector('input[placeholder="e.g. Pultly Studio"]', { timeout: TIMEOUT * 2 });
  await page.type('input[placeholder="e.g. Pultly Studio"]', name);
  if (currency) await setValue(page, 'select[aria-label="Main currency"]', currency);
  await click(page, 'button[type=submit]');
  await finishOnboarding(page);
  if (!gated) await ungateFunnels(page);
}

/** Switches the to-do gate off on every stage of the workspace's funnels, and reloads the app. */
export async function ungateFunnels(page) {
  for (const funnel of await api(page, '/crm/funnels'))
    for (const stage of funnel.stages.filter((st) => st.gateTodos))
      await api(page, `/crm/funnels/${funnel.id}/stages/${stage.id}`, { method: 'PATCH', body: JSON.stringify({ gateTodos: false }) });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=new-menu]');
}

/**
 * The rest of onboarding after the workspace was created or joined (CD-115): keeps the name the
 * sign-in gave on "About you" (or `name`), skips "Invite your team", and waits for the app (on the pipeline).
 */
export async function finishOnboarding(page, name = 'Test User') {
  let last = null;
  for (let i = 0; i < 4; i++) {
    const at = await page.waitForFunction(
      (last) => {
        if (document.querySelector('[data-testid=new-menu], [data-testid=home]')) return 'app';
        const progress = document.querySelector('[data-testid=onboarding-progress]')?.textContent ?? '';
        const step = /About you/.test(progress) ? 'profile' : /Invite your team/.test(progress) ? 'team' : null;
        return step !== last && step;
      },
      { timeout: 15_000 },
      last,
    );
    last = await at.jsonValue();
    if (last === 'app') break;
    if (last === 'profile') {
      const input = await page.waitForSelector('input[placeholder="e.g. Ana Petrović"]');
      if (!(await input.evaluate((el) => el.value))) await input.type(name);
      await click(page, 'button[type=submit]');
    } else {
      await clickButton(page, 'Skip for now');
    }
  }
  // The app opens on Home (CD-288), whose top bar has no "+": the tests start from the pipeline.
  await page.waitForSelector('[data-testid=new-menu], [data-testid=home]');
  if (await page.$('[data-testid=home]')) await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
  await page.waitForSelector('[data-testid=new-menu]');
}

/** Opens the app, signs in as a new user and creates a workspace (ungated unless `gated`, see createWorkspace). */
export async function newUserWithWorkspace(page, { label, name, workspace, currency, gated }) {
  await page.goto(BASE_URL, { waitUntil: 'networkidle0' });
  await signIn(page, email(label), name);
  await createWorkspace(page, workspace, currency, { gated });
}

/** Opens a "Create" dialog from the header's "+" menu (CD-80): deal, contact, company, task or product. */
export async function createNew(page, kind) {
  // Home, Workspace settings and Profile settings have no "+" (CD-288, CD-524, CD-525): create from the pipeline.
  await page.waitForSelector('[data-testid=new-menu], [data-testid=home], .gs-topbar');
  if (!(await page.$('[data-testid=new-menu]'))) await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
  await click(page, '[data-testid=new-menu]');
  await click(page, `[data-testid=new-${kind}]`);
}

/** "New deal" from the header's "+" menu with a new company and contact; returns the new deal id. */
export async function createDealInUi(page, { company, contact, saleType = 'capital' }) {
  // Only an opportunity or a client takes an opportunity (CD-360): a complete company with a qualified contact.
  const companyId = await createReadyCompany(page, company, contact);
  await page.reload({ waitUntil: 'networkidle0' });
  await createNew(page, 'deal');
  await pickDealCompany(page, companyId);
  await click(page, `[data-testid=new-deal-sale-${saleType}]`);
  await clickButton(page, 'Create opportunity');
  await page.waitForFunction(() => location.pathname.startsWith('/deals/'));
  return page.url().split('/deals/')[1];
}

/** Picks a company in the New opportunity dialog's searchable company list (CD-360). */
export async function pickDealCompany(page, companyId, search) {
  await click(page, '[data-testid=new-deal-company]');
  if (search) await setValue(page, '[data-testid=new-deal-company-search]', search);
  await click(page, `[data-testid=new-deal-company-option][value="${companyId}"]`);
  await page.waitForFunction((id) => document.querySelector('[data-testid=new-deal-company]')?.value === id, {}, companyId);
}

/** What a company needs, besides its PIB, to be an Opportunity (CD-358). */
export const READY_IDENTITY = { mb: '20084693', activityCode: '4941', address: 'Bulevar 10', city: 'Novi Sad', postalCode: '21000' };

/**
 * A company that can take opportunities (CD-360), through the API: complete, with a contact who has a
 * job title, a role in the decision and an owner (you). Returns its id.
 */
export async function createReadyCompany(page, name, contact = 'Petar Nikolić', extra = {}) {
  const me = (await api(page, '/profile')).userId;
  const company = await api(page, '/crm/companies', { method: 'POST', body: JSON.stringify({ name, pib: testPib(), ...READY_IDENTITY, ...extra }) });
  await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ companyId: company.id, fullName: contact, jobTitle: 'CEO', buyerRole: 'Decision maker', ownerUserId: me }) });
  return company.id;
}

/**
 * Sets the opportunity's closing date in its Summary. Since CD-536 (Aleksandar, 4 Dec) it is the glass
 * calendar (`deal-close-date`): open it, go to the month, pick the day. A page that still has a date
 * input gets the value typed in.
 */
export async function setClosingDate(page, isoDate) {
  await page.waitForSelector('[data-testid=deal-close-date-open], input[type=date][aria-label="Closing date"]');
  if (!(await page.$('[data-testid=deal-close-date-open]'))) {
    await setValue(page, 'input[type=date][aria-label="Closing date"]', isoDate);
    return;
  }
  await pickGlassDate(page, 'deal-close-date', isoDate);
}

/** Picks a day in a glass calendar (DateRangePicker `glass single`) by its testId: opens it, goes to the month, clicks the day. */
export async function pickGlassDate(page, testId, isoDate) {
  await click(page, `[data-testid=${testId}-open]`);
  const calendar = `[data-testid=${testId}-calendar]`;
  await page.waitForSelector(calendar);
  const target = isoDate.slice(0, 7);
  for (let i = 0; i < 60; i++) {
    // The month shown: its days are the buttons not marked "other".
    const shown = await page.$eval(`${calendar} .drp-day:not(.other)`, (el) => el.dataset.date.slice(0, 7));
    if (shown === target) break;
    await click(page, `${calendar} button[aria-label="${shown < target ? 'Next month' : 'Previous month'}"]`);
  }
  await click(page, `${calendar} .drp-day:not(.other)[data-date="${isoDate}"]`);
  await page.waitForFunction((sel) => !document.querySelector(sel), {}, calendar);
}

/** A valid PIB (CD-357) for a test company: random first eight digits, the ISO 7064 MOD 11,10 check digit. */
export function testPib() {
  const first8 = String(10_000_000 + Math.floor(Math.random() * 89_999_999));
  let r = 10;
  for (const ch of first8) {
    r = (r + Number(ch)) % 10 || 10;
    r = (r * 2) % 11;
  }
  return first8 + ((11 - r) % 10);
}

/**
 * Clears the Serbian public holidays a new workspace preloads (spec 4.3) and turns the preload off,
 * as the backend's integration specs do (CD-513), so a test on the real current week gets every
 * working day whatever the date (on the week of 11 November, Armistice Day, Wednesday has no hours
 * expected). Tests about holidays add their own. Call it right after the workspace is made, as an Admin.
 */
export async function clearPreloadedHolidays(page) {
  await api(page, '/timesheet/holidays/preload', { method: 'POST', body: JSON.stringify({ country: 'none' }) });
  const year = new Date().getUTCFullYear();
  for (const y of [year - 1, year, year + 1]) for (const h of await api(page, `/timesheet/holidays?year=${y}`)) await api(page, `/timesheet/holidays/${h.id}`, { method: 'DELETE' });
}

/**
 * Fills Employees → Invite people (CD-590), which must be open, sends it and resolves to the
 * invitation link (the dialog is closed with Done). The team is required: `team` picks that team
 * by name; without it the first one listed is picked, and a workspace with no teams yet gets one
 * named `newTeam` (added inline, as the dialog offers). `keepOpen` leaves the success view open.
 */
export async function inviteInDialog(page, { first, last, address, role = 'member', team, newTeam = 'General', keepOpen = false }) {
  await page.waitForSelector('[data-testid=invite-dialog] [data-testid=invite-first-name]');
  await page.type('[data-testid=invite-first-name]', first);
  await page.type('[data-testid=invite-last-name]', last);
  await page.type('[data-testid=invite-email]', address);
  if (role !== 'member') await chooseOption(page, '[data-testid=invite-role]', role === 'admin' ? 'Admin' : role);
  await click(page, '[data-testid=invite-team]');
  const picker = await page.waitForSelector('[data-testid=team-picker] [data-testid=team-new-name], [data-testid=team-picker] [data-testid=team-picker-option]');
  const empty = await picker.evaluate((el) => el.dataset.testid === 'team-new-name');
  await picker.dispose();
  if (empty) {
    await page.type('[data-testid=team-new-name]', newTeam);
    await click(page, '[data-testid=team-new-add]');
  } else if (team) await click(page, `[data-testid=team-picker] [data-testid=team-picker-option]::-p-text(${team})`);
  else await click(page, '[data-testid=team-picker] [data-testid=team-picker-option]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=team-picker]') && !document.querySelector('[data-testid=invite-send]')?.disabled);
  await click(page, '[data-testid=invite-send]');
  const input = await page.waitForSelector('[data-testid=invite-link]');
  const link = await input.evaluate((el) => el.value);
  await input.dispose();
  if (keepOpen) return link;
  await click(page, '[data-testid=invite-done]');
  await page.waitForFunction(() => !document.querySelector('[data-testid=invite-dialog]'));
  return link;
}

/** Opens Employees → Team and Invite people, invites (see inviteInDialog) and resolves to the link. */
export async function inviteOnTeamPage(page, invite) {
  await page.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
  await click(page, '[data-testid=team-invite]');
  return inviteInDialog(page, invite);
}

/** The Team table row (CD-590) whose text mentions `who`, as its innerText ('' if there is none). */
export const teamRowText = (page, who) => page.evaluate((who) => [...document.querySelectorAll('[data-testid=team-table] [data-testid=team-row]')].find((r) => r.textContent.includes(who))?.innerText ?? '', who);

/**
 * Picks an item of the ⋯ menu on the Team row that mentions `who` (CD-590): `path` is the item's
 * label, or labels through a submenu (['Change role', 'Admin']).
 */
export async function teamRowMenu(page, who, path) {
  const opened = await page.evaluate((who) => {
    const row = [...document.querySelectorAll('[data-testid=team-table] [data-testid=team-row]')].find((r) => r.textContent.includes(who));
    const button = row?.querySelector('[data-testid=team-row-menu]');
    button?.click();
    return !!button;
  }, who);
  if (!opened) throw new Error(`No Team row for ${who}`);
  for (const label of [path].flat()) await click(page, `[data-testid=team-row-menu-list] .glm-item::-p-text(${label})`);
}
