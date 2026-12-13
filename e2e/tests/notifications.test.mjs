// Emails (CD-7, CD-16): the Team page shows that an invitation email was sent, and its row's ⋯
// resends it and copies its link (CD-590); the Notifications tab saves your own settings and they survive a reload.
// Needs the worker running against the same database, with the log mail driver (the default).
import assert from 'node:assert/strict';
import { describe } from 'node:test';
// Visit plans and Reports are switched off for now (CD-522); these steps come back with the flag.
import { VISIT_PLANS_ENABLED } from '../../frontend/src/lib/features.ts';
import { api, BASE_URL, click, email, eventually, inviteInDialog, newUserWithWorkspace, steps, teamRowMenu, text, useBrowser, waitForToastToClear } from '../lib/harness.mjs';

/** The status line under a pending invitation's email on the Team page. */
const inviteStatus = (page, address) =>
  page.evaluate((address) => document.querySelector(`[data-invite-email="${address}"] .invite-email-status`)?.textContent ?? null, address);

const isOn = (page, id) => page.$eval(`[data-notification="${id}"] [role=switch]`, (el) => el.getAttribute('aria-checked') === 'true');

describe('emails: invitations and notification settings', () => {
  const browser = useBrowser();
  const step = steps(browser, 'notifications');
  let page;
  const invitee = email('emailed');

  step('the owner sets up a workspace', async () => {
    page = await browser.person('owner');
    await newUserWithWorkspace(page, { label: 'mail-owner', name: 'Mona Mailer', workspace: 'Mail Co' });
  });

  let link;
  step('inviting someone emails them the link, and the Team tab says it was sent', async () => {
    await page.goto(BASE_URL + '/team', { waitUntil: 'networkidle0' });
    await click(page, '[data-testid=team-invite]');
    link = await inviteInDialog(page, { first: 'Invited', last: 'Person', address: invitee, keepOpen: true });
    assert.match(await text(page), /We are emailing an invitation to/);
    await click(page, '[data-testid=invite-done]');

    // The worker sends it; the tab polls until it has.
    await page.waitForFunction((address) => document.querySelector(`[data-invite-email="${address}"] .invite-email-status`)?.textContent.startsWith('Email sent'), { timeout: 20_000 }, invitee);
    const mails = await api(page, `/dev/mail?to=${encodeURIComponent(invitee)}`);
    assert.equal(mails.length, 1);
    assert.match(mails[0].subject, /^Mona Mailer invited you to Mail Co on Pultly$/);
    assert.ok(mails[0].text.includes('/invite/' + link.split('/invite/')[1]), 'the email carries the same link');
  });

  step('Resend emails it again', async () => {
    await waitForToastToClear(page).catch(() => {});
    await teamRowMenu(page, 'Invited Person', 'Resend invitation');
    await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('again'));
    const mails = await eventually(async () => {
      const list = await api(page, `/dev/mail?to=${encodeURIComponent(invitee)}`);
      return list.length === 2 && list;
    }, { timeout: 20_000 });
    assert.ok(mails, 'second email');
    await page.waitForFunction((address) => document.querySelector(`[data-invite-email="${address}"] .invite-email-status`)?.textContent.startsWith('Email sent'), { timeout: 20_000 }, invitee);
  });

  step('Copy link gives the same link as the email', async () => {
    await waitForToastToClear(page).catch(() => {});
    await teamRowMenu(page, 'Invited Person', 'Copy invite link');
    // Headless Chrome may refuse the clipboard; the toast then shows the link instead.
    await page.waitForFunction(() => /Invite link (copied|: )/.test(document.querySelector('.toast')?.textContent ?? ''));
    const team = await api(page, '/team');
    const invitation = team.invitations.find((i) => i.email === invitee);
    const { token } = await api(page, `/team/invitations/${invitation.id}/link`);
    assert.equal(link, BASE_URL + '/invite/' + token);
    assert.equal(await inviteStatus(page, invitee).then((s) => s?.startsWith('Email sent')), true);
  });

  const SETTINGS = ['digest', 'assigned', 'meetings', ...(VISIT_PLANS_ENABLED ? ['visit-plans'] : [])];

  step('the Notifications tab lists only the emails we send, all on by default', async () => {
    await page.goto(BASE_URL + '/settings/notifications', { waitUntil: 'networkidle0' });
    // The old Settings URL lands on your account's Notifications page, for owners too (CD-489).
    await page.waitForFunction(() => location.pathname === '/profile/notifications');
    await page.waitForSelector('[data-notification="digest"] [role=switch]');
    for (const id of SETTINGS) assert.equal(await isOn(page, id), true, id);
    const body = await text(page);
    for (const label of ['Daily digest email', 'Opportunity assigned to you', 'Meeting invitations', ...(VISIT_PLANS_ENABLED ? ['Visit plans'] : [])]) assert.ok(body.includes(label), label);
    if (!VISIT_PLANS_ENABLED) assert.ok(!body.includes('Visit plans'), 'no Visit plans setting (CD-522)');
    assert.ok(!/Coming soon/i.test(body), 'no coming-soon rows');
    assert.ok(!body.includes('Weekly pipeline report') && !body.includes('Document activity'), 'placeholders removed');
  });

  step('switching them off saves, and survives a reload', async () => {
    for (const id of SETTINGS) await page.click(`[data-notification="${id}"] [role=switch]`);
    const saved = await eventually(async () => {
      const p = await api(page, '/profile');
      return p.notifyDealAssigned === false && p.dailyDigest === false && p.notifyMeetingInvites === false && (!VISIT_PLANS_ENABLED || p.notifyVisitPlans === false) && p;
    });
    assert.ok(saved, 'saved to the profile');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-notification="digest"] [role=switch]');
    for (const id of SETTINGS) assert.equal(await isOn(page, id), false, id);
  });

  step('your account shows the same settings (CD-525)', async () => {
    await page.goto(BASE_URL + '/profile/notifications', { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-notification="digest"] [role=switch]');
    for (const id of SETTINGS) assert.equal(await isOn(page, id), false, id);
  });
});
