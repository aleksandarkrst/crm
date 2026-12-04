// Document templates and generated documents (CD-13): download the starter template, upload it
// as a template in Settings, generate a proposal on a deal (the worker fills it in), see it listed
// and download it. Needs the worker running next to the API.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { api, BASE_URL, click, clickButton, createDealInUi, eventually, newUserWithWorkspace, RUN, setValue, steps, text, useBrowser } from '../lib/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'pultly-e2e-docs-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** One file out of a .docx (a zip), read through its central directory. */
function zipEntry(buf, wanted) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  assert.ok(eocd >= 0, 'a zip file');
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < buf.readUInt16LE(eocd + 10); i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const local = buf.readUInt32LE(p + 42);
    if (name === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  throw new Error(`${wanted} not in the zip`);
}
const docxText = (buf) => [...zipEntry(buf, 'word/document.xml').matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');

/** Waits for a new file in `folder` whose name matches, and returns its path. */
async function downloaded(folder, pattern) {
  const name = await eventually(() => existsSync(folder) && readdirSync(folder).find((f) => pattern.test(f) && !f.endsWith('.crdownload')), { timeout: 10_000 });
  assert.ok(name, `a file matching ${pattern} was downloaded`);
  return join(folder, name);
}

describe('document templates and generated documents', () => {
  const browser = useBrowser();
  const step = steps(browser, 'documents');
  let page;
  let starter;
  const company = `Docs d.o.o. ${RUN}`;
  const downloads = join(dir, 'downloads');

  step('sets up a workspace and allows downloads', async () => {
    page = await browser.person('dora');
    await newUserWithWorkspace(page, { label: 'docs', name: 'Dora Documents', workspace: 'Docs Studio' });
    const cdp = await page.createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, browserContextId: page.browserContext().id });
  });

  step('downloads the starter template from the merge field reference', async () => {
    // Document templates are a section of Settings → CRM; the merge fields list opens on request (CD-524).
    await page.goto(BASE_URL + '/settings/crm', { waitUntil: 'networkidle0' });
    await clickButton(page, 'Show merge fields');
    await page.waitForFunction(() => document.querySelector('[data-testid=merge-fields]')?.innerText.includes('{{opportunity.amount}}'));
    await clickButton(page, 'Download starter template');
    starter = await downloaded(downloads, /starter template\.docx$/);
    assert.match(docxText(readFileSync(starter)), /\{\{deal\.title\}\}/);
    assert.doesNotMatch(docxText(readFileSync(starter)), /discovery\./);
  });

  step('uploads it as a template: the dialog lists its merge fields first', async () => {
    // New template opens the glass template modal (CD-524).
    await click(page, '[data-testid=new-template]');
    const input = await page.waitForSelector('[data-testid=template-modal] input[aria-label="Template file"]');
    await input.uploadFile(starter);
    await page.waitForFunction(() => /Merge fields found/.test(document.querySelector('[data-testid=template-modal]')?.innerText ?? ''));
    const modal = await page.$eval('[data-testid=template-modal]', (el) => el.innerText);
    assert.match(modal, /\{\{deal\.title\}\}\s+Opportunity title/);
    assert.ok(!modal.includes('not recognised'), 'every field of the starter is known');
    await setValue(page, '[data-testid=template-modal] input[placeholder^="e.g. Proposal"]', 'E2E proposal');
    assert.equal(await page.$eval('[data-testid=template-save]', (el) => el.textContent), 'Add template');
    await click(page, '[data-testid=template-save]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=template-modal]'));
    await page.waitForSelector('[data-template="E2E proposal"]');
    const templates = await api(page, '/crm/document-templates');
    assert.deepEqual(templates.map((t) => t.name), ['E2E proposal']);
  });

  step('generates a proposal on an opportunity and lists it when the worker is done', async () => {
    await page.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    await createDealInUi(page, { company, contact: 'Petra Proposal' });
    // The opportunity's Documents tab (CD-536): Generate shows the templates (CD-558).
    await click(page, '[data-testid=tab-documents]');
    await click(page, '[data-testid=docs-mode-generate]');
    await page.waitForSelector('[data-testid=docs-template]');
    // More options opens the glass Generate sheet with the template picked (CD-558).
    await click(page, '[data-testid=docs-more]');
    await page.waitForFunction(() => document.querySelector('[data-testid=generate-modal] [data-testid=generate-template]')?.innerText.includes('E2E proposal'));
    await click(page, '[data-testid=generate-modal] [data-testid=gs-close]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=generate-modal]'));
    await clickButton(page, 'Generate document');
    const doc = await page.waitForSelector(`[data-doc="E2E proposal — ${company}"]`);
    // Ready: Download shows (the state tag only shows while it is generating or failed, CD-558).
    await page.waitForFunction((el) => el.innerText.includes('Download .docx'), { timeout: 15_000 }, doc);
    const meta = await doc.evaluate((el) => el.innerText);
    assert.match(meta, /Generated from E2E proposal · Dora Documents/);
    // The worker writes a timeline entry (the Activity tab).
    await click(page, '[data-testid=tab-activity]');
    await page.waitForFunction(() => document.body.innerText.includes('Document generated'), { timeout: 10_000 });
    await click(page, '[data-testid=tab-documents]');
  });

  step('downloads the generated document with the opportunity filled in', async () => {
    await click(page, `[data-doc="E2E proposal — ${company}"] button::-p-text(Download .docx)`);
    const file = await downloaded(downloads, /^E2E proposal — .*\.docx$/);
    const body = docxText(readFileSync(file));
    // The contact of a company that takes opportunities has a job title (CD-360).
    assert.match(body, new RegExp(`Prepared for Petra Proposal, CEO at ${company.replace(/[.]/g, '\\.')}`));
    assert.ok(body.includes('Dora Documents'), 'the owner');
    assert.ok(!body.includes('{{'), 'no merge field left');
    assert.match(await text(page), /Left empty:/);
  });

  // Skipped while "Preview built-in proposal" is switched off on the Documents tab (owner, 25 Oct).
  it.skip("the built-in proposal preview's background reaches the end of the document (CD-226)", async () => {
    await page.setViewport({ width: 1280, height: 640 });
    // A DOM click: nothing on the deal page (a toast, the smaller window) may catch it.
    const preview = await page.waitForSelector('button::-p-text(Preview built-in proposal)');
    await preview.evaluate((button) => button.click());
    const opened = () => [...document.querySelectorAll('.overlay')].some((o) => /Proposal — /.test(o.innerText));
    await page.waitForFunction(opened);
    const bottom = await page.evaluate(() => {
      const overlay = [...document.querySelectorAll('.overlay')].find((o) => /Proposal — /.test(o.innerText));
      overlay.scrollTop = overlay.scrollHeight;
      const sheet = overlay.firstElementChild.getBoundingClientRect();
      return { scrolls: overlay.scrollHeight > overlay.clientHeight, sheetBottom: Math.round(sheet.bottom), overlayBottom: Math.round(overlay.getBoundingClientRect().bottom) };
    });
    assert.ok(bottom.scrolls, 'the preview is taller than the window');
    // Scrolled to the end, the page (its --bg-soft background) still reaches the bottom of the window.
    assert.ok(bottom.sheetBottom >= bottom.overlayBottom - 1, JSON.stringify(bottom));
    await click(page, '.overlay button.doc-btn::-p-text(Close)');
    await page.waitForFunction(() => ![...document.querySelectorAll('.overlay')].some((o) => /Proposal — /.test(o.innerText)));
  });

  step('throws no uncaught errors in the page', async () => {
    assert.deepEqual(browser.errors, []);
  });
});
