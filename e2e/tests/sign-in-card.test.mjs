// The card every screen before the app sits on, and the Privacy policy it links to (CD-595): the logo above
// a glass card, Privacy policy under it, nothing sideways at 375 px; the policy is a static page that loads
// nothing from other sites, keeps its contents list in view while the document scrolls, and turns its
// tables into one block per row on a phone.
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { BASE_URL, sidewaysOverflow, steps, text, useBrowser } from '../lib/harness.mjs';

describe('sign-in card and privacy policy', () => {
  const browser = useBrowser();
  const step = steps(browser, 'sign-in-card');
  let page;

  step('sign in sits on the glass card: logo above it, Privacy policy under it', async () => {
    page = await browser.person('visitor');
    await page.goto(BASE_URL + '/login', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid=signin-email]');
    const layout = await page.evaluate(() => {
      const card = document.querySelector('.au-card').getBoundingClientRect();
      const logo = document.querySelector('.au > [aria-label=pultly]').getBoundingClientRect();
      const privacy = document.querySelector('.au-foot a[href="/privacy.html"]').getBoundingClientRect();
      return { width: card.width, logoAbove: logo.bottom <= card.top, privacyBelow: privacy.top >= card.bottom };
    });
    assert.deepEqual(layout, { width: 400, logoAbove: true, privacyBelow: true });
    assert.ok(await page.$('[data-testid=signin-submit]'));
    assert.match(await text(page), /New to Pultly\?\s*Create account/);
    assert.doesNotMatch(await text(page), /·/);
  });

  step('at 375 px the card fills the width and nothing scrolls sideways', async () => {
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.goto(BASE_URL + '/forgot-password', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid=forgot-email]');
    assert.equal(await page.$eval('.au-card', (c) => Math.round(c.getBoundingClientRect().width)), 375 - 32);
    assert.deepEqual(await sidewaysOverflow(page), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  });

  step('the privacy policy is a static page that loads nothing from other sites', async () => {
    await page.setViewport({ width: 1400, height: 900 });
    const requests = [];
    const onRequest = (r) => requests.push(r.url());
    page.on('request', onRequest);
    await page.goto(BASE_URL + '/privacy.html', { waitUntil: 'networkidle0' });
    page.off('request', onRequest);
    const origin = new URL(BASE_URL).origin;
    assert.deepEqual(requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:')), []);
    assert.equal(await page.$$eval('script', (s) => s.length), 0);
    const body = await text(page);
    assert.match(body, /Last updated 17 December 2026/);
    assert.doesNotMatch(body, /·|alex@simplicity-labs\.com/);
    // The text brought up to date (CD-597): email through SMTP2GO, employee data.
    assert.match(body, /is a business management app at app\.pultly\.com, for customers and sales/);
    assert.match(body, /People listed as contacts or employees in a workspace/);
    assert.match(body, /Sand Dune Mail Limited \(SMTP2GO\)\s+Sending Pultly's emails\s+European Union/);
    assert.match(body, /Emails: the email provider keeps sent emails and their delivery logs for 5 days/);
    assert.match(body, /Employees' bank account numbers are also encrypted in the database\./);
    assert.doesNotMatch(body, /does not send email yet/);
    assert.match(body, /Questions about your data\? Email hello@pultly\.com\. We answer within one month\./);
  });

  step('On this page stays in view while the document scrolls, with no scroll bar', async () => {
    const links = await page.$$eval('nav[aria-label="On this page"] a', (as) => as.map((a) => a.getAttribute('href')));
    assert.equal(links.length, 11);
    for (const href of links) assert.ok(await page.$(`section${href}`), href);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => window.scrollY > 1000);
    const top = await page.$eval('nav[aria-label="On this page"]', (n) => n.getBoundingClientRect().top);
    assert.ok(top >= 0 && top <= 30, `contents list top ${top}`);
    // No visible scroll bar: the page is as wide as the window.
    assert.equal(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth), 0);
  });

  step('at 375 px: no contents list, a table row is one block, nothing scrolls sideways', async () => {
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.goto(BASE_URL + '/privacy.html', { waitUntil: 'networkidle0' });
    assert.equal(await page.$eval('nav[aria-label="On this page"]', (n) => getComputedStyle(n).display), 'none');
    assert.equal(await page.$eval('.t-collect thead', (t) => getComputedStyle(t).display), 'none');
    assert.equal(await page.$eval('.t-collect tbody tr', (r) => getComputedStyle(r).display), 'block');
    // The rows CD-597 added (Emails, the email provider) are one block like the others.
    const added = await page.$$eval('tbody tr', (rows) =>
      rows.filter((r) => /^(Emails|Sand Dune Mail Limited)/.test(r.cells[0].textContent)).map((r) => getComputedStyle(r).display),
    );
    assert.deepEqual(added, ['block', 'block']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  });
});
