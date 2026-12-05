// The Qualification tab (CD-362; the glass redesign, CD-557): sponsors are contacts, pain and solution,
// the steps to be qualified with "Other", and the Qualified switch with who and when. Each field saves
// as it is typed or picked and says so; all of it survives a reload. CHAMP and the fit score are gone
// from the deal page and the Pipeline.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, BASE_URL, click, createDealInUi, createReadyCompany, eventually, newUserWithWorkspace, setValue, steps, text, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

/** A row of the Qualification card by its label (labels like "Other" repeat elsewhere). */
const rowOf = (label) => `[data-testid=qualification] .op-qrow[data-label="${label}"]`;
/** Types into a row's textarea or input (they save as they are typed). */
const typeOnCard = (page, label, value) => setValue(page, `${rowOf(label)} textarea, ${rowOf(label)} input`, value);
const valueOnCard = (page, label) => page.$eval(`${rowOf(label)} textarea, ${rowOf(label)} input`, (el) => el.value);
/** Opens the Sponsor or Power sponsor picker (glass, with New contact; CD-557) and returns what it lists. */
async function openPicker(page, label) {
  await click(page, `${rowOf(label)} .gs-ddb`);
  await page.waitForSelector('.nd-pop [role=listbox]');
  return page.$eval('.nd-pop', (el) => el.innerText);
}
/** Picks a contact in the Sponsor or Power sponsor picker, by name. */
async function pickOnCard(page, label, name) {
  await openPicker(page, label);
  await click(page, `.nd-pop [role=option]::-p-text(${name})`);
  await page.waitForFunction(() => !document.querySelector('.nd-pop'));
}
/** Ticks or unticks one step under "To be qualified" (a pill). */
const toggleStep = (page, step) => click(page, `[data-testid=qualification-steps] button::-p-text(${step})`);
const toastSays = (page, words) => page.waitForFunction((w) => document.querySelector('.toast')?.textContent.includes(w), { timeout: 5_000 }, words);

