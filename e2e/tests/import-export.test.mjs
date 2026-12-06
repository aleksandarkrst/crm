// CSV import (CD-64) and export (CD-65) from the "⋯" menu of the list screens (CD-81): import
// companies, deals and products through the dialog and see them in the lists, then export the
// contacts, products and projects lists and check the downloaded files.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe } from 'node:test';
import { api, BASE_URL, click, clickButton, eventually, newUserWithWorkspace, READY_IDENTITY, RUN, steps, testPib, useBrowser } from '../lib/harness.mjs';
import { closePopover, pickOption } from '../lib/filters.mjs';

const dir = mkdtempSync(join(tmpdir(), 'pultly-e2e-csv-'));
const downloads = join(dir, 'downloads');
after(() => rmSync(dir, { recursive: true, force: true }));

/** Writes a CSV for the file input and returns its path. */
const csvFile = (name, content) => {
  const file = join(dir, name);
  writeFileSync(file, content, 'utf8');
  return file;
};

/** Opens the import dialog on the current screen and uploads `file`; waits for the column step. */
async function upload(page, file) {
  await click(page, '[data-testid=data-menu]');
  await clickButton(page, 'Import data');
  const input = await page.waitForSelector('[data-testid=import-dialog] input[type=file]');
  await input.uploadFile(file);
  await page.waitForSelector('[data-testid^=import-field-]');
}

/** "Export filter results" from the screen's "⋯" menu. */
async function exportList(page) {
  await click(page, '[data-testid=data-menu]');
  await clickButton(page, 'Export filter results');
}

const modalText = (page) => page.$eval('[data-testid=import-dialog]', (el) => el.innerText);

