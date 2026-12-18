// Creating an account with email (CD-114): a signed-out visitor sees only sign-in, goes to
// "Create account", confirms the address through the emailed link and chooses a password, then
// lands signed in. The link works once; a broken link explains itself and offers a new email.
// "Forgot password?" works the same way: an emailed link, a new password, signed in.
// On the glass card since CD-595 (Sign in, Forgot password) and CD-596 (Create account).
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { api, BASE_URL, click, clickButton, email, eventually, newUserWithWorkspace, sidewaysOverflow, steps, text, useBrowser } from '../lib/harness.mjs';

describe('create account with email', () => {
  const browser = useBrowser();
  const step = steps(browser, 'signup');
  let visitor;
  let reader; // reads the dev outbox, which needs a signed-in user
  let link;
  const address = email('newcomer');

  step('a signed-out visitor sees sign-in with a way to create an account, and no CRM', async () => {
    visitor = await browser.person('visitor');
    await visitor.goto(BASE_URL + '/pipeline', { waitUntil: 'networkidle0' });
    const page = await text(visitor);
    assert.match(page, /Sign in to Pultly/);
    assert.match(page, /New to Pultly\?\s*Create account/);
    assert.equal(await visitor.$('[data-testid=new-menu]'), null);
  });

  step('Create account asks for the email, then says to check it', async () => {
    await clickButton(visitor, 'Create account');
    await visitor.waitForFunction(() => document.body.innerText.includes('Create your Pultly account'));
    assert.equal(new URL(visitor.url()).pathname, '/signup');
    assert.match(await text(visitor), /Already have an account\?\s*Sign in/);
    await visitor.type('[data-testid=signup-email]', address);
    await click(visitor, '[data-testid=signup-submit]');
    await visitor.waitForFunction(() => document.body.innerText.includes('Check your email'));
    // The envelope badge, the address in semibold, and the way back that fits Create account (CD-596).
    assert.ok(await visitor.$('.au-badge.mail'));
    assert.equal(await visitor.$eval('.au-sub b', (b) => b.textContent), address);
    assert.match(await text(visitor), /Already have an account\?\s*Sign in/);
    assert.doesNotMatch(await text(visitor), /Remembered how to sign in|·/);
    assert.match(await text(visitor), new RegExp(`We sent a link to ${address.replace(/[.]/g, '\\.')}`));
    // Resending waits a minute, counting down.
    const resend = await visitor.waitForSelector('[data-testid=signup-resend]');
    assert.equal(await resend.evaluate((b) => b.disabled), true);
    assert.match(await resend.evaluate((b) => b.textContent), /^Resend email in \d+ s$/);
  });

  step('the email carries a confirmation link', async () => {
    reader = await browser.person('reader');
    await newUserWithWorkspace(reader, { label: 'signup-reader', name: 'Rita Reader', workspace: 'Reader Co' });
    const mails = await eventually(async () => {
      const list = await api(reader, `/dev/mail?to=${encodeURIComponent(address)}`);
      return list.length > 0 && list;
    }, { timeout: 20_000 });
    assert.ok(mails, 'confirmation email');
    assert.equal(mails[0].subject, 'Confirm your email to create your Pultly account');
    link = /(https?:\/\/\S+\/signup\/verify#[A-Za-z0-9_-]+)/.exec(mails[0].text)?.[1];
    assert.ok(link, mails[0].text);
  });

  step('the link leads to choosing a password, then into the new account', async () => {
    await visitor.goto(BASE_URL + '/signup/verify' + link.slice(link.indexOf('#')), { waitUntil: 'networkidle0' });
    await visitor.waitForFunction(() => document.body.innerText.includes('Choose your password'));
    assert.match(await text(visitor), new RegExp(address.replace(/[.]/g, '\\.')));
    assert.equal(await visitor.$eval('.au-sub b', (b) => b.textContent), address);
    const password = await visitor.$('[data-testid=verify-password]');
    const confirm = await visitor.$('[data-testid=verify-confirm]');
    const ringed = () => visitor.$$eval('[aria-invalid=true]', (els) => els.map((e) => e.dataset.testid));
    // Too short: the problem line and the red ring on Password.
    await password.type('short');
    await confirm.type('short');
    await click(visitor, '[data-testid=verify-submit]');
    await visitor.waitForFunction(() => document.body.innerText.includes('Use at least 8 characters.'));
    assert.deepEqual(await ringed(), ['verify-password']);
    // The eye shows what was typed, and hides it again.
    const eye = await visitor.$('[data-testid=verify-password] + [data-testid=password-toggle]');
    await eye.click();
    assert.equal(await password.evaluate((i) => i.type), 'text');
    await eye.click();
    assert.equal(await password.evaluate((i) => i.type), 'password');
    await password.click({ count: 3 });
    await password.type('a long enough password');
    assert.deepEqual(await ringed(), []);
    // Not the same twice: the ring moves to Confirm password.
    await confirm.click({ count: 3 });
    await confirm.type('a different password');
    await click(visitor, '[data-testid=verify-submit]');
    await visitor.waitForFunction(() => document.body.innerText.includes("The two passwords don't match."));
    assert.deepEqual(await ringed(), ['verify-confirm']);
    await confirm.click({ count: 3 });
    await confirm.type('a long enough password');
    await click(visitor, '[data-testid=verify-submit]');
    // Signed in as the new account, which has no workspace yet.
    await visitor.waitForFunction(() => document.body.innerText.includes('Create your workspace'), { timeout: 20_000 });
    assert.match(await text(visitor), new RegExp(`Signed in as ${address.replace(/[.]/g, '\\.')}`));
  });

  step('the link works only once', async () => {
    await visitor.goto(BASE_URL + '/signup/verify' + link.slice(link.indexOf('#')), { waitUntil: 'networkidle0' });
    await visitor.waitForFunction(() => document.body.innerText.includes('This link was already used'));
    // The clock badge; Sign in is the only button, so it is the primary one.
    assert.ok(await visitor.$('.au-badge.clock'));
    assert.equal(await visitor.$eval('[data-testid=link-problem]', (d) => d.dataset.code), 'used');
    assert.deepEqual(await visitor.$$eval('[data-testid=link-problem] button', (bs) => bs.map((b) => [b.textContent, b.className])), [['Sign in', 'btn btn-primary']]);
  });

  step('a broken link explains itself and offers a new email', async () => {
    const stranger = await browser.person('stranger');
    await stranger.goto(BASE_URL + '/signup/verify#' + 'x'.repeat(43), { waitUntil: 'networkidle0' });
    await stranger.waitForFunction(() => document.body.innerText.includes("This link doesn't work"));
    assert.equal(await stranger.$eval('[data-testid=link-problem]', (d) => d.dataset.code), 'invalid');
    assert.deepEqual(await stranger.$$eval('[data-testid=link-problem] button', (bs) => bs.map((b) => [b.textContent, b.className])), [
      ['Send a new email', 'btn btn-primary'],
      ['Sign in', 'btn btn-secondary'],
    ]);
    await clickButton(stranger, 'Send a new email');
    await stranger.waitForFunction(() => document.body.innerText.includes('Create your Pultly account'));
  });

  step('Use a different email goes back to Create account with the address filled in', async () => {
    // Its own visitor and address: sending again would replace the link the steps above use.
    const typo = await browser.person('typo');
    const wrong = email('typo');
    await typo.goto(BASE_URL + '/signup', { waitUntil: 'domcontentloaded' });
    await typo.type('[data-testid=signup-email]', wrong);
    await click(typo, '[data-testid=signup-submit]');
    await typo.waitForSelector('[data-testid=signup-other-email]');
    await click(typo, '[data-testid=signup-other-email]');
    await typo.waitForFunction(() => document.body.innerText.includes('Create your Pultly account'));
    assert.equal(await typo.$eval('[data-testid=signup-email]', (i) => i.value), wrong);
  });

  step('at 375 px Create account fills the width and nothing scrolls sideways', async () => {
    const phone = await browser.person('phone');
    await phone.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await phone.goto(BASE_URL + '/signup', { waitUntil: 'domcontentloaded' });
    await phone.waitForSelector('[data-testid=signup-email]');
    assert.equal(await phone.$eval('.au-card', (c) => Math.round(c.getBoundingClientRect().width)), 375 - 32);
    assert.deepEqual(await sidewaysOverflow(phone), []);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 375);
    assert.doesNotMatch(await text(phone), /·/);
  });

  step('forgot password: an emailed link sets a new password and signs in', async () => {
    const forgetful = await browser.person('forgetful');
    await forgetful.goto(BASE_URL + '/forgot-password', { waitUntil: 'networkidle0' });
    await forgetful.waitForFunction(() => document.body.innerText.includes('Reset your password'));
    assert.match(await text(forgetful), /Remembered it\?\s*Back to sign in/);
    await forgetful.type('[data-testid=forgot-email]', address);
    await click(forgetful, '[data-testid=forgot-submit]');
    await forgetful.waitForFunction(() => document.body.innerText.includes('Check your email'));
    // The address in semibold, and Resend counting down (CD-595).
    assert.equal(await forgetful.$eval('.au-sub b', (b) => b.textContent), address);
    const resend = await forgetful.waitForSelector('[data-testid=forgot-resend]');
    assert.equal(await resend.evaluate((b) => b.disabled), true);
    assert.match(await resend.evaluate((b) => b.textContent), /^Resend email in \d+ s$/);
    const mail = await eventually(async () => (await api(reader, `/dev/mail?to=${encodeURIComponent(address)}`)).find((m) => m.subject === 'Reset your Pultly password'), { timeout: 20_000 });
    assert.ok(mail, 'reset email');
    const reset = /(https?:\/\/\S+\/reset-password#[A-Za-z0-9_-]+)/.exec(mail.text)?.[1];
    assert.ok(reset, mail.text);
    await forgetful.goto(BASE_URL + '/reset-password' + reset.slice(reset.indexOf('#')), { waitUntil: 'networkidle0' });
    await forgetful.waitForFunction(() => document.body.innerText.includes('Choose a new password'));
    const password = await forgetful.$('[data-testid=reset-password]');
    const confirm = await forgetful.$('[data-testid=reset-confirm]');
    await password.type('another long password');
    // The eye shows the password and hides it again (CD-595).
    const eye = await forgetful.$('[data-testid=reset-password] + [data-testid=password-toggle]');
    assert.equal(await eye.evaluate((b) => b.getAttribute('aria-label')), 'Show password');
    await eye.click();
    assert.equal(await password.evaluate((i) => i.type), 'text');
    assert.equal(await eye.evaluate((b) => b.getAttribute('aria-label')), 'Hide password');
    await eye.click();
    assert.equal(await password.evaluate((i) => i.type), 'password');
    await confirm.type('another long password');
    // A password the server refuses marks the password field, as the 8-character check does (CD-599). The dev
    // server takes any password, so this answer is what the API sends when Auth0 refuses one.
    const refuse = (r) => {
      if (r.isInterceptResolutionHandled()) return;
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/auth/password/reset')
        return r.respond({ status: 400, contentType: 'application/json', body: JSON.stringify({ statusCode: 400, code: 'password', message: 'That password is too weak. Use at least 8 characters, mixing letters, numbers and symbols.' }) });
      return r.continue();
    };
    await forgetful.setRequestInterception(true);
    forgetful.on('request', refuse);
    await click(forgetful, '[data-testid=reset-submit]');
    await forgetful.waitForFunction(() => document.body.innerText.includes('That password is too weak'));
    const marked = () => forgetful.$$eval('[data-testid=reset-password], [data-testid=reset-confirm]', (fields) => fields.map((f) => f.getAttribute('aria-invalid') === 'true' && f.classList.contains('bad')));
    assert.deepEqual(await marked(), [true, false]);
    forgetful.off('request', refuse);
    await forgetful.setRequestInterception(false);
    // Editing the password takes the mark away.
    await password.press('End');
    await password.press('Backspace');
    await password.type('d');
    assert.deepEqual(await marked(), [false, false]);
    await click(forgetful, '[data-testid=reset-submit]');
    await forgetful.waitForFunction(() => document.body.innerText.includes('Create your workspace'), { timeout: 20_000 });
    assert.match(await text(forgetful), new RegExp(`Signed in as ${address.replace(/[.]/g, '\\.')}`));
  });
});