describe('qualification', () => {
  const browser = useBrowser();
  const step = steps(browser, 'qualification');
  let page;
  let dealId;
  let contactId;

  step('creates an opportunity with a contact', async () => {
    page = await browser.person('qualify');
    await newUserWithWorkspace(page, { label: 'qualify', name: 'Quinn Qualifier', workspace: 'Qualify Co' });
    dealId = await createDealInUi(page, { company: 'Globex', contact: 'Hank Scorpio' });
    await waitForToastToClear(page);
    contactId = (await api(page, '/crm/deals/' + dealId)).primaryContactId;
    assert.ok(contactId, 'the deal has its contact');
  });

  step('the tab is called Qualification; CHAMP and the fit score are gone', async () => {
    // The Qualification tab of the opportunity (CD-536).
    await click(page, '[data-testid=tab-qualification]');
    await page.waitForSelector('[data-testid=qualification]');
    const body = await text(page);
    assert.ok(!body.includes('Fit score\n'), 'no Fit score card');
    assert.ok(!body.includes('CHAMP'), 'no CHAMP');
    assert.ok(!(await page.$('[data-testid=qualification] input[type=date]')), 'the discovery date is hidden');
    // Not qualified yet: the line says what the switch is for.
    assert.match(await page.$eval('[data-testid=qualification]', (el) => el.innerText), /Turn on when the opportunity is real/);
  });

  step('the sponsor picker lists the contacts at the company and offers New contact', async () => {
    // Aleksandar's check (4 Dec): it opened empty. It lists who is at the company, and New contact.
    const listed = await openPicker(page, 'Sponsor');
    assert.match(listed, /Hank Scorpio/);
    assert.match(listed, /New contact/);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.nd-pop'));
  });

  step('fills sponsors, pain, solution, steps and other, each with its toast, and turns Qualified on', async () => {
    await pickOnCard(page, 'Sponsor', 'Hank Scorpio');
    await toastSays(page, 'Sponsor saved.');
    await pickOnCard(page, 'Power sponsor', 'Hank Scorpio');
    await typeOnCard(page, 'Pain', 'Outages and overtime');
    await toastSays(page, 'Pain saved.');
    await typeOnCard(page, 'Solution', 'Remote monitoring');
    await toggleStep(page, 'Confirm budget');
    await toggleStep(page, 'Agree on timeline');
    assert.deepEqual(await page.$$eval('[data-testid=qualification-steps] button[aria-pressed=true]', (els) => els.map((el) => el.textContent)), ['Confirm budget', 'Agree on timeline']);
    await typeOnCard(page, 'Other', 'Tender published');
    await click(page, '[data-testid=qualification] button[role=switch]');
    await page.waitForSelector('[data-testid=qualified-by]');
    await toastSays(page, 'Marked Qualified. Added to the activity.');
    const saved = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return (
        d.sponsorContactId === contactId &&
        d.powerSponsorContactId === contactId &&
        d.pain === 'Outages and overtime' &&
        d.painSolution === 'Remote monitoring' &&
        d.qualificationSteps.join() === 'Confirm budget,Agree on timeline' &&
        d.qualificationOther === 'Tender published' &&
        !!d.qualifiedAt &&
        d
      );
    });
    assert.ok(saved, 'qualification saved');
    assert.match(await page.$eval('[data-testid=qualified-by]', (el) => el.textContent), /Turned on by Quinn Qualifier on /);
  });

  step('everything is still there after a reload, and a step can be removed', async () => {
    await page.reload({ waitUntil: 'networkidle0' });
    await click(page, '[data-testid=tab-qualification]');
    await page.waitForSelector('[data-testid=qualified-by]');
    assert.match(await page.$eval(`${rowOf('Sponsor')} .gs-ddb`, (el) => el.textContent), /Hank Scorpio/);
    assert.match(await page.$eval(`${rowOf('Power sponsor')} .gs-ddb`, (el) => el.textContent), /Hank Scorpio/);
    assert.equal(await valueOnCard(page, 'Pain'), 'Outages and overtime');
    assert.equal(await valueOnCard(page, 'Other'), 'Tender published');
    await toggleStep(page, 'Confirm budget');
    await toastSays(page, 'To be qualified saved.');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).qualificationSteps.join() === 'Agree on timeline'));
  });

  step('New contact from the Power sponsor picker creates the contact, puts it on the opportunity and picks it', async () => {
    await waitForToastToClear(page);
    await openPicker(page, 'Power sponsor');
    await click(page, '[data-testid=qualification-power-sponsor-new-contact]');
    await page.waitForSelector('[data-testid=new-contact-dialog]');
    await setValue(page, '[data-testid=new-contact-name]', 'Marge Bouvier');
    await click(page, '[data-testid=new-contact-create]');
    await toastSays(page, 'Contact created and set as Power sponsor.');
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent.includes('Marge Bouvier'), {}, `${rowOf('Power sponsor')} .gs-ddb`);
    const marge = await eventually(async () => {
      const d = await api(page, '/crm/deals/' + dealId);
      return d.powerSponsorContactId && d.powerSponsorContactId !== contactId && d.sponsorContactId === contactId && d;
    });
    assert.ok(marge, 'the new contact is the power sponsor; the sponsor stays');
    // It is one of the opportunity's contacts too.
    await page.waitForFunction(() => document.querySelector('[data-testid=opportunity-contacts]')?.innerText.includes('Marge Bouvier'));
  });

  step('turning Qualified off clears who and when; both changes are on the timeline', async () => {
    await click(page, '[data-testid=qualification] button[role=switch]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=qualified-by]'));
    await toastSays(page, 'No longer Qualified. Added to the activity.');
    assert.ok(await eventually(async () => (await api(page, '/crm/deals/' + dealId)).qualifiedAt === null));
    const titles = (await api(page, `/crm/deals/${dealId}/activities`)).map((a) => a.title);
    assert.ok(titles.includes('Marked Qualified') && titles.includes('No longer Qualified'), titles.join(' | '));
  });

  step('at a company with no contacts the picker says so, with New contact ready (Aleksandar, 4 Dec)', async () => {
    // What he saw on 4 Dec: an empty list. Now it says why and offers the way out. Only a company with
    // a qualified contact enters the Pipeline (CD-360), so the contact goes once the opportunity exists.
    const companyId = await createReadyCompany(page, 'Nobody Here', 'Gone Soon');
    const funnels = await api(page, '/crm/funnels');
    const deal = await api(page, '/crm/deals', { method: 'POST', body: JSON.stringify({ title: 'Nobody Here', funnelId: funnels[0].id, companyId }) });
    for (const c of (await api(page, '/crm/contacts')).filter((x) => x.companyId === companyId)) await api(page, '/crm/contacts/' + c.id, { method: 'DELETE' });
    await page.goto(`${BASE_URL}/deals/${deal.id}`, { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=tab-qualification]');
    await openPicker(page, 'Sponsor');
    assert.equal(await page.$eval('[data-testid=sponsor-empty]', (el) => el.textContent), 'No contacts at Nobody Here yet.');
    assert.equal(await page.$$eval('.nd-pop [data-testid=sponsor-option]', (els) => els.length), 0);
    assert.ok(!(await page.$('.nd-pop input[aria-label^="Search contacts"]')), 'no search over nothing');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'qualification-sponsor-new-contact', 'New contact has the focus');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.nd-pop'));
  });

  step('the Pipeline shows no fit score', async () => {
    await page.goto(`${BASE_URL}/pipeline`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('Globex'));
    assert.ok(!/\bfit \d+/.test(await text(page)), 'no "fit N" badge');
  });

  it('throws no uncaught errors in the page', () => {
    assert.deepEqual(browser.errors, []);
  });
});