describe('CSV import and export', () => {
  const browser = useBrowser();
  const step = steps(browser, 'import-export');
  let page;
  const acme = `Acme; "Quoted", Ltd ${RUN}`;
  const globex = `Globex ${RUN}`;

  step('sets up a workspace', async () => {
    page = await browser.person('ivy');
    await newUserWithWorkspace(page, { label: 'import', name: 'Ivy Importer', workspace: 'Import Co' });
  });

  step('imports companies: maps the columns, previews errors, reports the failed row', async () => {
    await page.goto(BASE_URL + '/companies', { waitUntil: 'networkidle0' });
    // Semicolon separated, a quoted name with the delimiter and doubled quotes, a row without a name.
    // The PIB is a required column and City is a field of its own, apart from HQ (CD-357).
    const file = csvFile('companies.csv', `\uFEFFCompany name;PIB;Sector;City\r\n"${acme.replace(/"/g, '""')}";${testPib()};Retail;Belgrade\r\n${globex};${testPib()};Energy;Novi Sad\r\n;${testPib()};Nameless;Nowhere\r\n`);
    await upload(page, file);
    // The header names were matched to fields.
    // Glass dropdowns since CD-539: each says its field and the column it reads.
    const mapped = await page.$$eval('[data-testid^=import-field-]', (els) => Object.fromEntries(els.map((el) => [el.dataset.testid.slice('import-field-'.length), el.innerText.trim()])));
    assert.equal(mapped.name, 'Company name');
    assert.equal(mapped.pib, 'PIB');
    assert.equal(mapped.industry, 'Sector');
    assert.equal(mapped.city, 'City');

    await clickButton(page, 'Preview');
    await page.waitForSelector('[data-testid=import-counts]');
    const counts = await page.$eval('[data-testid=import-counts]', (el) => el.innerText);
    assert.match(counts, /3 rows/);
    assert.match(counts, /2 new/);
    assert.match(counts, /1 row with errors/);
    assert.match(await modalText(page), /Name is required/);

    await clickButton(page, 'Import 2 rows');
    await page.waitForSelector('[data-testid=import-summary]');
    const summary = await page.$eval('[data-testid=import-summary]', (el) => el.innerText.replace(/\s+/g, ' '));
    assert.match(summary, /Created 2 Updated 0 Skipped 0 Failed 1/i);
    assert.match(await modalText(page), /line 4: Name is required/);
    await clickButton(page, 'Done');
    await page.waitForFunction(() => !document.querySelector('[data-testid=import-dialog]'));
    await page.waitForFunction((names) => names.every((n) => document.body.innerText.includes(n)), {}, [acme, globex]);
  });

  step('imports opportunities from the Pipeline: company matched, stage by name; a company not in the workspace is an error', async () => {
    // Only an opportunity or a client takes an opportunity (CD-360): Globex is completed first, with a qualified contact.
    const globexId = (await api(page, '/crm/companies')).find((c) => c.name === globex).id;
    await api(page, '/crm/companies/' + globexId, { method: 'PATCH', body: JSON.stringify({ pib: testPib(), ...READY_IDENTITY }) });
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: 'Greg Globex', companyId: globexId, jobTitle: 'CEO', buyerRole: 'Decision maker' }) });
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    const funnels = await api(page, '/crm/funnels');
    const funnel = funnels[0];
    const second = funnel.stages[1];
    const initech = `Initech ${RUN}`;
    // Initech comes with a PIB, so the import could create it (CD-357), but an opportunity never makes a company (CD-360).
    const file = csvFile('deals.csv', `Opportunity,Company,PIB,Stage,Value,Closing date,Contact,Contact email\nWebsite ${RUN},${globex.toUpperCase()},,${second.name},"14,000",31.12.2026,Gina Globex,gina-${RUN}@example.test\nRetainer ${RUN},${initech},${testPib()},,2500,,,\n`);
    await upload(page, file);
    // Opened from the Pipeline, the dialog imports deals into the funnel on screen.
    assert.match(await modalText(page), /Import opportunities/);
    await clickButton(page, 'Preview');
    await page.waitForSelector('[data-testid=import-counts]');
    const counts = await page.$eval('[data-testid=import-counts]', (el) => el.innerText);
    assert.match(counts, /1 new/);
    assert.match(counts, /1 row with errors/);
    assert.match(counts, /1 new contact/);
    assert.doesNotMatch(counts, /new company/, 'an import never makes a company for an opportunity: it would be a lead');
    assert.match(await modalText(page), new RegExp(`"${initech}" isn't in this workspace yet`));
    await clickButton(page, 'Import 1 row');
    await page.waitForSelector('[data-testid=import-summary]');
    assert.match(await page.$eval('[data-testid=import-summary]', (el) => el.innerText.replace(/\s+/g, ' ')), /Created 1 Updated 0 Skipped 0 Failed 1/i);
    await clickButton(page, 'Done');

    // The deal is on the board (a card shows the company name); Initech was not created.
    await page.waitForFunction((name) => [...document.querySelectorAll('[draggable]')].some((el) => el.innerText.includes(name)), {}, globex);
    assert.ok(!(await api(page, '/crm/companies')).some((c) => c.name === initech), 'no company made for the failed row');
    const deals = await api(page, '/crm/deals');
    const website = deals.find((r) => r.deal.title === `Website ${RUN}`);
    assert.equal(website.companyName, globex, 'matched the existing company, ignoring case');
    assert.equal(website.deal.stageId, second.id);
    assert.equal(website.deal.amount, '14000.00');
    assert.equal(website.deal.closeDate, '2026-12-31');
    assert.equal(website.contactName, 'Gina Globex');
    assert.ok(!deals.some((r) => r.deal.title === `Retainer ${RUN}`), 'the failed row made no opportunity');
  });

  step('exports the contacts list as an Excel-friendly CSV', async () => {
    const companies = await api(page, '/crm/companies');
    const globexId = companies.find((c) => c.name === globex).id;
    await api(page, '/crm/contacts', { method: 'POST', body: JSON.stringify({ fullName: '=HYPERLINK("x")', email: `formula-${RUN}@example.test`, jobTitle: 'Head, Growth', companyId: globexId }) });
    await page.goto(BASE_URL + '/contacts', { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('=HYPERLINK'));

    const cdp = await page.createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, browserContextId: page.browserContext().id });
    await exportList(page);
    const name = await eventually(() => existsSync(downloads) && readdirSync(downloads).find((f) => f.endsWith('.csv')), { timeout: 10_000 });
    assert.ok(name, 'a CSV was downloaded');
    assert.match(name, /^pultly-contacts-\d{4}-\d{2}-\d{2}\.csv$/);

    const bytes = readFileSync(join(downloads, name));
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'starts with a UTF-8 BOM');
    const lines = bytes.subarray(3).toString('utf8').split('\r\n');
    assert.equal(lines[0], 'Contact ID,Full name,Job title,Company record ID,Company,Email,Phone,LinkedIn,Buyer role,Owner,Org unit,Source,Influence on the opportunity,Birthday,Spouse,Children,Pets');
    assert.equal(lines.at(-1), '', 'ends with a line break');
    const rows = lines.slice(1, -1);
    assert.equal(rows.length, 3, 'the qualified contact, the imported one and the new one');
    const formula = rows.find((r) => r.includes(`formula-${RUN}@example.test`));
    // Guarded against formula injection, and quoted because of the quotes and the comma.
    assert.ok(formula.includes(`,"'=HYPERLINK(""x"")","Head, Growth",${globexId},${globex},`), formula);
    assert.ok(rows.some((r) => r.includes(`Gina Globex,,${globexId},${globex},gina-${RUN}@example.test`)));
    // No role in the decision yet (CD-361), then the empty details and personal details.
    assert.ok(formula.endsWith(',,Ivy Importer,,,,,,,'), formula);
  });

  step('export follows the filters on screen', async () => {
    rmSync(downloads, { recursive: true, force: true });
    const globexId = (await api(page, '/crm/companies')).find((c) => c.name === globex).id;
    // The Company filter is a pinned chip of the filter row (CD-366, CD-537).
    await pickOption(page, 'company', globexId);
    await closePopover(page);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=contact-row]').length === 3);
    await exportList(page);
    const name = await eventually(() => existsSync(downloads) && readdirSync(downloads).find((f) => f.endsWith('.csv')), { timeout: 10_000 });
    const lines = readFileSync(join(downloads, name), 'utf8').split('\r\n').filter(Boolean);
    // The header and the three contacts at Globex; the others are filtered out.
    assert.equal(lines.length, 4, lines.join('\n'));
    assert.ok(lines.every((l, i) => i === 0 || l.includes(globex)), lines.join('\n'));
    assert.equal(browser.errors.length, 0, browser.errors.join('\n'));
  });

  step('imports products from the Products screen and exports them back', async () => {
    await page.goto(BASE_URL + '/products', { waitUntil: 'networkidle0' });
    const file = csvFile('products.csv', `Name,Unit price,Unit,Tax %,Billing frequency,Billing cycles\r\nSupport plan ${RUN},300,month,20,Monthly,12\r\nWorkshop ${RUN},1200,day,20,One time,\r\n`);
    await upload(page, file);
    await clickButton(page, 'Preview');
    await page.waitForSelector('[data-testid=import-counts]');
    assert.match(await page.$eval('[data-testid=import-counts]', (el) => el.innerText), /2 new/);
    await clickButton(page, 'Import 2 rows');
    const saved = await eventually(async () => {
      const list = await api(page, '/crm/products');
      return list.filter((p) => p.name.endsWith(RUN)).length === 2 && list;
    });
    assert.ok(saved, 'both products imported');
    assert.equal(saved.find((p) => p.name === `Support plan ${RUN}`).billingCycles, 12);
    await clickButton(page, 'Done');
    await page.waitForFunction((name) => [...document.querySelectorAll('[data-testid=product-row]')].some((r) => r.innerText.includes(name)), {}, `Support plan ${RUN}`);

    rmSync(downloads, { recursive: true, force: true });
    await exportList(page);
    const name = await eventually(() => existsSync(downloads) && readdirSync(downloads).find((f) => f.endsWith('.csv')), { timeout: 10_000 });
    assert.match(name, /^pultly-products-/);
    const lines = readFileSync(join(downloads, name), 'utf8').replace(/^\uFEFF/, '').split('\r\n').filter(Boolean);
    assert.equal(lines[0], 'Product ID,Name,Description,Unit price,Unit,Quantity,Tax %,Billing frequency,Billing cycles');
    assert.ok(lines.some((l) => l.includes(`Support plan ${RUN},,300,month,1,20,Monthly,12`)), lines.join('\n'));
  });

  step('exports the projects list; Projects have no import (CD-278)', async () => {
    const globexId = (await api(page, '/crm/companies')).find((c) => c.name === globex).id;
    const [type] = await api(page, '/project-types');
    await api(page, '/projects', { method: 'POST', body: JSON.stringify({ name: `Rollout ${RUN}`, code: 'EXP-1', projectTypeId: type.id, companyId: globexId, startDate: '2026-11-02', endDate: '2026-12-18' }) });
    await page.goto(BASE_URL + '/projects', { waitUntil: 'networkidle0' });
    await page.waitForFunction((n) => document.body.innerText.includes(n), {}, `Rollout ${RUN}`);
    await click(page, '[data-testid=data-menu]');
    // The glass ⋯ menu since CD-564.
    assert.ok(!(await page.$eval('.gs-menu', (el) => el.innerText)).includes('Import data'), 'no import for projects');
    await page.keyboard.press('Escape');

    rmSync(downloads, { recursive: true, force: true });
    await exportList(page);
    const name = await eventually(() => existsSync(downloads) && readdirSync(downloads).find((f) => f.endsWith('.csv')), { timeout: 10_000 });
    assert.match(name, /^pultly-projects-/);
    const lines = readFileSync(join(downloads, name), 'utf8').replace(/^﻿/, '').split('\r\n').filter(Boolean);
    assert.equal(lines[0], 'Code,Name,Company,Lead,Type,Stage,Health,Status,Start,End');
    assert.ok(lines.some((l) => l.startsWith(`EXP-1,Rollout ${RUN},${globex},Ivy Importer,${type.name},${type.stages[0].name},On track,Open,2026-11-02,2026-12-18`)), lines.join('\n'));
  });
});
